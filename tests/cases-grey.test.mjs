// Grey box cases: requests as the phone and the portals send them, with a look into the database
// afterwards. Every answer to a phone is also searched for client numbers and addresses (world.mjs).
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID, createHmac } from "node:crypto";
import { createServer } from "node:net";
import { addClient, addPerson, all, app, auth, change, handlers, leads, leak, messages, ownerPassword, panel, people, person, phone, query, recordings, row, sentToMeta, sentUrls, staffPassword, telephony, users } from "./support/world.mjs";

const { yash, ravi, owner, backend, manager, employee } = people;
const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10) + "T11:00";
const count = async (sql, ...values) => Number((await query("SELECT COUNT(*) AS n FROM " + sql, ...values)).n);
let mine, theirs, a, b, web;
// Ends open calls and saves their results, so the next call may start.
const clearCalls = () => change("UPDATE calls SET outcome = 'Interested', endedAt = startedAt WHERE outcome = ''");
async function callClient(device = a, id = mine.id) { await clearCalls(); return device.ask("call", { leadId: id }); }

before(async () => {
  a = await phone().ready("yash");
  b = await phone().ready("ravi");
  web = await phone({ web: true }).ready("yash");
  mine = await addClient({ to: yash.id });
  theirs = await addClient({ name: "Amit Verma", to: ravi.id });
});

describe("a device before the owner's yes", () => {
  test("a new company phone waits", async () => { const p = phone(); assert.equal((await p.hello()).data.status, "pending"); });
  test("asking twice makes one entry", async () => { const p = phone(); const n = await count("staff_devices"); await p.hello(); await p.hello(); assert.equal(await count("staff_devices"), n + 1); });
  test("asking ten times at once makes one entry", async () => { const p = phone(); const n = await count("staff_devices"); await Promise.all(Array.from({ length: 10 }, () => p.hello())); assert.equal(await count("staff_devices"), n + 1); });
  test("the right password alone opens nothing", async () => { const p = phone(); await p.hello(); assert.equal((await p.login()).status, 403); assert.equal(p.token, ""); });
  test("a browser only looking at /work is not listed", async () => { const p = phone({ web: true }); const n = await count("staff_devices"); assert.equal((await p.hello()).data.status, "new"); assert.equal(await count("staff_devices"), n); });
  test("a browser with a wrong password is not listed", async () => { const p = phone({ web: true }); const n = await count("staff_devices"); await p.login("yash", "Wrong-password-1"); assert.equal(await count("staff_devices"), n); });
  test("a browser with the right password is listed and waits", async () => { const p = phone({ web: true }); assert.match((await p.login()).error, /waiting for approval/); assert.equal(p.token, ""); });
  for (const secret of ["", "short", "x".repeat(44), "'; DROP TABLE staff_devices; --", null, 12345, "é".repeat(43)]) {
    test("a device secret like " + JSON.stringify(secret).slice(0, 30) + " is refused", async () => assert.equal((await a.ask("device", { device: secret }, { token: "" })).status, 400));
  }
  test("a blocked device cannot sign in", async () => { const p = phone(); await p.hello(); await p.approve("block"); assert.match((await p.login()).error, /blocked/); });
  test("the model name cannot carry a script into the panel", async () => {
    const secret = randomBytes(32).toString("base64url");
    await a.ask("device", { device: secret, model: "<img src=x onerror=alert(1)>", appVersion: "1<b>" }, { token: "" });
    assert.equal(await count("staff_devices WHERE model LIKE '%<%' OR appVersion LIKE '%<%'"), 0);
  });
  test("a phone cannot approve itself", async () => { const p = phone(); await a.ask("device", { device: randomBytes(32).toString("base64url"), status: "approved", locked: false, released: true }, { token: "" }); assert.equal(await count("staff_devices WHERE status = 'approved' AND released = 1"), 0); assert.ok(p); });
});

describe("who may sign in to the app", () => {
  for (const name of ["manager", "backend", "employee", "typist"]) test(name + " cannot", async () => { const p = phone(); await p.hello(); await p.approve(); assert.equal((await p.login(name)).status, 403); assert.equal(p.token, ""); });
  test("the owner can, to try it", async () => { const p = phone(); await p.hello(); await p.approve(); assert.equal((await p.login("owner@example.test", ownerPassword)).status, 200); });
  test("the username may be typed in capitals with spaces", async () => { const p = phone(); await p.hello(); await p.approve(); assert.equal((await p.login("  YASH ")).status, 200); });
  test("the password must be exact", async () => { const p = phone(); await p.hello(); await p.approve(); assert.equal((await p.login("yash", staffPassword.toUpperCase())).status, 403); });
  test("a missing account and a wrong password give the same answer", async () => { const p = phone(); await p.hello(); await p.approve(); assert.equal((await p.login("nobody-here")).error, (await p.login("ravi", "Wrong-password-1")).error); });
  for (const [label, username, password] of [["objects", { $ne: "" }, { $ne: "" }], ["lists", ["yash"], [staffPassword]], ["SQL", "' OR 1=1 --", "' OR 1=1 --"], ["a huge name", "y".repeat(500), "x"], ["nothing", null, null]]) {
    test("signing in with " + label + " fails cleanly", async () => { const p = phone(); await p.hello(); await p.approve(); assert.equal((await p.login(username, password)).status, 403); });
  }
  test("a second person on the same phone signs the first one out", async () => { const p = await phone().ready("yash"); const first = p.token; await p.login("ravi"); assert.equal((await p.ask("sync", {}, { token: first })).status, 401); });
  test("and has to accept the rules themselves", async () => { const p = await phone().ready("yash"); await p.login("ravi"); assert.equal((await p.sync()).data.policyAccepted, false); });
  test("eight wrong passwords lock the account, even for the right one", async () => {
    await addPerson("locked", "care_executive");
    const p = phone(); await p.hello(); await p.approve();
    for (let i = 0; i < 8; i++) await p.login("locked", "Wrong-password-" + i);
    assert.match((await p.login("locked")).error, /locked for 15 minutes/);
  });
});

describe("a sign-in that must stop working", () => {
  test("no token", async () => assert.equal((await a.ask("sync", {}, { token: "" })).status, 401));
  for (const token of ["x", "Bearer", "a".repeat(43), "../../etc/passwd", "a".repeat(5000)]) test("a made-up token " + token.slice(0, 12), async () => assert.equal((await a.ask("sync", {}, { token })).status, 401));
  test("after blocking the device", async () => { const p = await phone().ready("yash"); await p.approve("block"); assert.equal((await p.sync()).status, 401); });
  test("after signing out", async () => { const p = await phone().ready("yash"); const { token } = p; await p.ask("logout"); assert.equal((await p.ask("sync", {}, { token })).status, 401); });
  for (const [label, edit] of [["after the account is switched off", id => ({ id, active: false })], ["after the role changes", id => ({ id, role: "employee" })]]) {
    test(label, async () => { const x = await addPerson("temp" + label.length, "care_executive"); const p = await phone().ready(x.username); await users.updateUser(owner, edit(x.id)); assert.equal((await p.sync()).status, 401); });
  }
  test("after the owner sets a new password", async () => { const x = await addPerson("resetme", "care_executive"); const p = await phone().ready("resetme"); await users.resetUserPassword(owner, { id: x.id, password: "Another-pass-22" }); assert.equal((await p.sync()).status, 401); });
  test("after a week without use", async () => { const p = await phone().ready("ravi"); await change("UPDATE sessions SET lastSeenAt = ? WHERE deviceId = ?", new Date(Date.now() - 8 * 86400000).toISOString(), p.id); assert.equal((await p.sync()).status, 401); });
  test("a browser after twelve hours", async () => { const p = await phone({ web: true }).ready("ravi"); const s = await query("SELECT expiresAt FROM sessions WHERE deviceId = ?", p.id); assert.ok(Date.parse(s.expiresAt) - Date.now() <= 12 * 3600000); });
  test("a phone's token is no portal cookie", async () => assert.equal(await auth.currentUser(a.token), null));
  test("a portal sign-in is no phone token", async () => { const token = await auth.signIn({ username: "backend", password: staffPassword }); assert.equal((await a.ask("sync", {}, { token })).status, 401); });
  test("a care executive cannot sign in to a portal", async () => assert.rejects(auth.signIn({ username: "yash", password: staffPassword }), /Ovira Work app only/));
  test("the device row disappearing ends the sign-in", async () => { const p = await phone().ready("ravi"); await change("DELETE FROM staff_devices WHERE id = ?", p.id); assert.equal((await p.sync()).status, 401); });
});

