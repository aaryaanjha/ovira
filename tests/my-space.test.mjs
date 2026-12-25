// Personal pages (/staff/name): nobody reaches another person's page, files or tasks, and no client data is on them.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { addClient, addPerson, all, auth, leak, panel, people, query, staffPassword } from "./support/world.mjs";

const space = await import("../lib/my-space.mjs");
const { owner, manager, backend, employee, yash, ravi, typist } = people;
const get = (user, q = {}) => panel(user, "my-space", "GET", q);
const act = (user, data) => panel(user, "my-space", "POST", data);
const slug = user => space.slugFor(user.id);

// A small zip, as Office files are.
function zip(files) {
  const locals = [], central = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text), packed = deflateRawSync(raw), title = Buffer.from(name);
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(title.length, 26);
    const entry = Buffer.alloc(46); entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(packed.length, 20); entry.writeUInt32LE(raw.length, 24); entry.writeUInt16LE(title.length, 28); entry.writeUInt32LE(offset, 42);
    locals.push(local, title, packed); central.push(entry, title); offset += 30 + title.length + packed.length;
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]).toString("base64");
}
const upload = (user, kind, name, data, extra = {}) => act(user, { action: "upload", kind, name, data, ...extra });
const opened = async (user, name) => (await get(user, { file: (await query("SELECT id FROM my_files WHERE name = ?", name)).id })).data;

describe("addresses", () => {
  test("a name becomes a web address, kept after a rename, and the same name gets a number", async () => {
    assert.equal(await slug(yash), "yash");
    const twin = await addPerson("yash.k", "employee", { name: "Yash" });
    assert.equal(await slug(twin), "yash-2");
    await query("UPDATE users SET name = 'Someone Else' WHERE id = ?", yash.id);
    assert.equal(await slug(yash), "yash");
  });
  test("nobody gets admin, and odd names are made safe", async () => {
    const a = await addPerson("boss", "employee", { name: "Admin" }), b = await addPerson("x@y.test", "employee", { name: "../<Ünï>  Ça" }), c = await addPerson("hindi", "employee", { name: "आर्यन" });
    assert.equal(await slug(a), "admin-2");
    assert.equal(await slug(b), "uni-ca");
    assert.equal(await slug(c), "hindi");
    assert.equal(await slug(owner), "");
  });
});

describe("one person cannot reach another's page", () => {
  const everyone = [manager, backend, employee, yash, ravi, typist];
  test("not by naming them, for reading or for any change", async () => {
    for (const person of everyone) await slug(person);
    await act(ravi, { action: "add", kind: "task", title: "ravi-secret" });
    await upload(ravi, "gallery", "ravi.png", Buffer.from([137, 80, 78, 71, 1]).toString("base64"));
    const item = await query("SELECT id FROM my_items WHERE title = 'ravi-secret'"), file = await query("SELECT id FROM my_files WHERE name = 'ravi.png'");
    for (const user of everyone.filter(person => person !== ravi)) {
      assert.equal((await get(user, { person: "ravi" })).refused, "ForbiddenError", user.username);
      assert.equal((await get(user, { file: file.id })).refused, "ForbiddenError", user.username);
      for (const action of ["add", "done", "remove", "check-in", "upload", "delete-file"]) {
        assert.equal((await act(user, { action, person: "ravi", id: item.id, title: "x", done: true })).refused, "ForbiddenError", user.username + " " + action);
      }
      // Their own page with another person's ids changes nothing.
      for (const [action, id] of [["done", item.id], ["remove", item.id], ["delete-file", file.id]]) assert.equal((await act(user, { action, id, done: true })).refused, "InputError");
      assert.doesNotMatch(JSON.stringify((await get(user)).data), /ravi-secret|ravi\.png/);
    }
    assert.equal((await query("SELECT done FROM my_items WHERE id = ?", item.id)).done, 0);
    assert.ok(await query("SELECT 1 AS here FROM my_files WHERE id = ?", file.id));
  });
  test("only the owner sees the list of people", async () => {
    for (const user of everyone) assert.deepEqual((await get(user)).data.people, []);
    assert.ok((await get(owner)).data.people.length >= everyone.length);
  });
  test("the owner opens any page and gives a task, which the person can tick but not delete", async () => {
    assert.equal((await get(owner, { person: "ravi" })).data.own, false);
    await act(owner, { action: "add", kind: "task", title: "from the owner", person: "ravi" });
    const item = await query("SELECT id FROM my_items WHERE title = 'from the owner'");
    assert.equal((await act(ravi, { action: "remove", id: item.id })).refused, "ForbiddenError");
    assert.ok((await act(ravi, { action: "done", id: item.id, done: true })).data);
    assert.equal((await act(owner, { action: "add", kind: "reminder", title: "no", due: "2026-12-30T10:00", person: "ravi" })).refused, "ForbiddenError");
    assert.equal((await act(owner, { action: "check-in", person: "ravi" })).refused, "ForbiddenError");
    assert.equal((await get(owner, { person: "nobody-here" })).refused, "InputError");
  });
  test("nothing on any page shows a client, a phone number or an email address of a client", async () => {
    await addClient({ to: yash.id, name: "Priya Secretclient" });
    for (const user of [...everyone, owner]) {
      const text = JSON.stringify((await get(user)).data);
      assert.doesNotMatch(text, leak);
      assert.doesNotMatch(text, /Secretclient|passwordHash|totpSecret|mailPassword|waNumber/);
    }
  });
});

