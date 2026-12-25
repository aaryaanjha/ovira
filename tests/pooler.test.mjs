// Regression test for the wrong-row fault seen on the live site (Dec 2026): Supabase's transaction
// pooler mixes up answers when a second query is sent on a connection before the first one is
// answered. This small stand-in for the pooler counts such overlaps and returns swapped rows for them.
import test from "node:test";
import assert from "node:assert/strict";
import net from "node:net";

const text = value => Buffer.from(value + "\0");
const int16 = value => { const b = Buffer.alloc(2); b.writeInt16BE(value); return b; };
const int32 = value => { const b = Buffer.alloc(4); b.writeInt32BE(value); return b; };
const message = (type, ...parts) => {
  const payload = Buffer.concat(parts);
  return Buffer.concat([Buffer.from(type), int32(payload.length + 4), payload]);
};

function answer(sql) {
  if (/FROM contact WHERE/.test(sql) && /SELECT 1/.test(sql)) return { ready: "1" };
  if (/schema_version/.test(sql)) return { value: "12" };
  const table = /FROM (\w+)/.exec(sql)?.[1];
  return table ? { origin: table } : null;
}

const state = { overlaps: 0, connections: 0, statements: [], dropNext: false };
const server = net.createServer(socket => {
  state.connections++;
  let buffer = Buffer.alloc(0), started = false, waiting = 0, sql = "", previous = "";
  socket.on("error", () => {});
  const describe = (row, simple) => row
    ? message("T", int16(1), text(Object.keys(row)[0]), int32(0), int16(0), int32(25), int16(-1), int32(-1), int16(0))
    : simple ? Buffer.alloc(0) : message("n");
  socket.on("data", chunk => {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
      if (!started) {
        if (buffer.length < 4 || buffer.length < buffer.readInt32BE(0)) return;
        buffer = buffer.subarray(buffer.readInt32BE(0));
        started = true;
        socket.write(Buffer.concat([message("R", int32(0)), message("K", int32(1), int32(1)), message("Z", Buffer.from("I"))]));
        continue;
      }
      if (buffer.length < 5 || buffer.length < buffer.readInt32BE(1) + 1) return;
      const type = String.fromCharCode(buffer[0]), size = buffer.readInt32BE(1) + 1;
      const payload = buffer.subarray(5, size);
      buffer = buffer.subarray(size);
      // Queries with parameters arrive as Parse (P) ... Sync (S), the others as one simple query (Q).
      const simple = type === "Q";
      if (type === "P" || simple) {
        if (waiting++) state.overlaps++;
        const start = simple ? 0 : payload.indexOf(0) + 1;
        previous = sql;
        sql = payload.subarray(start, payload.indexOf(0, start)).toString();
        state.statements.push(sql);
        const parameters = new Set(sql.match(/\$\d+/g)).size;
        if (!simple) socket.write(Buffer.concat([message("1"), message("t", int16(parameters), ...Array.from({ length: parameters }, () => int32(25))), describe(answer(sql))]));
      }
      if (type === "S" || simple) {
        if (state.dropNext) { state.dropNext = false; socket.destroy(); return; }
        const row = answer(waiting > 1 ? previous : sql);
        const command = /^\s*(\w+)/.exec(sql)[1].toUpperCase();
        setTimeout(() => {
          waiting--;
          const value = row && Buffer.from(Object.values(row)[0]);
          socket.write(Buffer.concat([simple ? describe(row, true) : message("2"), ...(row ? [message("D", int16(1), int32(value.length), value)] : []),
            message("C", text(command + (row ? " 1" : ""))), message("Z", Buffer.from("I"))]));
        }, 5);
      }
    }
  });
});

await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
process.env.DATABASE_URL = "postgresql://user:secret@127.0.0.1:" + server.address().port + "/postgres";
delete process.env.VERCEL;
const { database, resetRemoteClient } = await import("../lib/database.mjs");
const tables = ["posts", "testimonials", "slides", "myths", "socials", "contact"];

test.after(() => { resetRemoteClient(); server.close(); });

test("each query gets its own answer when many run at once", async () => {
  const wanted = Array.from({ length: 60 }, (_, index) => tables[index % tables.length]);
  // Public pages mostly run queries without parameters; those are the ones postgres.js sent early.
  const rows = await Promise.all(wanted.map((table, index) => index % 4
    ? database().prepare("SELECT * FROM " + table).get()
    : database().prepare("SELECT * FROM " + table + " WHERE origin = ?").get(table)));
  assert.deepEqual(rows.map(row => row?.origin), wanted);
  assert.equal(state.overlaps, 0);
  assert.ok(state.connections <= 6, "stays within the connection limit");
});

test("transactions run BEGIN and COMMIT on one reserved connection", async () => {
  state.statements.length = 0;
  await Promise.all([
    database().transaction([{ sql: "UPDATE slides SET position = ? WHERE id = ?", params: ["1", "a"] }]),
    ...tables.map(table => database().prepare("SELECT * FROM " + table).get()),
  ]);
  assert.ok(state.statements.indexOf("BEGIN") < state.statements.indexOf("COMMIT"));
  assert.equal(state.overlaps, 0);
});

test("a read is repeated once when the connection was dropped", async () => {
  state.dropNext = true;
  assert.equal((await database().prepare("SELECT * FROM posts WHERE origin = ?").get("posts")).origin, "posts");
});

test("a write is not repeated when the connection was dropped", async () => {
  state.dropNext = true;
  await assert.rejects(database().prepare("UPDATE posts SET title = ?").run("x"));
  assert.equal((await database().prepare("SELECT * FROM posts").get()).origin, "posts");
});