describe("rules and shift", () => {
  test("no shift before the rules", async () => { const p = await phone().ready("yash", { shift: false }); await change("UPDATE staff_devices SET policyUserId = '' WHERE id = ?", p.id); assert.equal((await p.ask("shift", { on: true })).status, 400); });
  test("clients stay visible outside a shift, without an alarm", async () => {
    const x = await addPerson("offduty", "care_executive"); const p = await phone().ready("offduty", { shift: false }); const c = await addClient({ to: x.id });
    const { data } = await p.sync(); assert.deepEqual(data.clients.map(item => item.id), [c.id]); assert.deepEqual(data.newClients, []); assert.equal((await p.client(c.id)).status, 200);
  });
  test("older rules have to be accepted again", async () => {
    const p = await phone().ready("offduty", { shift: false }); await change("UPDATE staff_devices SET policyVersion = '2' WHERE id = ?", p.id);
    const { data } = await p.sync(); assert.equal(data.policyAccepted, false); assert.deepEqual(data.clients, []); assert.equal((await p.ask("overview", {}, { method: "GET" })).status, 400);
    await p.ask("policy"); assert.equal((await p.sync()).data.policyAccepted, true);
  });
  for (const [resource, data] of [["call", {}], ["whatsapp", { text: "Hi" }], ["sms", { text: "Hi" }], ["mail", { subject: "Hi", text: "Hi" }]]) {
    test(resource + " is refused outside a shift", async () => { const p = await phone().ready("offduty", { shift: false }); assert.match((await p.ask(resource, { leadId: mine.id, ...data })).error, /Start your shift/); });
  }
  test("starting twice makes one shift", async () => { await a.ask("shift", { on: true }); await a.ask("shift", { on: true }); assert.equal(await count("shifts WHERE userId = ? AND endedAt = ''", yash.id), 1); });
  test("starting ten times at once makes one shift", async () => {
    const x = await addPerson("eager", "care_executive"); const p = await phone().ready("eager", { shift: false });
    await Promise.all(Array.from({ length: 10 }, () => p.ask("shift", { on: true }))); assert.equal(await count("shifts WHERE userId = ? AND endedAt = ''", x.id), 1);
  });
  test("ending twice keeps the first end", async () => { const x = await addPerson("ender", "care_executive"); const p = await phone().ready("ender"); await p.ask("shift", { on: false }); const first = (await query("SELECT endedAt FROM shifts WHERE userId = ?", x.id)).endedAt; await p.ask("shift", { on: false }); assert.equal((await query("SELECT endedAt FROM shifts WHERE userId = ?", x.id)).endedAt, first); });
  test("only a real yes starts a shift", async () => { const x = await addPerson("vague", "care_executive"); const p = await phone().ready("vague", { shift: false }); await p.ask("shift", { on: "true" }); assert.equal(await count("shifts WHERE userId = ?", x.id), 0); });
  test("the owner can end someone's shift and the app follows", async () => { const x = await addPerson("ended", "care_executive"); const p = await phone().ready("ended"); await app.changeStaffPhone(owner, { action: "shift-end", userId: x.id }); assert.equal((await p.sync()).data.shift.on, false); });
});

describe("dashboard, remarks and deals", () => {
  let x, p, c, d;
  const overview = who => who.ask("overview", {}, { method: "GET" }).then(answer => answer.data);
  before(async () => { x = await addPerson("counter", "care_executive"); p = await phone().ready("counter", { shift: false }); c = await addClient({ to: x.id }); d = await addClient({ to: x.id }); });
  test("counts the clients received", async () => { const o = await overview(p); assert.deepEqual([o.received, o.closed, o.active], [{ month: 2, total: 2 }, { month: 0, total: 0 }, 2]); });
  test("a remark works outside a shift and shows on the dashboard", async () => { assert.equal((await p.ask("remark", { leadId: c.id, text: "Prefers evenings" })).status, 200); assert.equal((await overview(p)).remarks[0].text, "Prefers evenings"); });
  test("a remark needs text", async () => assert.equal((await p.ask("remark", { leadId: c.id, text: " " })).status, 400));
  test("a remark with a number is refused", async () => assert.equal((await p.ask("remark", { leadId: c.id, text: "ring 98765 43210" })).status, 400));
  for (const resource of ["remark", "deal-closed"]) test(resource + " on another's client is refused", async () => assert.equal((await b.ask(resource, { leadId: c.id, text: "Mine" })).status, 403));
  test("a deal needs a remark", async () => { assert.equal((await p.ask("deal-closed", { leadId: d.id })).status, 400); assert.notEqual((await row(d.id)).status, "Closed"); });
  test("a closed deal counts, once, and leaves the list", async () => {
    assert.equal((await p.ask("deal-closed", { leadId: d.id, text: "Signed today" })).status, 200); assert.equal((await p.ask("deal-closed", { leadId: d.id, text: "Again" })).status, 400);
    const o = await overview(p); assert.deepEqual([o.closed, o.active, o.deals[0].id], [{ month: 1, total: 1 }, 1, d.id]); assert.deepEqual((await p.sync()).data.clients.map(item => item.id), [c.id]);
  });
  test("a client lost by the office is no deal", async () => { const e = await addClient({ to: x.id }); await leads.updateLead(manager, { id: e.id, updatedAt: (await row(e.id)).updatedAt, status: "Closed", lostReason: "Cost" }); assert.equal((await overview(p)).closed.total, 1); });
  test("Not Interested cannot have a closed deal as reason", async () => assert.rejects(async () => leads.updateLead(manager, { id: c.id, updatedAt: (await row(c.id)).updatedAt, status: "Not Interested", lostReason: "Deal closed" }), /reason/));
  test("attendance: two shifts on one India day, one after midnight UTC", async () => {
    const day = new Date(Date.now() + 5.5 * 3600000 - 2 * 86400000).toISOString().slice(0, 10), at = time => new Date(day + "T" + time + ":00+05:30").toISOString();
    for (const [from, to] of [["04:00", "05:00"], ["09:30", "18:00"]]) await change("INSERT INTO shifts (id, userId, startedAt, startedBy, endedAt, endedBy) VALUES (?, ?, ?, 'x', ?, 'x')", randomUUID(), x.id, at(from), at(to));
    const { attendance } = await overview(p); assert.equal(attendance.length, 1); assert.deepEqual([attendance[0].start, attendance[0].end, attendance[0].worked, attendance[0].shifts], ["04:00", "18:00", "9 h 30 min", 2]);
  });
  test("a running shift has no end", async () => { await p.ask("shift", { on: true }); assert.equal((await overview(p)).attendance[0].end, ""); await p.ask("shift", { on: false }); });
  test("the dashboard is only one's own", async () => assert.ok(!(await overview(b)).deals.some(item => item.id === d.id)));
  test("the trend has six months, newest last, and sums the totals", async () => {
    const o = await overview(p); assert.equal(o.trend.length, 6);
    assert.equal(o.trend.reduce((sum, month) => sum + month.received, 0), o.received.total);
    assert.equal(o.trend.reduce((sum, month) => sum + month.closed, 0), o.closed.total);
    assert.ok(o.trend.every(month => typeof month.name === "string" && month.name));
  });
  test("the close rate is the share of leads that became deals", async () => {
    const o = await overview(p); assert.equal(o.closeRate, Math.round((o.closed.total / o.received.total) * 100));
  });
  test("the dashboard carries the person's own name", async () => assert.equal((await overview(p)).user, "Counter"));
});

describe("location", () => {
  const point = (extra = {}) => ({ at: Date.now(), lat: 28.4744, lng: 77.504, accuracy: 12.4, ...extra }), places = () => count("staff_locations WHERE userId = ?", yash.id);
  test("is off from the start and refuses every place", async () => { assert.deepEqual((await a.sync()).data.location, { on: false, agreed: false }); assert.equal((await a.ask("gps", { action: "agree" })).status, 400); assert.equal((await a.ask("location", { points: [point()] })).status, 400); });
  for (const who of ["manager", "backend", "employee", "yash"]) test(who + " can neither switch it on nor look", async () => { for (const [method, data] of [["PATCH", { on: true, confirmed: true }], ["GET", {}]]) assert.equal((await panel(people[who], "locations", method, data)).refused, "ForbiddenError"); });
  test("the owner must confirm the checks", async () => assert.equal((await panel(owner, "locations", "PATCH", { on: true })).refused, "InputError"));
  test("switched on, it still waits for the person", async () => { await panel(owner, "locations", "PATCH", { on: true, confirmed: true }); assert.deepEqual((await a.sync()).data.location, { on: true, agreed: false }); assert.equal((await a.ask("location", { points: [point()] })).status, 400); });
  test("after the yes a place is saved once, also outside a shift", async () => { await a.ask("gps", { action: "agree" }); await a.ask("shift", { on: false }); const p = point(); await a.ask("location", { points: [p] }); await a.ask("location", { points: [p] }); assert.equal(await places(), 1); await a.ask("shift", { on: true }); });
  test("nonsense places are dropped", async () => { const n = await places(); assert.equal((await a.ask("location", { points: [point({ lat: 91 }), point({ lng: "77" }), point({ at: "x" }), point({ at: Date.now() + 3600000 }), point({ at: Date.now() - 8 * 86400000 }), null] })).data.saved, 0); assert.equal(await places(), n); assert.equal((await a.ask("location", { points: Array(101).fill(point()) })).status, 400); assert.equal((await a.ask("location", { points: "x" })).status, 400); });
  test("another person and a browser cannot send any", async () => { assert.equal((await b.ask("location", { points: [point()] })).status, 400); assert.equal((await web.sync()).data.location.on, false); assert.equal((await web.ask("gps", { action: "agree" })).status, 400); });
  test("the owner sees the last place, and looking at a day is logged", async () => {
    const all = await handlers.locations.GET(owner, { query: {} }); assert.equal(all.people.find(item => item.id === yash.id).last.lat, 28.4744);
    const n = await count("audit_log WHERE action = 'location.view'"); assert.equal((await handlers.locations.GET(owner, { query: { userId: yash.id } })).points.length, 1); assert.equal(await count("audit_log WHERE action = 'location.view'"), n + 1);
  });
  test("places older than 30 days are deleted", async () => { await change("INSERT INTO staff_locations (id, userId, deviceId, at, lat, lng) VALUES ('old', ?, 'x', ?, 1, 1)", yash.id, new Date(Date.now() - 31 * 86400000).toISOString()); await a.ask("location", { points: [] }); assert.equal(await count("staff_locations WHERE id = 'old'"), 0); });
  test("the phone cannot withdraw, only the owner's switch stops it", async () => { assert.equal((await a.ask("gps", { action: "withdraw" })).status, 400); assert.equal((await a.ask("location", { points: [point()] })).status, 200); await panel(owner, "locations", "PATCH", { on: false }); assert.equal((await a.ask("location", { points: [point()] })).status, 400); await panel(owner, "locations", "PATCH", { on: true, confirmed: true }); });
  test("a device that was given back sends no places", async () => { await panel(owner, "staff-phones", "POST", { id: a.id, action: "release" }); assert.equal((await a.sync()).data.location.on, false); assert.equal((await a.ask("location", { points: [point()] })).status, 400); await panel(owner, "staff-phones", "POST", { id: a.id, action: "keep" }); assert.equal((await a.sync()).data.location.on, true); });
});

