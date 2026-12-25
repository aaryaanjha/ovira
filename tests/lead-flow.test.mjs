// One lead from start to finish: the backend calls and assigns, the care executive keeps it, books the
// visit and reports, and the backend checks that report with the client.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { addClient, addPerson, all, leads, panel, people, phone, query, row } from "./support/world.mjs";

const { owner, manager, backend, employee, yash, ravi } = people;
const inDays = (days, time = "11:30") => new Date(Date.now() + 330 * 60000 + days * 86400000).toISOString().slice(0, 10) + "T" + time;
const desk = (user, stage) => panel(user, "desk", "GET", { stage });
const check = async (user, id, data) => panel(user, "desk", "POST", { id, updatedAt: (await row(id)).updatedAt, method: "call", ...data });
const app = await phone().ready("yash");
const messagesFor = id => all("SELECT kind, channel, sendAt, body FROM lead_messages WHERE leadId = ? ORDER BY kind, channel", id);

describe("the executive keeps the lead", () => {
  test("only an admin can move it", async () => {
    const { id } = await addClient({ to: yash.id });
    for (const user of [backend, employee]) {
      const answer = await panel(user, "leads", "PATCH", { id, updatedAt: (await row(id)).updatedAt, assignedTo: ravi.id });
      assert.ok(answer.refused, user.username);
    }
    assert.equal((await panel(backend, "leads-reassign", "POST", { from: yash.id, to: ravi.id })).refused, "InputError");
    assert.equal((await row(id)).assignedTo, yash.id);
    for (const [user, to] of [[manager, ravi], [owner, yash]]) {
      await leads.updateLead(user, { id, updatedAt: (await row(id)).updatedAt, assignedTo: to.id });
      assert.equal((await row(id)).assignedTo, to.id);
    }
  });
});

describe("booking", () => {
  test("a remark with a visit books it, lines up the messages and reaches the backend", async () => {
    const { id } = await addClient({ name: "Asha Verma", to: yash.id });
    const answer = await app.ask("remarks", { leadId: id, kind: "appointment", at: inDays(5), place: "Sector 62, Noida", note: "Will come with their partner" });
    assert.equal(answer.status, 200, answer.error);
    const lead = await row(id);
    assert.equal(lead.status, "Appointment Booked");
    assert.equal(lead.visitPlace, "Sector 62, Noida");
    assert.ok(lead.visitAt && lead.reportedAt);
    const messages = await messagesFor(id);
    assert.deepEqual(messages.map(item => item.kind + " " + item.channel), ["Booking Email", "Booking SMS", "Booking WhatsApp", "Reminder WhatsApp"]);
    assert.equal(messages[3].sendAt.slice(11, 16), "04:30"); // 10 in the morning in India, the day before.
    assert.equal(messages[3].sendAt.slice(0, 10), inDays(4).slice(0, 10));
    for (const user of [yash, backend, owner]) assert.ok((await panel(user, "appointments")).data.some(item => item.id === id), user.username);
    assert.ok(!(await panel(ravi, "appointments")).data.some(item => item.id === id));
    assert.ok((await app.ask("visits", {}, { method: "GET" })).data.some(item => item.id === id && item.place === "Sector 62, Noida"));
  });
  test("a new time replaces the old messages, and a closed client gets no reminder", async () => {
    const { id } = await addClient({ to: yash.id });
    await app.ask("remarks", { leadId: id, kind: "appointment", at: inDays(3), note: "first" });
    await app.ask("remarks", { leadId: id, kind: "appointment", at: inDays(9), note: "moved" });
    assert.equal((await messagesFor(id)).length, 4);
    await app.ask("deal-closed", { leadId: id, text: "Paid" });
    assert.deepEqual((await messagesFor(id)).filter(item => item.sendAt > new Date().toISOString()), []);
    assert.equal((await row(id)).visitAt, "");
    assert.ok((await row(id)).reportedAt);
  });
  test("a past time, a number in the remark and another person's client are refused and change nothing", async () => {
    const { id } = await addClient({ to: yash.id }), other = await addClient({ to: ravi.id });
    for (const data of [{ leadId: id, kind: "appointment", at: inDays(-3), note: "x" }, { leadId: id, kind: "call", note: "call 9876543210" }, { leadId: id, kind: "call", note: "" }]) {
      assert.equal((await app.ask("remarks", data)).status, 400, JSON.stringify(data));
    }
    assert.equal((await app.ask("remarks", { leadId: other.id, kind: "call", note: "x" })).status, 403);
    for (const lead of [await row(id), await row(other.id)]) assert.equal(lead.reportedAt + lead.visitAt, "");
  });
});

