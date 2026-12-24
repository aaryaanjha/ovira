// A battery of threat cases across the staff phone and the admin panel: privacy leaks, one person
// reaching another's client, acting without a shift, owner-only tools, forged tokens, and hostile
// input. These lock in behaviour the other suites rely on, from many angles at once.
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { addClient, addPerson, leak, panel, people, phone, staffPassword } from "./support/world.mjs";

const { yash, ravi, owner, manager, backend, employee, typist } = people;

describe("threats: the field phone never leaks a number or an email", () => {
  let a, client;
  // A client whose name, number, address, email and messages all carry something a leak check finds.
  before(async () => {
    a = await phone().ready("yash");
    client = await addClient({ to: yash.id, name: "Priya Sharma", message: "Call me on 98700 00019 or mail priya@private.test" });
    await a.ask("whatsapp", { leadId: client.id, text: "Hello" });
  });
  const seen = async () => JSON.stringify([
    (await a.sync()).data, (await a.client(client.id)).data, (await a.ask("overview", {}, { method: "GET" })).data,
  ]);
  test("nothing the phone receives matches a phone number or private email", async () => assert.doesNotMatch(await seen(), leak));
  for (const text of ["ring 98765 43210", "my id 9870000019", "mail me at test@private.test", "+91 98700 00019 urgent"]) {
    test("a client message with contact details is still hidden: " + text, async () => {
      // The office writes it as the client; the phone must never show the raw digits or address.
      await panel(manager, "lead-notes", "POST", { id: client.id, text });
      assert.doesNotMatch(await seen(), leak);
    });
  }
});

describe("threats: one executive cannot reach another's client", () => {
  let b, mine;
  before(async () => { b = await phone().ready("ravi"); mine = await addClient({ to: yash.id }); });
  for (const [resource, data] of [["client", {}], ["call", {}], ["whatsapp", { text: "hi" }], ["sms", { text: "hi" }],
    ["mail", { subject: "s", text: "t" }], ["remark", { text: "mine now" }], ["deal-closed", { text: "mine" }]]) {
    test("ravi is refused " + resource + " on yash's client", async () => {
      const answer = resource === "client"
        ? await b.client(mine.id)
        : await b.ask(resource, { leadId: mine.id, ...data });
      assert.ok(answer.status >= 400, resource + " should be refused, got " + answer.status);
    });
  }
  test("ravi's own dashboard never shows yash's client", async () => {
    const overview = (await b.ask("overview", {}, { method: "GET" })).data;
    assert.ok(!overview.deals.some(deal => deal.id === mine.id));
    assert.ok(!overview.remarks.some(remark => remark.id === mine.id));
  });
});

describe("threats: without a shift, reaching out is blocked but viewing is not", () => {
  let p, client;
  before(async () => { const x = await addPerson("resting", "care_executive"); p = await phone().ready("resting", { shift: false }); client = await addClient({ to: x.id }); });
  for (const [resource, data] of [["call", {}], ["whatsapp", { text: "hi" }], ["sms", { text: "hi" }], ["mail", { subject: "s", text: "t" }]]) {
    test("off shift, " + resource + " is blocked", async () => assert.equal((await p.ask(resource, { leadId: client.id, ...data })).status, 400));
  }
  test("off shift, the client is still visible", async () => assert.equal((await p.client(client.id)).status, 200));
  test("off shift, the dashboard still opens", async () => assert.equal((await p.ask("overview", {}, { method: "GET" })).status, 200));
  test("off shift, a remark still saves", async () => assert.equal((await p.ask("remark", { leadId: client.id, text: "Prefers mornings" })).status, 200));
});

describe("threats: owner-only tools refuse every other role", () => {
  const roles = { manager, backend, employee, typist, yash, ravi };
  const ownerOnly = [["locations", "GET", {}], ["locations", "PATCH", { on: true, confirmed: true }], ["recordings", "PATCH", { shift: true, confirmed: true }]];
  for (const [name, who] of Object.entries(roles)) {
    for (const [resource, method, data] of ownerOnly) {
      test(name + " cannot " + method + " " + resource, async () => {
        const answer = await panel(who, resource, method, data);
        assert.equal(answer.refused, "ForbiddenError", name + " " + method + " " + resource + " → " + JSON.stringify(answer));
      });
    }
  }
  test("the owner is allowed where the others are not", async () => {
    assert.ok(!(await panel(owner, "locations", "GET", {})).refused);
  });
});

describe("threats: forged, short and stale tokens are rejected", () => {
  for (const token of ["", "x", "Bearer", "a".repeat(43), "../../etc", "'; DROP TABLE users; --"]) {
    test("a bad token is turned away: " + JSON.stringify(token).slice(0, 20), async () => {
      const p = phone();
      assert.equal((await p.ask("sync", {}, { token })).status, 401);
    });
  }
  test("a token stops working after signing out", async () => {
    const p = await phone().ready("yash");
    assert.equal((await p.sync()).status, 200);
    await p.ask("logout");
    assert.equal((await p.sync()).status, 401);
  });
});

describe("threats: hostile input is refused or kept as harmless text", () => {
  let p, client;
  before(async () => { const x = await addPerson("input", "care_executive"); p = await phone().ready("input"); client = await addClient({ to: x.id }); });
  for (const text of ["call 98765 43210", "9870000019", "+91 90000 11111"]) {
    test("a remark carrying a number is refused: " + text, async () => assert.equal((await p.ask("remark", { leadId: client.id, text })).status, 400));
  }
  test("a blank remark is refused", async () => assert.equal((await p.ask("remark", { leadId: client.id, text: "   " })).status, 400));
  test("an over-long remark is refused", async () => assert.equal((await p.ask("remark", { leadId: client.id, text: "x".repeat(5000) })).status, 400));
  test("a script tag in a remark is stored as text, not run", async () => {
    assert.equal((await p.ask("remark", { leadId: client.id, text: "<img src=x onerror=alert(1)> safe note" })).status, 200);
    const detail = (await p.client(client.id)).data;
    assert.match(JSON.stringify(detail), /&lt;img|<img src=x/); // present as text somewhere in the history
  });
});