describe("one executive cannot reach another's client", () => {
  const tries = [["the client page", p => p.client(theirs.id)], ["a call", p => p.ask("call", { leadId: theirs.id })], ["WhatsApp", p => p.ask("whatsapp", { leadId: theirs.id, text: "Hi" })], ["the WhatsApp template", p => p.ask("whatsapp", { leadId: theirs.id, template: true })],
    ["SMS", p => p.ask("sms", { leadId: theirs.id, text: "Hi" })], ["email", p => p.ask("mail", { leadId: theirs.id, subject: "Hi", text: "Hi" })], ["a recording note", p => p.ask("mic", { leadId: theirs.id, action: "told" })]];
  for (const [label, go] of tries) test(label, async () => { await clearCalls(); const events = await count("lead_events WHERE leadId = ?", theirs.id); assert.equal((await go(a)).status, 403); assert.equal(await count("lead_events WHERE leadId = ?", theirs.id), events); });
  test("not in the list", async () => { const { data } = await a.sync(); assert.ok(data.clients.some(c => c.id === mine.id) && !data.clients.some(c => c.id === theirs.id)); });
  test("dialling another's started call", async () => { const { data } = await callClient(b, theirs.id); assert.equal((await a.ask("dial", { id: data.id })).status, 400); });
  test("ending another's call", async () => { const { data } = await callClient(b, theirs.id); assert.equal((await a.ask("call-ended", { id: data.id, status: "completed", seconds: 5 })).status, 400); });
  test("saving another's result", async () => { const { data } = await callClient(b, theirs.id); assert.equal((await a.ask("result", { id: data.id, outcome: "Interested", note: "x", followUpAt: tomorrow })).status, 403); });
  test("taking another's SMS", async () => { await b.ask("sms", { leadId: theirs.id, text: "for Amit" }); assert.ok(!(await a.ask("sms-take")).data.some(m => m.text === "for Amit")); assert.ok((await b.ask("sms-take")).data.some(m => m.text === "for Amit")); });
  test("a wrong, empty or hostile client ID", async () => { for (const id of ["", "x", randomUUID(), "' OR '1'='1", "%"]) assert.ok([400, 403].includes((await a.client(encodeURIComponent(id))).status), id); });
  test("after the client moves to someone else", async () => {
    const c = await addClient({ to: yash.id }); assert.equal((await a.client(c.id)).status, 200);
    await leads.updateLead(manager, { id: c.id, updatedAt: (await row(c.id)).updatedAt, assignedTo: ravi.id });
    assert.equal((await a.client(c.id)).status, 403); assert.equal((await b.client(c.id)).status, 200);
  });
  test("a call started before the client moved gives no number afterwards", async () => {
    const c = await addClient({ to: yash.id }); const { data } = await callClient(a, c.id);
    await leads.updateLead(manager, { id: c.id, updatedAt: (await row(c.id)).updatedAt, assignedTo: ravi.id });
    assert.equal((await a.ask("dial", { id: data.id })).data?.number, undefined);
  });
  test("an SMS written before the client moved is not handed out", async () => {
    const c = await addClient({ to: yash.id }); await a.ask("sms-take"); await a.ask("sms", { leadId: c.id, text: "late words" });
    await leads.updateLead(manager, { id: c.id, updatedAt: (await row(c.id)).updatedAt, assignedTo: ravi.id });
    for (const p of [a, b]) assert.ok(!(await p.ask("sms-take")).data.some(m => m.text === "late words"));
  });
});

describe("the number stays hidden", () => {
  const spoken = "9870001234", places = [["name", { name: "Priya " + spoken }], ["address", { address: "House 4, " + spoken }], ["message", { message: "Call 98 7000 1234 or client@private.test" }]];
  for (const [where, extra] of places) test("typed into the " + where + " by the client", async () => { const c = await addClient({ to: yash.id, ...extra }); assert.match(JSON.stringify((await a.client(c.id)).data), /hidden\]/); await a.sync(); });
  test("in the office's note", async () => { const c = await addClient(); await leads.deskResult(backend, { id: c.id, updatedAt: (await row(c.id)).updatedAt, result: "confirmed", assignedTo: yash.id, note: "Husband: 98700 01234" }); await a.client(c.id); });
  test("in a WhatsApp from the client", async () => { await change("INSERT INTO whatsapp_messages (id, leadId, userId, username, direction, templateName, body, waMessageId, status, at) VALUES (?, ?, '', 'Patient', 'in', '', 'my other no is 98700-01234', ?, 'received', ?)", randomUUID(), mine.id, randomUUID(), new Date().toISOString()); assert.match(JSON.stringify((await a.client(mine.id)).data.history), /number hidden/); });
  test("in an SMS from the client", async () => { await a.ask("sms-in", { id: randomUUID(), number: mine.phone, text: "write to me@private.test" }); assert.match(JSON.stringify((await a.client(mine.id)).data.history), /email hidden/); });
  test("in an email from the client", async () => { await messages.storeInboundMail("From: P <" + mine.email + ">\r\nSubject: 98700 01234\r\nMessage-ID: <" + randomUUID() + "@x>\r\n\r\nReach me at 98700 01234 or " + mine.email); await a.client(mine.id); });
  test("in an answer to a refused message", async () => assert.equal((await a.ask("sms", { leadId: mine.id, text: "call 98700 01234" })).status, 400));
  test("in a call result", async () => { const { data } = await callClient(); await a.ask("call-ended", { id: data.id, status: "completed", seconds: 9 }); assert.equal((await a.ask("result", { id: data.id, outcome: "Interested", note: "her number 98700 01234", followUpAt: tomorrow })).status, 200); });
  test("in the clients' list for the panel, if an executive is let in", async () => { await users.saveUserOverrides(owner, { id: ravi.id, overrides: { "app.only": "deny", "dashboard.view": "allow" } }); const p = await person(ravi.id); for (const [r, d] of [["leads", {}], ["leads", { id: theirs.id }], ["today", {}], ["analytics", {}]]) assert.doesNotMatch(JSON.stringify((await panel(p, r, "GET", d)).data), leak, r); await users.saveUserOverrides(owner, { id: ravi.id, overrides: {} }); });
  test("searching for part of a hidden number finds nothing", async () => { const p = await person(yash.id); for (const q of [mine.phone.slice(0, 6), mine.phone.slice(-4), "987", mine.email.slice(0, 7), "@private"]) assert.equal((await leads.listLeads(p, { q })).total, 0, q); });
  test("an export without the number switch hides it everywhere", async () => { const x = await addPerson("exporter", "backend", { overrides: { "leads.seePhone": "deny", "leads.seeEmail": "deny", "leads.export": "allow" } }); await addClient({ name: "N 98700 01234", message: "98700 01234" }); assert.doesNotMatch(await leads.exportLeads(x), leak); });
  test("the answer after sending is as clean as the page", async () => assert.equal((await a.ask("sms", { leadId: mine.id, text: "See you" })).status, 200));
  for (const resource of ["dial", "sms-take", "caller", "sms-in"]) {
    test(resource + " is refused in a browser", async () => assert.equal((await web.ask(resource, { number: mine.phone, id: randomUUID(), text: "x" })).status, 403));
    test(resource + " is refused on a phone that is not fully locked", async () => { const p = await phone({ lock: "kiosk" }).ready("yash"); assert.equal((await p.ask(resource, { number: mine.phone, id: randomUUID(), text: "x" })).status, 403); });
  }
  test("unlocking a phone stops numbers at its next check", async () => { const p = await phone().ready("yash"); p.lock = "off"; await p.sync(); assert.equal((await p.ask("sms-take")).status, 403); });
  test("a browser cannot claim to be locked", async () => { const p = await phone({ web: true, lock: "full" }).ready("yash"); assert.equal((await p.sync()).data.phone.sim, false); assert.equal((await p.ask("sms-take")).status, 403); });
});