describe("the backend check", () => {
  test("verified: it leaves the list, and the history says how it was checked", async () => {
    const { id } = await addClient({ to: yash.id });
    await app.ask("remarks", { leadId: id, kind: "call", note: "Interested" });
    assert.ok((await desk(backend, "check")).data.items.some(item => item.id === id));
    assert.equal((await check(yash, id, { verified: "yes" })).refused, "ForbiddenError");
    assert.equal((await check(backend, id, { verified: "yes", method: "pigeon" })).refused, "InputError");
    assert.equal((await check(backend, id, { verified: "yes", note: "Client agrees" })).data.verified, true);
    const lead = await row(id);
    assert.equal(lead.reportedAt, "");
    assert.equal(lead.checkedBy, backend.id);
    assert.ok(!(await desk(backend, "check")).data.items.some(item => item.id === id));
    assert.equal((await check(backend, id, { verified: "yes" })).refused, "InputError");
    assert.ok(await query("SELECT 1 AS here FROM lead_events WHERE leadId = ? AND text LIKE 'Feedback call: verified.%'", id));
  });
  test("a closed deal is checked too, and opens again when the client says no", async () => {
    const { id } = await addClient({ to: yash.id });
    await app.ask("deal-closed", { leadId: id, text: "Done" });
    assert.ok((await desk(backend, "check")).data.items.some(item => item.id === id));
    assert.equal((await check(backend, id, { verified: "no", method: "message" })).refused, "InputError");
    await check(backend, id, { verified: "no", method: "message", note: "Client has not paid" });
    const lead = await row(id);
    assert.equal(lead.status, "Follow-up Required");
    assert.equal(lead.assignedTo, yash.id);
    assert.ok(lead.followUpAt);
    assert.equal(lead.checkedAt + lead.reportedAt, "");
  });
});

describe("saved browsing", () => {
  test("is kept from a company device, shown to the owner only, and cannot be removed from the device", async () => {
    const at = Date.now();
    assert.equal((await app.ask("history", { pages: [{ at, url: "https://example.org/a", title: "A" }, { at, url: "file:///etc/passwd" }, { at: 1, url: "https://old.test" }, null] })).status, 200);
    const seen = (await panel(owner, "browse-history")).data;
    assert.deepEqual(seen.pages.map(page => [page.url, page.person]), [["https://example.org/a", "Yash"]]);
    for (const user of [manager, backend, employee, yash]) assert.equal((await panel(user, "browse-history")).refused, "ForbiddenError", user.username);
    const web = await phone({ web: true }).ready("ravi");
    assert.equal((await web.ask("history", { pages: [{ at, url: "https://example.org/b" }] })).status, 400);
  });
});

describe("the other tablet screens", () => {
  test("tasks, social links and office files answer for the person signed in only", async () => {
    await panel(owner, "my-space"); // Gives everyone their page address.
    await panel(owner, "my-space", "POST", { action: "add", kind: "task", title: "Call the lab", person: "yash" });
    let tasks = (await app.ask("tasks", {}, { method: "GET" })).data;
    const task = tasks.items.find(item => item.title === "Call the lab");
    assert.equal(task.done, false);
    assert.ok(task.from);
    tasks = (await app.ask("tasks", { action: "done", id: task.id, done: true, person: "ravi" })).data;
    assert.equal(tasks.items.find(item => item.id === task.id).done, true);
    assert.ok(tasks.items.find(item => item.id === task.id).day, "a task ticked today stays in today's list");
    assert.equal((await app.ask("tasks", { action: "remove", id: task.id })).status, 400);
    assert.ok(Array.isArray((await app.ask("socials", {}, { method: "GET" })).data));
    assert.deepEqual((await app.ask("office", {}, { method: "GET" })).data, []);
    assert.equal((await app.ask("office", {}, { method: "GET", search: "?id=nothing" })).status, 403);
  });
});