describe("a care executive on the web gets their own page and nothing else", () => {
  const signIn = extra => auth.signIn({ username: "ravi", password: staffPassword }, extra);
  test("the portal sign-in still refuses them", async () => assert.rejects(signIn(), /Ovira Work app/));
  test("the session from their page opens no other part of the system", async () => {
    const token = await signIn({ space: true });
    assert.equal(await auth.currentUser(token), null);
    assert.equal(await auth.currentUser(token, { app: true }), null);
    assert.equal((await auth.currentUser(token, { space: true })).username, "ravi");
  });
  test("they cannot check in on the web, which would look like a shift", async () => assert.equal((await act(ravi, { action: "check-in" })).refused, "ForbiddenError"));
});

describe("tasks, reminders and attendance", () => {
  test("bad entries are refused", async () => {
    for (const data of [{ title: "" }, { title: "x".repeat(201) }, { title: "a", due: "tomorrow" }, { title: "a", due: "2026-02-30T10:00" }, { title: "a", kind: "reminder" }]) {
      assert.equal((await act(employee, { action: "add", kind: "task", ...data })).refused, "InputError", JSON.stringify(data));
    }
    assert.equal((await act(employee, { action: "drop-table" })).refused, "InputError");
  });
  test("a time is kept in India time", async () => {
    await act(employee, { action: "add", kind: "reminder", title: "early", due: "2027-01-01T03:00" });
    assert.equal((await get(employee)).data.items.find(item => item.title === "early").day, "2027-01-01");
  });
  test("checking in twice gives one day, checking out closes it", async () => {
    await act(employee, { action: "check-in" }); await act(employee, { action: "check-in" });
    assert.equal((await get(employee)).data.attendance.checkedIn, true);
    await act(employee, { action: "check-out" });
    const { attendance } = (await get(employee)).data;
    assert.equal(attendance.days.length, 1); assert.ok(attendance.days[0].out);
  });
});

describe("Word, Excel, PowerPoint and pictures", () => {
  test("each opens as text", async () => {
    await upload(typist, "word", "a.docx", zip({ "word/document.xml": '<w:document><w:p><w:r><w:t>Hello &amp; welcome</w:t></w:r></w:p><w:p w:rsid="1"><w:pPr/><w:r><w:t xml:space="preserve">Second </w:t></w:r></w:p></w:document>' }));
    assert.deepEqual((await opened(typist, "a.docx")).paragraphs, ["Hello & welcome", "Second "]);
    await upload(typist, "excel", "b.xlsx", zip({ "xl/workbook.xml": "<workbook/>", "xl/sharedStrings.xml": "<sst><si><t>Name</t></si></sst>",
      "xl/worksheets/sheet1.xml": '<worksheet><cols><col min="1"/></cols><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" s="1"/><c r="C1"><v>42</v></c></row></sheetData></worksheet>' }));
    assert.deepEqual((await opened(typist, "b.xlsx")).rows, [["Name", "", "42"]]);
    await upload(typist, "powerpoint", "c.pptx", zip({ "ppt/presentation.xml": "<p/>", "ppt/slides/slide10.xml": "<a:t>ten</a:t>", "ppt/slides/slide2.xml": "<a:p><a:t>two</a:t></a:p>" }));
    assert.deepEqual((await opened(typist, "c.pptx")).slides, [["two"], ["ten"]]);
  });
  test("the wrong kind of file is refused", async () => {
    const word = zip({ "word/document.xml": "<w:p/>" });
    for (const [kind, name, data] of [["excel", "x.xlsx", word], ["word", "x.exe", word], ["word", "x.docx", Buffer.from("<html>").toString("base64")], ["gallery", "x.svg", Buffer.from("<svg onload=alert(1)>").toString("base64")],
      ["gallery", "x.png", ""], ["gallery", "big.png", Buffer.concat([Buffer.from([137, 80, 78, 71]), Buffer.alloc(2 * 1024 * 1024)]).toString("base64")], ["video", "x.mp4", word], ["toString", "x", word]]) {
      assert.equal((await upload(typist, kind, name, data)).refused, "InputError", kind + " " + name);
    }
  });
  test("a file made to keep the server busy is read quickly", async () => {
    for (const [kind, name, part, text] of [["word", "slow.docx", "word/document.xml", "<w:p "], ["excel", "slow.xlsx", "xl/worksheets/sheet1.xml", "<row><c "], ["powerpoint", "slow.pptx", "ppt/slides/slide1.xml", "<a:t "]]) {
      const parts = { [part]: text.repeat(600000) };
      if (kind === "excel") parts["xl/workbook.xml"] = "<w/>";
      if (kind === "powerpoint") parts["ppt/presentation.xml"] = "<p/>";
      assert.ok((await upload(typist, kind, name, zip(parts))).data);
      const started = Date.now();
      assert.ok(await opened(typist, name));
      assert.ok(Date.now() - started < 3000, name + " took " + (Date.now() - started) + " ms");
    }
  });
  test("there is a limit to how many", async () => {
    const picture = Buffer.from([255, 216, 255, 1]).toString("base64");
    let last;
    for (let index = 0; index < 21; index++) last = await upload(manager, "gallery", "p" + index + ".jpg", picture);
    assert.equal(last.refused, "InputError");
    assert.equal((await all("SELECT id FROM my_files WHERE userId = ?", manager.id)).length, 20);
  });
});