describe("calls from the SIM", () => {
  test("the number is given once", async () => { const { data } = await callClient(); assert.equal((await a.ask("dial", { id: data.id })).data.number, "+91" + mine.phone); assert.equal((await a.ask("dial", { id: data.id })).status, 400); });
  test("asked for ten times at once, it is given once", async () => { const { data } = await callClient(); const answers = await Promise.all(Array.from({ length: 10 }, () => a.ask("dial", { id: data.id }))); assert.equal(answers.filter(x => x.data?.number).length, 1); });
  test("not after a minute", async () => { const { data } = await callClient(); await change("UPDATE calls SET startedAt = ? WHERE id = ?", new Date(Date.now() - 61000).toISOString(), data.id); assert.equal((await a.ask("dial", { id: data.id })).status, 400); });
  test("not after the call ended", async () => { const { data } = await callClient(); await a.ask("call-ended", { id: data.id, status: "failed", seconds: 0 }); assert.equal((await a.ask("dial", { id: data.id })).status, 400); });
  test("not for a made-up call", async () => assert.equal((await a.ask("dial", { id: randomUUID() })).status, 400));
  test("the start of a call does not contain the number", async () => assert.deepEqual(Object.keys((await callClient()).data).sort(), ["id", "name"]));
  test("a call without a saved result stops the next one", async () => { const { data } = await callClient(); await a.ask("call-ended", { id: data.id, status: "no-answer", seconds: 0 }); assert.match((await a.ask("call", { leadId: mine.id })).error, /result/); });
  test("a browser cannot call", async () => { await clearCalls(); assert.equal((await web.ask("call", { leadId: mine.id })).status, 400); });
  for (const [status, saved] of [["completed", "completed"], ["busy", "busy"], ["no-answer", "no-answer"], ["failed", "failed"], ["hacked", "failed"], [undefined, "failed"]]) test("ending as " + status, async () => { const { data } = await callClient(); await a.ask("call-ended", { id: data.id, status, seconds: 1 }); assert.equal((await query("SELECT status FROM calls WHERE id = ?", data.id)).status, saved); });
  for (const [seconds, saved] of [[0, 0], [65, 65], ["12", 12], [-5, 0], [1e9, 86400], ["abc", 0], [null, 0], [1.9, 1]]) test("a length of " + seconds, async () => { const { data } = await callClient(); await a.ask("call-ended", { id: data.id, status: "completed", seconds }); assert.equal(Number((await query("SELECT durationSec FROM calls WHERE id = ?", data.id)).durationSec), saved); });
  test("the end reported twice counts once", async () => { const { data } = await callClient(); await a.ask("call-ended", { id: data.id, status: "completed", seconds: 60 }); await a.ask("call-ended", { id: data.id, status: "failed", seconds: 0 }); const c = await query("SELECT * FROM calls WHERE id = ?", data.id); assert.equal(c.status, "completed"); });
  test("the end reported five times at once leaves one line in the history", async () => { const { data } = await callClient(); const n = await count("lead_events WHERE leadId = ?", mine.id); await Promise.all(Array.from({ length: 5 }, () => a.ask("call-ended", { id: data.id, status: "completed", seconds: 60 }))); assert.equal(await count("lead_events WHERE leadId = ?", mine.id), n + 1); });
  test("a client whose number was mistyped cannot be dialled", async () => { const c = await addClient({ to: yash.id }); await change("UPDATE leads SET phone = '123' WHERE id = ?", c.id); assert.equal((await callClient(a, c.id)).status, 400); });
});

describe("someone calls the company phone", () => {
  const ring = number => a.ask("caller", { number });
  for (const [label, form] of [["+91", n => "+91" + n], ["0", n => "0" + n], ["91", n => "91" + n], ["spaces", n => "+91 " + n.slice(0, 5) + " " + n.slice(5)], ["nothing", n => n]]) test("their own client is known with " + label + " in front", async () => assert.equal((await ring(form(mine.phone))).data.name, "Priya Sharma"));
  test("a colleague's client stays unknown on the screen", async () => assert.equal((await ring(theirs.phone)).data.name, ""));
  test("but the missed call reaches that client's record", async () => { const { data } = await ring(theirs.phone); await a.ask("call-ended", { id: data.id, status: "no-answer", seconds: 0 }); assert.equal(await count("calls WHERE id = ? AND leadId = ?", data.id, theirs.id), 1); assert.ok((await b.sync()).data.clients.find(c => c.id === theirs.id).missed); });
  test("a stranger is unknown and only the owner's log has the number", async () => { assert.deepEqual((await ring("+919111122222")).data, { id: "", clientId: "", name: "" }); assert.equal(await count("audit_log WHERE action = 'call.unknown' AND target LIKE '%9111122222'"), 1); });
  test("a colleague shows as Ovira", async () => assert.equal((await ring("+91 90000 00002")).data.name, "Ovira: Ravi"));
  for (const number of ["", null, "Private", "123", {}, "'; DROP TABLE calls; --"]) test("a hidden or odd number " + JSON.stringify(number), async () => { const answer = await ring(number); assert.equal(answer.status, 200); assert.equal(answer.data.name, ""); });
  test("a client also rings outside the shift by name", async () => { const x = await addPerson("resting", "care_executive"); const p = await phone().ready("resting", { shift: false }); const c = await addClient({ name: "Neha Gupta", to: x.id }); assert.equal((await p.ask("caller", { number: c.phone })).data.name, "Neha Gupta"); });
  test("a caller whose details were removed is unknown", async () => { const c = await addClient({ to: yash.id }); await leads.anonymizeLead(owner, { id: c.id }); assert.equal((await ring(c.phone)).data.name, ""); });
  test("the newest of two enquiries with one number is used", async () => { const c = await addClient({ name: "Old Name", to: yash.id }); await change("UPDATE leads SET createdAt = '2020-01-01T00:00:00.000Z' WHERE id = ?", c.id); await leads.newLead({ id: randomUUID(), name: "New Name", phone: c.phone, contact: "Phone", consent: true }); await change("UPDATE leads SET assignedTo = ? WHERE phoneKey = ?", yash.id, c.phone); assert.equal((await ring(c.phone)).data.name, "New Name"); });
});

describe("the result of a call", () => {
  const save = async data => { const call = await callClient(); await a.ask("call-ended", { id: call.data.id, status: "completed", seconds: 5 }); return a.ask("result", { id: call.data.id, outcome: "Interested", note: "Fine", followUpAt: tomorrow, ...data }); };
  for (const [label, data] of [["no remark", { note: "" }], ["a remark of spaces", { note: "   " }], ["no next date", { followUpAt: "" }], ["an impossible date", { followUpAt: "2026-02-30T10:00" }], ["a wrong date", { followUpAt: "soon" }], ["an unknown outcome", { outcome: "Maybe" }], ["no reason for a no", { outcome: "Not interested" }], ["a made-up reason", { outcome: "Not interested", lostReason: "Because" }], ["a very long remark", { note: "x".repeat(1001) }], ["the outcome 'constructor'", { outcome: "constructor" }]]) test("refused with " + label, async () => assert.equal((await save(data)).status, 400));
  for (const [outcome, status] of [["Interested", "Contacted"], ["Call back", "Follow-up Required"], ["Booked", "Appointment Booked"]]) test(outcome + " moves the client on", async () => { await change("UPDATE leads SET status = 'New' WHERE id = ?", mine.id); assert.equal((await save({ outcome })).data.status, status); assert.ok((await row(mine.id)).followUpAt); });
  test("not interested closes the client", async () => { const c = await addClient({ to: yash.id }); const call = await callClient(a, c.id); await a.ask("result", { id: call.data.id, outcome: "Not interested", note: "No", lostReason: "Cost" }); assert.equal((await row(c.id)).status, "Not Interested"); assert.ok(!(await a.sync()).data.clients.some(x => x.id === c.id)); });
  test("a refused impossible date leaves the call open for its result", async () => { const call = await callClient(); await a.ask("call-ended", { id: call.data.id, status: "completed", seconds: 5 }); await a.ask("result", { id: call.data.id, outcome: "Interested", note: "Fine", followUpAt: "2026-02-30T10:00" }); assert.equal((await query("SELECT outcome FROM calls WHERE id = ?", call.data.id)).outcome, ""); });
});

describe("SMS from the SIM", () => {
  const write = text => a.ask("sms", { leadId: mine.id, text });
  test("goes to the phone once, with the number", async () => { await a.ask("sms-take"); await write("Once only"); const [sms] = (await a.ask("sms-take")).data; assert.equal(sms.number, "+91" + mine.phone); assert.equal((await a.ask("sms-take")).data.length, 0); });
  test("asked for ten times at once, it goes out once", async () => { await write("Just one"); const answers = await Promise.all(Array.from({ length: 10 }, () => a.ask("sms-take"))); assert.equal(answers.flatMap(x => x.data).filter(m => m.text === "Just one").length, 1); });
  for (const [ok, status] of [[true, "sent"], [false, "failed"], ["true", "failed"]]) test("reported " + JSON.stringify(ok) + " as sent", async () => { await write("Report " + ok); const sms = (await a.ask("sms-take")).data.at(-1); await a.ask("sms-sent", { id: sms.id, ok }); assert.equal((await query("SELECT status FROM client_messages WHERE id = ?", sms.id)).status, status); });
  test("another phone cannot mark it as sent", async () => { await write("Mine"); const sms = (await a.ask("sms-take")).data.at(-1); await b.ask("sms-sent", { id: sms.id, ok: true }); assert.equal((await query("SELECT status FROM client_messages WHERE id = ?", sms.id)).status, "sending"); });
  test("a day-old one is given up, not sent late", async () => { await write("Too late"); await change("UPDATE client_messages SET at = ? WHERE body = 'Too late'", new Date(Date.now() - 90000000).toISOString()); assert.ok(!(await a.ask("sms-take")).data.some(m => m.text === "Too late")); assert.equal((await query("SELECT status FROM client_messages WHERE body = 'Too late'")).status, "failed"); });
  for (const text of ["", "   ", "x".repeat(601)]) test("a text of " + text.length + " characters is refused", async () => assert.equal((await write(text)).status, 400));
  test("Hindi, emoji and line breaks arrive unchanged", async () => { const text = "नमस्ते 🙏\nकल 11 बजे?"; await write(text); assert.equal((await a.ask("sms-take")).data.at(-1).text, text); });
  test("code in a text stays text", async () => { const text = "<script>alert(1)</script>'\"; DROP TABLE leads"; await write(text); assert.ok((await a.client(mine.id)).data.history.some(x => x.text === text)); });
  test("an arrived SMS is saved once, however often it is sent", async () => { const id = randomUUID(); for (let i = 0; i < 3; i++) assert.equal((await a.ask("sms-in", { id, number: "+91" + mine.phone, text: "Yes" })).data.known, true); assert.equal(await count("client_messages WHERE id = ?", id), 1); });
  test("sent five times at once, it is still saved once and never fails", async () => { const id = randomUUID(); const answers = await Promise.all(Array.from({ length: 5 }, () => a.ask("sms-in", { id, number: mine.phone, text: "Race" }))); assert.ok(answers.every(x => x.status === 200), JSON.stringify(answers)); assert.equal(await count("client_messages WHERE id = ?", id), 1); });
  test("a stranger's SMS only reaches the owner's log", async () => { assert.equal((await a.ask("sms-in", { id: randomUUID(), number: "+919222233333", text: "Hello" })).data.known, false); assert.equal(await count("audit_log WHERE action = 'sms.unknown' AND target = '+919222233333'"), 1); });
  test("a sender with letters is a stranger", async () => assert.equal((await a.ask("sms-in", { id: randomUUID(), number: "VM-HDFCBK", text: "OTP 123456" })).data.known, false));
  for (const id of ["", "x", "../../x", randomUUID().toUpperCase().replace(/[A-F]/g, "Z")]) test("an arrived SMS with the ID " + JSON.stringify(id).slice(0, 14) + " is refused", async () => assert.equal((await a.ask("sms-in", { id, number: mine.phone, text: "x" })).status, 400));
  test("a client's SMS puts them on the to-do list", async () => { await a.ask("sms-in", { id: randomUUID(), number: mine.phone, text: "Please call" }); assert.ok((await a.sync()).data.clients.find(c => c.id === mine.id).unread); });
});