describe("two people at once, and hostile input", () => {
  const outcomes = results => results.map(result => result.refused || (result.status >= 400 ? "no" : "ok"));
  test("an update is checked once, even when two people save the check together", async () => {
    for (const answers of [["yes", "yes"], ["yes", "no"], ["no", "no"]]) {
      const { id } = await addClient({ to: yash.id });
      await app.ask("remarks", { leadId: id, kind: "call", note: "Interested" });
      const { updatedAt } = await row(id);
      const results = await Promise.all(answers.map((verified, i) => panel(i ? manager : backend, "desk", "POST", { id, updatedAt, method: "call", verified, note: "n" })));
      assert.equal(outcomes(results).filter(item => item === "ok").length, 1, answers + " " + outcomes(results));
      assert.equal((await all("SELECT id FROM lead_events WHERE leadId = ? AND text LIKE 'Feedback call:%'", id)).length, 1, String(answers));
    }
  });
  test("the same booking sent many times together lines up one set of messages", async () => {
    const { id } = await addClient({ to: yash.id });
    const at = inDays(6);
    await Promise.all(Array.from({ length: 8 }, () => app.ask("remarks", { leadId: id, kind: "appointment", at, note: "again" })));
    assert.equal((await messagesFor(id)).length, 4);
    assert.equal((await row(id)).status, "Appointment Booked");
  });
  test("made-up values are refused or kept as plain text, never a server error", async () => {
    const { id } = await addClient({ to: yash.id });
    const bad = [null, 5, true, [], {}, "", " ", "x".repeat(5000), "'; DROP TABLE leads; --", "<script>alert(1)</script>", "../../etc/passwd", "2027-13-45T99:99", "0000-00-00T00:00", "9999-01-01T10:00", "\u0000", "प्रिया 🙂"];
    for (const value of bad) for (const data of [{ leadId: value, note: "x" }, { leadId: id, kind: value, note: "x" }, { leadId: id, kind: "appointment", at: value, note: "x" }, { leadId: id, kind: "appointment", at: inDays(2), place: value, note: "x" }, { leadId: id, note: value }]) {
      const answer = await app.ask("remarks", data);
      assert.ok([200, 400, 403].includes(answer.status), JSON.stringify(data).slice(0, 90) + " " + answer.status);
    }
    for (const value of bad) for (const field of ["id", "verified", "method", "note", "updatedAt"]) {
      const answer = await panel(backend, "desk", "POST", { id, updatedAt: (await row(id)).updatedAt, verified: "yes", method: "call", note: "n", [field]: value });
      assert.ok(!answer.refused || ["InputError", "ForbiddenError"].includes(answer.refused), field + " " + JSON.stringify(value).slice(0, 40) + " " + answer.refused + " " + answer.message);
    }
    for (const value of bad) assert.ok((await app.ask("history", { pages: value })).status < 500);
    assert.ok((await all("SELECT id FROM leads")).length > 1);
  });
  test("removing a client's details removes the messages and the visit address too", async () => {
    const { id } = await addClient({ to: yash.id });
    await app.ask("remarks", { leadId: id, kind: "appointment", at: inDays(4), place: "House 12, Sector 1", note: "x" });
    await leads.anonymizeLead(owner, { id });
    assert.deepEqual(await messagesFor(id), []);
    assert.equal((await row(id)).visitPlace, "");
    assert.ok(!(await panel(backend, "appointments")).data.some(item => item.id === id));
    assert.ok(!(await desk(backend, "check")).data.items.some(item => item.id === id));
  });
  test("nobody outside the office or the field team reads visits or the check list", async () => {
    for (const user of [people.typist]) for (const resource of ["appointments", "desk", "browse-history"]) assert.equal((await panel(user, resource)).refused, "ForbiddenError", resource);
  });
});