describe("WhatsApp", () => {
  const sign = (raw, secret = "app-secret") => "sha256=" + createHmac("sha256", secret).update(raw).digest("hex");
  const arrive = (message, secret) => { const raw = Buffer.from(JSON.stringify({ entry: [{ changes: [{ value: { messages: [message] } }] }] })); return telephony.whatsappWebhook(raw, sign(raw, secret)); };
  const text = (body, from = "91" + mine.phone, id = randomUUID()) => ({ id, from, type: "text", text: { body }, timestamp: Math.floor(Date.now() / 1000) });
  test("says clearly that it is not set up", async () => assert.match((await a.ask("whatsapp", { leadId: mine.id, text: "Hi" })).error, /not set up/));
  test("can be set up by the owner", async () => { await telephony.saveTelephonySettings(owner, { whatsapp: { phoneNumberId: "1", accessToken: "token", appSecret: "app-secret", templateName: "hello" } }); assert.ok((await telephony.telephonySettings(owner)).whatsappReady); });
  test("the saved keys are never shown again", async () => assert.doesNotMatch(JSON.stringify(await telephony.telephonySettings(owner)), /app-secret|"token"/));
  test("a wrongly signed message is refused", async () => assert.equal(await arrive(text("forged"), "wrong"), false));
  test("a message without a signature is refused", async () => assert.equal(await telephony.whatsappWebhook(Buffer.from("{}"), ""), false));
  test("a signed message that is not JSON does no harm", async () => assert.equal(await telephony.whatsappWebhook(Buffer.from("{oops"), sign("{oops")), true));
  for (const raw of ["null", "[]", "{}", '{"entry":null}', '{"entry":[null]}', '{"entry":[{"changes":[null]}]}', '{"entry":[{"changes":[{"value":{"messages":[null]}}]}]}', '{"entry":[{"changes":[{"value":{"statuses":[null]}}]}]}', '{"entry":{}}', '{"entry":[{"changes":[{"value":{"messages":{}}}]}]}'])
    test("signed but odd: " + raw, async () => assert.equal(await telephony.whatsappWebhook(Buffer.from(raw), sign(raw)), true));
  test("a client's message opens free typing", async () => { await arrive(text("Hello")); assert.equal((await a.client(mine.id)).data.whatsapp.canType, true); });
  test("delivered twice, it is saved once", async () => { const id = randomUUID(); await arrive(text("Twice", undefined, id)); await arrive(text("Twice", undefined, id)); assert.equal(await count("whatsapp_messages WHERE waMessageId = ?", id), 1); });
  test("delivered five times at once, it is saved once", async () => { const id = randomUUID(); await Promise.all(Array.from({ length: 5 }, () => arrive(text("Race", undefined, id)))); assert.equal(await count("whatsapp_messages WHERE waMessageId = ?", id), 1); });
  test("a stranger's message is not saved under anyone", async () => { const n = await count("whatsapp_messages"); await arrive(text("Who?", "919333344444")); assert.equal(await count("whatsapp_messages"), n); });
  test("a picture shows as received, not as code", async () => { await arrive({ id: randomUUID(), from: "91" + mine.phone, type: "image", image: { id: "1" }, timestamp: "1" }); assert.equal(await count("whatsapp_messages WHERE body = '[image received]'"), 1); });
  test("the message goes to the client's number and the answer hides it", async () => { assert.equal((await a.ask("whatsapp", { leadId: mine.id, text: "Good morning" })).status, 200); assert.equal(sentToMeta.at(-1).to, "91" + mine.phone); });
  test("the template carries only the first name", async () => { await a.ask("whatsapp", { leadId: mine.id, template: true }); assert.deepEqual(sentToMeta.at(-1).template.components[0].parameters, [{ type: "text", text: "Priya" }]); });
  test("after 24 hours typing is closed again", async () => { await change("UPDATE whatsapp_messages SET at = ? WHERE leadId = ? AND direction = 'in'", new Date(Date.now() - 25 * 3600000).toISOString(), mine.id); assert.equal((await a.client(mine.id)).data.whatsapp.canType, false); });
  test("a status update changes only its own message", async () => { const raw = Buffer.from(JSON.stringify({ entry: [{ changes: [{ value: { statuses: [{ id: "unknown", status: "read" }, { id: "x", status: "exploded" }] } }] }] })); const n = await count("whatsapp_messages WHERE status = 'read'"); await telephony.whatsappWebhook(raw, sign(raw)); assert.equal(await count("whatsapp_messages WHERE status = 'read'"), n); });
  test("Meta's check of the address needs the right word", async () => { const { webhooks } = await telephony.telephonySettings(owner); assert.equal(await telephony.whatsappVerify({ "hub.mode": "subscribe", "hub.verify_token": webhooks.whatsappVerifyToken, "hub.challenge": "42" }), "42"); assert.equal(await telephony.whatsappVerify({ "hub.mode": "subscribe", "hub.verify_token": "guess", "hub.challenge": "42" }), null); });
});

describe("recording", () => {
  const id = () => randomUUID();
  test("is off from the start", async () => assert.deepEqual(await recordings.recordingSettings(), { calls: false, shift: false, screen: false }));
  test("nothing is accepted while it is off", async () => { await a.ask("mic", { action: "agree" }); assert.equal((await a.audio("shift", id())).status, 400); });
  for (const who of ["manager", "backend", "employee", "yash"]) test(who + " cannot switch it on", async () => assert.equal((await panel(people[who], "recordings", "PATCH", { calls: true, shift: true, confirmed: true })).refused, "ForbiddenError"));
  test("the owner must confirm the checks", async () => assert.equal((await panel(owner, "recordings", "PATCH", { calls: true, shift: true })).refused, "InputError"));
  test("the owner switches it on", async () => { await panel(owner, "recordings", "PATCH", { calls: true, shift: true, confirmed: true }); assert.deepEqual((await a.sync()).data.recording, { calls: true, shift: true, agreed: true }); });
  test("a person who did not agree is not recorded", async () => { assert.equal((await b.sync()).data.recording.agreed, false); assert.equal((await b.audio("shift", id())).status, 400); });
  test("a browser never records", async () => { await web.ask("mic", { action: "agree" }); assert.equal((await web.sync()).data.recording.shift, false); assert.equal((await web.audio("shift", id())).status, 400); });
  test("a shift recording is saved", async () => { const x = id(); assert.equal((await a.audio("shift", x)).status, 200); assert.equal(await count("shift_audio WHERE id = ?", x), 1); });
  test("sent twice, it is saved once", async () => { const x = id(); await a.audio("shift", x); await a.audio("shift", x); assert.equal(await count("shift_audio WHERE id = ?", x), 1); });
  test("a long one arrives in pieces and is complete", async () => { const x = id(); await a.audio("shift", x, { parts: 2, part: 0, bytes: Buffer.from("AAA") }); assert.equal(await count("shift_audio WHERE id = ?", x), 0); await a.audio("shift", x, { parts: 2, part: 1, bytes: Buffer.from("BBB") }); assert.equal(await (await recordings.shiftAudioFile(owner, x)).text(), "AAABBB"); });
  for (const [label, options, kind = "shift"] of [["an hour before the shift", { startedAt: Date.now() - 3600000 * 5 }], ["no start time", { startedAt: "" }], ["nonsense as time", { startedAt: "x" }], ["part 2 of 1", { part: 1, parts: 1 }], ["part -1", { part: -1 }], ["41 parts", { parts: 41 }], ["half a part", { part: 0.5, parts: 2 }], ["no sound", { bytes: Buffer.alloc(0) }]]) test("refused with " + label, async () => assert.equal((await a.audio(kind, id(), options)).status, 400));
  for (const bad of ["", "../../../etc/passwd", "x".repeat(36), "..%2f..%2fetc"]) test("a file name like " + JSON.stringify(bad).slice(0, 20) + " is refused", async () => assert.equal((await a.audio("shift", bad)).status, 400));
  test("more than 4 MB at once is refused", async () => assert.ok([400, 413].includes((await a.audio("shift", id(), { bytes: Buffer.alloc(4 * 1024 * 1024 + 1) })).status)));
  test("a call recording belongs to its call", async () => { const { data } = await callClient(); assert.equal((await a.audio("call", data.id)).status, 200); assert.ok((await query("SELECT recordingPath FROM calls WHERE id = ?", data.id)).recordingPath); });
  test("not to someone else's call", async () => { await b.ask("mic", { action: "agree" }); const { data } = await callClient(); assert.equal((await b.audio("call", data.id)).status, 400); await b.ask("mic", { action: "withdraw" }); });
  test("nor to a call that does not exist", async () => assert.equal((await a.audio("call", id())).status, 400));
  test("only the owner hears a shift", async () => { const x = id(); await a.audio("shift", x); for (const who of [manager, backend, employee, yash]) await assert.rejects(recordings.shiftAudioFile(who, x)); assert.equal((await recordings.shiftAudioFile(owner, x)).status, 200); });
  test("the owner listening is logged", async () => { const n = await count("audit_log WHERE action = 'shift.recording'"); const x = id(); await a.audio("shift", x); await recordings.shiftAudioFile(owner, x); assert.equal(await count("audit_log WHERE action = 'shift.recording'"), n + 1); });
  test("a deleted shift cannot be sent again", async () => { const x = id(); await a.audio("shift", x); const { shiftId } = await query("SELECT shiftId FROM shift_audio WHERE id = ?", x); await recordings.deleteRecording(owner, { shiftId }); await a.audio("shift", x); assert.equal((await query("SELECT path FROM shift_audio WHERE id = ?", x)).path, ""); await assert.rejects(recordings.shiftAudioFile(owner, x)); });
  test("a manager cannot delete one", async () => { const { data } = await callClient(); await a.audio("call", data.id); await assert.rejects(recordings.deleteRecording(manager, { id: data.id })); });
  test("removing a client's details removes their voice", async () => { const c = await addClient({ to: yash.id }); const { data } = await callClient(a, c.id); await a.audio("call", data.id); await leads.anonymizeLead(owner, { id: c.id }); const call = await query("SELECT * FROM calls WHERE id = ?", data.id); assert.equal(call.recordingPath, ""); assert.equal((await a.audio("call", data.id)).status, 400); });
  test("the microphone cannot be paused or withdrawn from the phone", async () => { for (const action of ["pause", "resume", "withdraw", "client-no", "listen"]) assert.equal((await a.ask("mic", { action })).status, 400); assert.equal((await a.sync()).data.recording.agreed, true); });
  test("telling a client at a visit is written down and does not stop recording", async () => { await a.ask("mic", { action: "told", leadId: mine.id }); assert.ok((await a.client(mine.id)).data.history.some(x => /recorded/.test(x.text))); assert.equal((await a.sync()).data.recording.agreed, true); });
  test("a second person on the phone is asked again", async () => { const p = await phone().ready("yash"); await p.ask("mic", { action: "agree" }); await p.login("ravi"); assert.equal((await p.sync()).data.recording.agreed, false); });
  test("switching off again stops everyone", async () => { await panel(owner, "recordings", "PATCH", { calls: false, shift: false }); await a.ask("mic", { action: "agree" }); assert.equal((await a.audio("shift", id())).status, 400); });
});

describe("the website form", () => {
  const send = extra => leads.newLead({ id: randomUUID(), name: "Test", phone: "9123456780", contact: "Phone", consent: true, ...extra });
  test("one press saves one enquiry", async () => { const id = randomUUID(); await send({ id }); assert.ok(await row(id)); });
  test("pressed ten times at once, one is saved", async () => { const id = randomUUID(); await Promise.all(Array.from({ length: 10 }, () => send({ id }))); assert.equal(await count("leads WHERE id = ?", id), 1); });
  test("fifty people at once are all saved, each with their own reference", async () => { const ids = Array.from({ length: 50 }, randomUUID); await Promise.all(ids.map((id, i) => send({ id, phone: "91234" + String(10000 + i) }))); const rows = (await all("SELECT id, referralId FROM leads")).filter(r => ids.includes(r.id)); assert.equal(rows.length, 50); assert.equal(new Set(rows.map(r => r.referralId)).size, 50); });
  test("the same number again is marked, not lost", async () => { const id = randomUUID(); await send({ phone: "9123400001" }); await send({ id, phone: "+91 91234 00001" }); assert.match((await row(id)).duplicateOf, /^OV-/); });
  test("sending again cannot change a saved enquiry", async () => { const id = randomUUID(); await send({ id, name: "First" }); await send({ id, name: "Second" }); assert.equal((await row(id)).name, "First"); });
  test("a robot's enquiry is dropped quietly", async () => { const id = randomUUID(); await send({ id, hp_nickname: "bot" }); assert.equal(await row(id), undefined); });
  const day = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  for (const [label, extra] of [["no name", { name: "" }], ["a name of spaces", { name: "  " }], ["a name of 121 letters", { name: "x".repeat(121) }], ["no phone", { phone: "" }], ["a short phone", { phone: "12345" }], ["letters in the phone", { phone: "98765abcde" }], ["a wrong email", { email: "a@b" }], ["email wanted but missing", { contact: "Email" }], ["an unknown contact way", { contact: "Fax" }], ["no consent", { consent: false }], ["consent as text", { consent: "true" }], ["a wrong ID", { id: "1" }], ["last month as date", { preferredDate: day(-30) }], ["a date in two years", { preferredDate: day(800) }], ["31 February", { preferredDate: "2027-02-31" }], ["a wrong time", { preferredTime: "noon" }], ["a message of 1001 letters", { message: "x".repeat(1001) }], ["a name that is a list", { name: ["a"] }], ["a phone that is a number", { phone: 9123456780 }], ["the time 99:99", { preferredTime: "99:99" }]])
    test("refused with " + label, async () => { const n = await count("leads"); await assert.rejects(send(extra), error => error.constructor.name === "InputError"); assert.equal(await count("leads"), n); });
  for (const [label, extra] of [["today", { preferredDate: day(0) }], ["a Hindi name", { name: "प्रिया शर्मा" }], ["an apostrophe", { name: "D'Souza" }], ["1000 letters", { message: "x".repeat(1000) }], ["SQL in the message", { message: "'); DROP TABLE leads; --" }], ["a script in the name", { name: "<script>alert(1)</script>" }], ["emoji", { message: "🙏🤰" }]]) test("accepted with " + label, async () => { const id = randomUUID(); await send({ id, ...extra }); const saved = await row(id); for (const [key, value] of Object.entries(extra)) assert.equal(saved[key], value); });
  test("fields nobody asked for are ignored", async () => { const id = randomUUID(); await send({ id, assignedTo: yash.id, confirmedAt: "x", status: "Closed" }); const saved = await row(id); assert.equal(saved.assignedTo, ""); assert.equal(saved.confirmedAt, ""); assert.equal(saved.status, "New"); });
});

describe("the office's desk", () => {
  const save = async (c, data, who = backend) => leads.deskResult(who, { id: c.id, updatedAt: (await row(c.id)).updatedAt, ...data });
  test("a new enquiry waits for a call", async () => { const before = (await leads.enquiryAlerts(backend)).waiting; await addClient(); assert.equal((await leads.enquiryAlerts(backend)).waiting, before + 1); });
  test("an executive cannot get a client before the office's call", async () => { const c = await addClient(); await assert.rejects(leads.updateLead(manager, { id: c.id, updatedAt: (await row(c.id)).updatedAt, assignedTo: yash.id }), /confirm/); assert.equal((await row(c.id)).assignedTo, ""); });
  test("nor by moving everything at once", async () => { const x = await addPerson("leaver", "employee"); const c = await addClient(); await change("UPDATE leads SET assignedTo = ? WHERE id = ?", x.id, c.id); await leads.reassignLeads(manager, { from: x.id, to: yash.id }); assert.equal((await row(c.id)).assignedTo, x.id); });
  test("nor by automatic assignment", async () => { await leads.saveAdminSettings(owner, { autoAssign: true }); const c = await addClient(); await leads.saveAdminSettings(owner, { autoAssign: false }); assert.ok(!["care_executive"].includes((await query("SELECT role FROM users WHERE id = ?", (await row(c.id)).assignedTo))?.role)); });
  test("confirm and assign in one step", async () => { const c = await addClient(); await save(c, { result: "confirmed", assignedTo: yash.id }); const r = await row(c.id); assert.equal(r.assignedTo, yash.id); assert.ok(r.confirmedAt && r.assignedAt); assert.equal(r.confirmedBy, backend.id); });
  test("the executive sees them as new, once", async () => { const c = await addClient({ to: yash.id }); assert.ok((await a.sync()).data.newClients.some(x => x.id === c.id)); await a.client(c.id); assert.ok(!(await a.sync()).data.newClients.some(x => x.id === c.id)); });
  test("two office people saving at once: one wins, one is told", async () => { const c = await addClient(); const { updatedAt } = await row(c.id); const done = await Promise.allSettled([yash, ravi].map(x => leads.deskResult(backend, { id: c.id, updatedAt, result: "confirmed", assignedTo: x.id }))); assert.equal(done.filter(x => x.status === "fulfilled").length, 1); });
  test("an old page cannot overwrite a newer change", async () => { const c = await addClient(); const { updatedAt } = await row(c.id); await save(c, { result: "no-answer" }); await assert.rejects(leads.deskResult(backend, { id: c.id, updatedAt, result: "confirmed" }), /Someone else/); });
  for (const [label, data] of [["no answer chosen", {}], ["an unknown answer", { result: "maybe" }], ["later without a time", { result: "later" }], ["a no without a reason", { result: "not-interested" }], ["an employee as executive", { result: "confirmed", assignedTo: "EMPLOYEE" }], ["a made-up person", { result: "confirmed", assignedTo: randomUUID() }], ["an impossible time", { result: "later", followUpAt: "2026-02-31T10:00" }]]) test("refused with " + label, async () => { const c = await addClient(); if (data.assignedTo === "EMPLOYEE") data.assignedTo = employee.id; await assert.rejects(save(c, data)); assert.equal((await row(c.id)).status, "New"); });
  test("no answer comes back in two hours", async () => { const c = await addClient(); await save(c, { result: "no-answer" }); const minutes = (Date.parse((await row(c.id)).followUpAt) - Date.now()) / 60000; assert.ok(minutes > 118 && minutes <= 120, minutes); });
  test("call later leaves the call list and returns when it is time", async () => { const c = await addClient(); await save(c, { result: "later", followUpAt: tomorrow }); assert.ok((await leads.desk(backend, { stage: "later" })).items.some(x => x.id === c.id)); await change("UPDATE leads SET followUpAt = ? WHERE id = ?", new Date(Date.now() - 1000).toISOString(), c.id); await change("UPDATE leads SET createdAt = '2020-01-01' WHERE id = ?", c.id); assert.ok((await leads.desk(backend, { stage: "call" })).items.some(x => x.id === c.id)); });
  test("an executive who left cannot be chosen", async () => { const x = await addPerson("gone", "care_executive"); await users.updateUser(owner, { id: x.id, active: false }); const c = await addClient(); await assert.rejects(save(c, { result: "confirmed", assignedTo: x.id })); });
  for (const who of ["employee", "yash", "typist"]) test(who + " has no desk", async () => { const c = await addClient(); await assert.rejects(leads.desk(people[who])); await assert.rejects(save(c, { result: "confirmed" }, people[who])); });
  test("the list shows the full number too", async () => { const c = await addClient(); assert.ok((await leads.desk(backend, {})).items.some(x => x.phone === c.phone)); });
  test("opening one enquiry shows it and is logged", async () => { const c = await addClient(); const n = await count("audit_log WHERE action = 'lead.view'"); assert.equal((await leads.desk(backend, { id: c.id })).number, c.phone); assert.equal(await count("audit_log WHERE action = 'lead.view'"), n + 1); });
  test("without the number switch it stays hidden there too", async () => { const x = await addPerson("blindback", "backend", { overrides: { "leads.seePhone": "deny", "leads.seeEmail": "deny" } }); const c = await addClient(); assert.doesNotMatch(JSON.stringify(await leads.desk(x, { id: c.id })), leak); });
});

describe("telling the client who looks after them", () => {
  test("an SMS waits on the executive's phone", async () => { await b.ask("sms-take"); const c = await addClient({ name: "Kavita Rao" }); await change("UPDATE leads SET assignedTo = ? WHERE id = ?", ravi.id, c.id); assert.deepEqual(await messages.announceAssignment(c.id), ["SMS"]); assert.match((await b.ask("sms-take")).data.at(-1).text, /Hello Kavita, this is Ravi from Ovira/); });
  test("nothing goes to a client who was given to an employee", async () => { const c = await addClient(); await change("UPDATE leads SET assignedTo = ? WHERE id = ?", employee.id, c.id); assert.deepEqual(await messages.announceAssignment(c.id), []); });
  test("switched off, nothing goes out", async () => { await messages.saveMessageSettings(owner, { assignment: { enabled: false, smsText: "x" } }); const c = await addClient({ to: ravi.id }); assert.deepEqual(await messages.announceAssignment(c.id), []); });
  for (const bad of ["{phone}", "{client.phone}{email}", "{password}"]) test("the text cannot use " + bad, async () => { const answer = messages.saveMessageSettings(owner, { assignment: { enabled: true, smsText: "Hi " + bad } }); if (/\{\w+\}/.test(bad)) await assert.rejects(answer, /not known/); });
  test("a name with a placeholder in it is not filled in twice", async () => { await messages.saveMessageSettings(owner, { assignment: { enabled: true, smsText: "Hello {client}" } }); const c = await addClient({ name: "{number}" }); await change("UPDATE leads SET assignedTo = ? WHERE id = ?", ravi.id, c.id); await messages.announceAssignment(c.id); assert.equal((await b.ask("sms-take")).data.at(-1).text, "Hello {number}"); });
  for (const who of ["manager", "backend", "employee", "yash"]) test(who + " cannot change these texts or the mailbox", async () => assert.equal((await panel(people[who], "client-messages", "PATCH", { mail: { address: "x@y.test", password: "p" } })).refused, "ForbiddenError"));
  test("a new mailbox address drops the old password", async () => { await messages.saveMessageSettings(owner, { mail: { address: "one@ovira.test", password: "secret" } }); assert.equal((await messages.saveMessageSettings(owner, { mail: { address: "two@ovira.test" } })).mail.hasPassword, false); });
  test("the mailbox password is never shown", async () => { await messages.saveMessageSettings(owner, { mail: { address: "one@ovira.test", password: "secret-word" } }); assert.doesNotMatch(JSON.stringify(await messages.messageSettings(owner)), /secret-word/); await messages.saveMessageSettings(owner, { mail: { address: "" } }); });
});

describe("removing someone's details", () => {
  test("nothing personal is left", async () => {
    const c = await addClient({ to: yash.id, message: "secret wish", adClickType: "gclid", adClickId: "A".repeat(20) }); await a.ask("sms", { leadId: c.id, text: "hello there" });
    await leads.anonymizeLead(owner, { id: c.id }); const saved = JSON.stringify(await row(c.id));
    assert.doesNotMatch(saved, leak); assert.doesNotMatch(saved, /secret wish|Priya|AAAAAAAA/); for (const table of ["lead_events", "client_messages", "whatsapp_messages"]) assert.equal(await count(table + " WHERE leadId = ?", c.id), 0);
  });
  test("the executive no longer sees them", async () => { const c = await addClient({ to: yash.id }); await leads.anonymizeLead(owner, { id: c.id }); assert.equal((await a.client(c.id)).status, 400); assert.ok(!(await a.sync()).data.clients.some(x => x.id === c.id)); });
  for (const who of ["manager", "backend", "employee", "yash"]) test(who + " cannot do it", async () => assert.equal((await panel(people[who], "leads", "DELETE", { id: mine.id })).refused, "ForbiddenError"));
  for (const months of [5, 0, -1, "all", 121]) test("cleaning up after " + months + " months is refused", async () => assert.equal((await panel(owner, "leads-retention", "POST", { months })).refused, "InputError"));
});

describe("odd requests to the phone's address", () => {
  for (const [label, data] of [["not JSON", "{oops"], ["a list", "[]"], ["null", "null"], ["a word", '"hi"'], ["an empty body", ""]]) test(label, async () => assert.equal((await a.ask("sms", data)).status, 400));
  test("33 KB is too much", async () => assert.equal((await a.ask("sms", { leadId: mine.id, text: "x".repeat(33000) })).status, 400));
  for (const resource of ["constructor", "__proto__", "toString", "admin", "users", "..", "leads"]) test("the address " + resource + " does not exist", async () => assert.equal((await a.ask(resource)).status, 404));
  test("reading what can only be sent", async () => assert.equal((await a.ask("sync", {}, { method: "GET" })).status, 404));
  test("sending what can only be read", async () => assert.equal((await a.ask("client", { id: mine.id })).status, 404));
  test("a wrong password in the address is not repeated in the answer", async () => assert.doesNotMatch(JSON.stringify(await a.login("yash", "Secret-guess-9")), /Secret-guess/));
});

describe("the owner's control over devices", () => {
  for (const who of ["manager", "backend", "employee", "yash"]) for (const action of ["approve", "unlock"]) test(who + " cannot " + action, async () => assert.equal((await panel(people[who], "staff-phones", "POST", { id: a.id, action })).refused, "ForbiddenError"));
  test("an account manager who is not the owner cannot approve either", async () => { const x = await addPerson("personnel", "manager", { overrides: { "users.manage": "allow" } }); for (const action of ["approve", "unlock", "release"]) assert.equal((await panel(x, "staff-phones", "POST", { id: a.id, action })).refused, "ForbiddenError"); });
  test("an approved device cannot be removed by mistake", async () => assert.equal((await panel(owner, "staff-phones", "POST", { id: a.id, action: "remove" })).refused, "InputError"));
  test("unlock and lock reach the phone", async () => { const p = await phone().ready("ravi"); await p.approve("unlock"); assert.equal((await p.sync()).data.phone.locked, false); await p.approve("lock"); assert.equal((await p.sync()).data.phone.locked, true); });
  test("the list holds no device secret", async () => assert.doesNotMatch(JSON.stringify(await app.staffPhones(owner)), new RegExp(a.secret + "|secretHash")));
  test("an unknown action does nothing", async () => assert.equal((await panel(owner, "staff-phones", "POST", { id: a.id, action: "status = 'x'" })).refused, "InputError"));
});

describe("everyone's own number, WhatsApp and mailbox", () => {
  let mine, yashPhone, smtp, imap;
  const mails = [], logins = [];
  const numbers = { yash: "555000111", ravi: "555000222", backend: "555000333" };
  const update = (who, data) => users.updateUser(owner, { id: people[who].id, ...data });
  const inbound = (from, numberId, body = "Hello") => { const raw = Buffer.from(JSON.stringify({ entry: [{ changes: [{ value: { metadata: { phone_number_id: numberId }, messages: [{ id: randomUUID(), from: "91" + from, type: "text", text: { body }, timestamp: Math.floor(Date.now() / 1000) }] } }] }] })); return telephony.whatsappWebhook(raw, "sha256=" + createHmac("sha256", "app-secret").update(raw).digest("hex")); };
  const listen = server => new Promise(done => server.listen(0, "127.0.0.1", () => done(server.address().port)));
  before(async () => {
    await change("DELETE FROM settings WHERE key LIKE 'mail_state%'");
    // A mail server of our own on this computer: it keeps what it gets and sends nothing on.
    smtp = createServer(socket => {
      const mail = { text: "", login: "" }; let data = false;
      socket.on("error", () => {});
      socket.write("220 test\r\n");
      socket.on("data", chunk => {
        const text = chunk.toString();
        if (data) { mail.text += text; if (/\r\n\.\r\n$/.test(mail.text)) { data = false; mails.push(mail); socket.write("250 ok\r\n"); } return; }
        if (/^EHLO/i.test(text)) socket.write("250-test\r\n250 AUTH PLAIN\r\n");
        else if (/^AUTH PLAIN/i.test(text)) { mail.login = Buffer.from(text.trim().split(" ")[2], "base64").toString().split("\0").slice(1).join(":"); socket.write("235 ok\r\n"); }
        else if (/^DATA/i.test(text)) { data = true; socket.write("354 go\r\n"); }
        else if (/^QUIT/i.test(text)) socket.end("221 bye\r\n");
        else socket.write("250 ok\r\n");
      });
    });
    imap = createServer(socket => {
      socket.on("error", () => {});
      socket.write("* OK [CAPABILITY IMAP4rev1] test\r\n");
      socket.on("data", chunk => { for (const line of chunk.toString().split("\r\n").filter(Boolean)) { const [tag, word, ...rest] = line.split(" "); if (/^LOGIN$/i.test(word)) { logins.push(rest.join(" ").replace(/"/g, "")); socket.end(tag + " NO not today\r\n"); } else socket.write((/^CAPABILITY$/i.test(word) ? "* CAPABILITY IMAP4rev1\r\n" : "") + tag + " OK done\r\n"); } });
    });
    const mail = { address: "office@ovira.test", password: "office-pass", secure: false, smtpHost: "127.0.0.1", smtpPort: await listen(smtp), imapHost: "127.0.0.1", imapPort: await listen(imap) };
    const value = JSON.stringify({ mail, assignment: { whatsappTemplate: "contact_person" } });
    await change("INSERT OR IGNORE INTO settings (key, value) VALUES ('client_messages', ?)", value); await change("UPDATE settings SET value = ? WHERE key = 'client_messages'", value);
    await telephony.saveTelephonySettings(owner, { whatsapp: { phoneNumberId: "900900", accessToken: "token", appSecret: "app-secret", templateName: "hello" } });
  });
  after(() => { smtp.close(); imap.close(); });

  test("the owner gives each person their own", async () => {
    for (const who of ["yash", "ravi", "backend"]) await update(who, { waNumber: "+91 91111 " + numbers[who].slice(-5).padStart(5, "1"), waNumberId: numbers[who], mailAddress: who + "@ovira.test", mailPassword: who + "-pass" });
    const row = (await users.listUsers(owner)).find(x => x.id === people.yash.id);
    assert.equal(row.waNumberId, numbers.yash); assert.equal(row.mailAddress, "yash@ovira.test"); assert.equal(row.hasMailPassword, true);
  });
  test("a mailbox password is never shown or logged", async () => { const shown = JSON.stringify([await users.listUsers(owner), await users.workHistory(owner, { id: people.yash.id }), await all("SELECT * FROM audit_log")]); assert.doesNotMatch(shown, /yash-pass|ravi-pass/); });
  for (const [label, data] of [["mobile number", { workPhone: "9000000001" }], ["WhatsApp phone number ID", { waNumberId: "555000111" }], ["mailbox", { mailAddress: "YASH@ovira.test" }]])
    test("two people cannot have the same " + label, async () => assert.rejects(update("ravi", data), /already belongs to Yash/));
  for (const [label, data] of [["the number instead of the ID", { waNumberId: "+91 98765" }], ["letters as the ID", { waNumberId: "abcdef" }], ["half an address", { mailAddress: "ravi@" }], ["two addresses", { mailAddress: "a@b.test, c@d.test" }], ["a word as WhatsApp number", { waNumber: "none" }]])
    test("refused: " + label, async () => assert.rejects(update("ravi", data)));
  test("an ID needs its number", async () => assert.rejects(users.createUser(owner, { username: "noid", name: "N", role: "backend", password: staffPassword, waNumberId: "123456" }), /WhatsApp number/));
  test("saving something else keeps all of it", async () => { await update("yash", { name: "Yash" }); const row = await query("SELECT * FROM users WHERE id = ?", people.yash.id); assert.equal(row.mailPassword, "yash-pass"); assert.equal(row.waNumberId, numbers.yash); });
  test("an empty password field keeps the saved one", async () => { await update("yash", { mailAddress: "yash@ovira.test", mailPassword: "" }); assert.equal((await query("SELECT mailPassword FROM users WHERE id = ?", people.yash.id)).mailPassword, "yash-pass"); });
  test("a new address drops the old password", async () => { const x = await addPerson("mover", "backend", { mailAddress: "old@ovira.test", mailPassword: "p" }); await users.updateUser(owner, { id: x.id, mailAddress: "new@ovira.test" }); assert.equal((await query("SELECT mailPassword FROM users WHERE id = ?", x.id)).mailPassword, ""); });
  for (const who of ["manager", "backend", "yash"]) test(who + " cannot change anyone's number or mailbox", async () => assert.rejects(users.updateUser(people[who], { id: people.ravi.id, mailAddress: "x@y.test" })));

  test("on assignment the client hears from that executive's WhatsApp and mailbox", async () => {
    mails.length = 0; const n = sentToMeta.length;
    mine = await addClient({ to: people.yash.id }); await messages.announceAssignment(mine.id);
    assert.ok(sentUrls.slice(n).every(url => url.includes("/" + numbers.yash + "/")), sentUrls.slice(n).join());
    const toClient = mails.filter(x => x.text.includes(mine.email)); // The office's own alert is in there too.
    assert.ok(toClient.length); assert.ok(toClient.every(x => x.login === "yash@ovira.test:yash-pass")); assert.match(toClient[0].text, /From: "?Yash from Ovira"? <yash@ovira\.test>/); 
  });
  test("the executive's WhatsApp goes out from their number", async () => { yashPhone = await phone().ready("yash"); await inbound(mine.phone, numbers.yash); assert.equal((await yashPhone.ask("whatsapp", { leadId: mine.id, text: "Hi" })).status, 200); assert.match(sentUrls.at(-1), new RegExp("/" + numbers.yash + "/")); });
  test("the executive's email goes out from their mailbox", async () => { mails.length = 0; assert.equal((await yashPhone.ask("mail", { leadId: mine.id, subject: "Visit", text: "See you" })).status, 200); assert.equal(mails[0].login, "yash@ovira.test:yash-pass"); });
  test("the office writes from its own person's number and mailbox", async () => {
    await panel(people.backend, "whatsapp", "POST", { leadId: mine.id, template: true }); assert.match(sentUrls.at(-1), new RegExp("/" + numbers.backend + "/"));
    mails.length = 0; await panel(people.backend, "mail", "POST", { leadId: mine.id, subject: "Hi", text: "Call me on 98765 43210" }); assert.equal(mails[0].login, "backend@ovira.test:backend-pass");
  });
  test("someone without their own uses the office's", async () => { await panel(people.manager, "whatsapp", "POST", { leadId: mine.id, template: true }); assert.match(sentUrls.at(-1), /\/900900\//); mails.length = 0; await panel(people.manager, "mail", "POST", { leadId: mine.id, subject: "Hi", text: "Hi" }); assert.equal(mails[0].login, "office@ovira.test:office-pass"); });
  test("free typing opens only on the number the client wrote to", async () => { assert.equal((await telephony.contactOptions(await person(people.yash.id), mine.id)).whatsapp.windowOpen, true); assert.equal((await telephony.contactOptions(await person(people.backend.id), mine.id)).whatsapp.windowOpen, false); });
  test("after a handover the new executive sees the chat and writes from their own number", async () => {
    await leads.updateLead(people.owner, { id: mine.id, updatedAt: (await row(mine.id)).updatedAt, assignedTo: people.ravi.id });
    const r = await phone().ready("ravi"), page = (await r.client(mine.id)).data;
    assert.ok(page.history.some(x => x.kind === "whatsapp" && x.text === "Hello")); assert.equal(page.whatsapp.canType, false);
    await r.ask("whatsapp", { leadId: mine.id, template: true }); assert.match(sentUrls.at(-1), new RegExp("/" + numbers.ravi + "/"));
    assert.equal((await yashPhone.client(mine.id)).status, 403);
  });
  test("a client who still writes to the old number reaches the new executive", async () => { await inbound(mine.phone, numbers.yash, "Old number"); assert.ok((await telephony.contactOptions(await person(people.ravi.id), mine.id)).messages.some(x => x.body === "Old number")); });
  test("replies are read from every mailbox, each once in two minutes", async () => {
    await change("DELETE FROM settings WHERE key LIKE 'mail_state%'"); logins.length = 0;
    await Promise.all([messages.fetchMail(), messages.fetchMail(), messages.fetchMail()]);
    assert.deepEqual(logins.map(x => x.split(" ")[0]).sort(), ["backend@ovira.test", "office@ovira.test", "ravi@ovira.test", "yash@ovira.test"]);
    await messages.fetchMail(); assert.equal(logins.length, 4);
  });
  test("a disabled person's mailbox is left alone", async () => { const x = await addPerson("leftmail", "backend", { mailAddress: "leftmail@ovira.test", mailPassword: "p" }); await users.updateUser(owner, { id: x.id, active: false }); await change("DELETE FROM settings WHERE key LIKE 'mail_state%'"); logins.length = 0; await messages.fetchMail(); assert.ok(!logins.join().includes("leftmail")); });
  test("the portals show full numbers in every list", async () => { const c = await addClient({ to: people.employee.id, confirm: false }).catch(() => addClient()); for (const list of [(await leads.listLeads(people.manager, {})).items, (await leads.desk(people.backend, {})).items]) assert.ok(list.every(x => !x.phone.includes("X"))); assert.ok(c.id); });
  test("the Care executive's device still never gets one", async () => { const r = await phone().ready("ravi"); assert.doesNotMatch(JSON.stringify([(await r.client(mine.id)).data, (await r.sync()).data]), /98700|private\.test|987\d{7}/); });
});
