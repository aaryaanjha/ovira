// Black box cases: the finished site is started with test data and used only from outside, like a
// visitor, a member of staff, a phone or an attacker would. Needs npm run build first.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { staffPassword, startSite } from "../support/server.mjs";

let site, phoneToken, lead;
const everyone = ["manager", "backend", "employee", "typist"];
const leak = /9870000\d{3}|@private\.test/;
before(async () => {
  site = await startSite(3301);
  await site.form();
  lead = (await site.admin("GET", "leads")).items[0];
  const device = randomBytes(32).toString("base64url"), about = { device, model: "Test", appVersion: "1.4", lock: "full" };
  await site.ask("/api/staff/device", { method: "POST", body: about });
  await site.admin("POST", "staff-phones", { id: (await site.admin("GET", "staff-phones")).devices[0].id, action: "approve" });
  phoneToken = (await site.ask("/api/staff/login", { method: "POST", body: { ...about, username: "yash", password: staffPassword } })).data.token;
});
after(() => site?.stop());

// Which roles may use each address, written out by hand. The owner may use all of them.
const reading = {
  today: everyone, alerts: everyone, me: everyone, account: everyone, analytics: ["manager", "backend", "employee"], reports: ["manager"], leads: ["manager", "backend", "employee"],
  desk: ["manager", "backend"], push: ["manager", "backend"], staff: ["manager", "backend"], users: [], roles: [], telephony: [], "staff-phones": [], "client-messages": [], recordings: [], audit: [], settings: [],
  "web-analytics": [], "web-analytics-export": [], "leads-export": [], "leads-ads-export": [], "work-history": [],
};
const writing = [
  ["POST", "users", { username: "intruder", name: "X", role: "manager", password: "Intruder-pass-1" }, []], ["PATCH", "users", { id: "owner", workPhone: "9999999999" }, []], ["PUT", "roles", { matrix: { typist: ["leads.viewAll"] } }, []],
  ["PATCH", "settings", { autoAssign: true }, []], ["PATCH", "telephony", { whatsapp: { accessToken: "x" } }, []], ["PATCH", "client-messages", { mail: { address: "a@b.test", password: "x" } }, []], ["PATCH", "recordings", { shift: true, confirmed: true }, []],
  ["POST", "staff-phones", { id: "x", action: "approve" }, []], ["DELETE", "leads", { id: "LEAD" }, []], ["POST", "leads-retention", { months: 6 }, []], ["DELETE", "recordings", { id: "x" }, []], ["PATCH", "contact", { phone: "+91 90000 00000" }, []],
  ["POST", "desk", { id: "LEAD", result: "maybe" }, ["manager", "backend"]], ["POST", "leads-import", { csv: "x" }, ["manager"]], ["POST", "leads-reassign", { from: "" }, ["manager", "backend"]], ["POST", "mail", { leadId: "LEAD", subject: "Hi", text: "Hi" }, ["manager", "backend"]], ["POST", "leads", { name: "" }, everyone],
];
describe("who may read what", () => {
  for (const [resource, allowed] of Object.entries(reading)) {
    for (const who of everyone) test(who + (allowed.includes(who) ? " may read " : " may not read ") + resource, async () => {
      const answer = await site.ask("/api/admin/" + resource, { cookie: site.cookies[who] });
      if (allowed.includes(who)) assert.equal(answer.status, 200, answer.text.slice(0, 200)); else { assert.equal(answer.status, 403); assert.doesNotMatch(answer.text, leak); }
    });
    test("a stranger may not read " + resource, async () => { const answer = await site.ask("/api/admin/" + resource); assert.equal(answer.status, 401); assert.equal(answer.data, undefined); });
  }
});
describe("who may change what", () => {
  for (const [method, resource, body, allowed] of writing) {
    const data = () => JSON.parse(JSON.stringify(body).replace("LEAD", lead.id));
    for (const who of everyone) test(who + (allowed.includes(who) ? " reaches " : " is refused at ") + method + " " + resource, async () => { const { status, text } = await site.ask("/api/admin/" + resource, { method, body: data(), cookie: site.cookies[who] }); if (allowed.includes(who)) assert.ok([200, 400].includes(status), status + text); else assert.equal(status, 403, text); });
    test("a stranger is refused at " + method + " " + resource, async () => assert.equal((await site.ask("/api/admin/" + resource, { method, body: data() })).status, 401));
    test("another website is refused at " + method + " " + resource, async () => assert.equal((await site.ask("/api/admin/" + resource, { method, body: data(), cookie: site.cookies.owner, origin: "https://evil.test" })).status, 403));
  }
  test("and nothing was changed by all that", async () => { assert.ok(!(await site.admin("GET", "users")).some(u => u.username === "intruder")); assert.equal((await site.admin("GET", "settings")).autoAssign, false); assert.deepEqual(await site.admin("GET", "recordings"), { calls: false, shift: false, screen: false }); assert.ok((await site.admin("GET", "leads", undefined)).items.some(x => x.id === lead.id)); });
});

describe("a care executive signed in on their own page", () => {
  let cookie;
  before(async () => { const answer = await site.ask("/api/admin/session", { method: "POST", body: { username: "yash", password: staffPassword, space: true } }); assert.equal(answer.status, 200, answer.text); cookie = answer.headers.get("set-cookie").split(";")[0]; });
  test("reads their own page", async () => assert.equal((await site.ask("/api/admin/my-space", { cookie })).status, 200));
  test("reaches no other part of the system", async () => {
    for (const resource of [...Object.keys(reading), "me", "account", "session", "my-space/x", "media", "leads", "users", "staff-files", "screen", "recording?id=x", "blog-import"]) {
      const { status, text } = await site.ask("/api/admin/" + resource, { cookie });
      assert.ok([401, 404, 405].includes(status), resource + " " + status); assert.doesNotMatch(text, leak);
    }
    for (const [method, resource, body] of writing) assert.equal((await site.ask("/api/admin/" + resource, { method, body, cookie })).status, 401, method + " " + resource);
  });
  test("not another person's page", async () => assert.equal((await site.ask("/api/admin/my-space?person=manager", { cookie })).status, 403));
  test("is sent away from the admin portal, and from /staff to their own page", async () => {
    const admin = await site.ask("/admin", { cookie }); assert.equal(admin.status, 200); assert.doesNotMatch(admin.text, /All enquiries|Sign out/);
    const staff = await site.ask("/staff", { cookie }); assert.equal(staff.status, 307); assert.equal(staff.headers.get("location"), "/staff/yash");
  });
  test("another website cannot write with it", async () => assert.equal((await site.ask("/api/admin/my-space", { method: "POST", body: { action: "add", title: "x" }, cookie, origin: "https://evil.test" })).status, 403));
});

describe("signing in to the portals", () => {
  const login = (body, more) => site.ask("/api/admin/session", { method: "POST", body, ...more });
  test("the cookie cannot be read by scripts or sent from other sites", async () => { const cookie = (await login({ username: "backend", password: staffPassword })).headers.get("set-cookie"); assert.match(cookie, /HttpOnly/i); assert.match(cookie, /SameSite=strict/i); });
  test("a care executive is sent to their app", async () => { const answer = await login({ username: "yash", password: staffPassword }); assert.equal(answer.status, 401); assert.match(answer.error, /Ovira Work app/); assert.equal(answer.headers.get("set-cookie"), null); });
  for (const [label, body] of [["a wrong password", { username: "backend", password: "Wrong-pass-1" }], ["an unknown name", { username: "nobody", password: "Wrong-pass-1" }], ["SQL", { username: "' OR 1=1 --", password: "x" }], ["an object", { username: { a: 1 }, password: { a: 1 } }], ["nothing", {}]]) test("refused with " + label, async () => { const answer = await login(body); assert.equal(answer.status, 401); assert.equal(answer.headers.get("set-cookie"), null); });
  test("a wrong name and a wrong password look the same", async () => assert.equal((await login({ username: "nobody", password: "Wrong-pass-1" })).error, (await login({ username: "manager", password: "Wrong-pass-1" })).error));
  test("not from another website", async () => assert.equal((await login({ username: "backend", password: staffPassword }, { origin: "https://evil.test" })).status, 403));
  test("not without saying where from", async () => assert.equal((await login({ username: "backend", password: staffPassword }, { origin: "" })).status, 403));
  test("signing out ends it at once", async () => { const cookie = await site.signIn("backend"); await site.ask("/api/admin/session", { method: "DELETE", cookie }); assert.equal((await site.ask("/api/admin/me", { cookie })).status, 401); });
  test("a made-up cookie", async () => assert.equal((await site.ask("/api/admin/me", { cookie: "ovira_admin=" + "a".repeat(43) })).status, 401));
  test("the phone's token as cookie", async () => assert.equal((await site.ask("/api/admin/me", { cookie: "ovira_admin=" + phoneToken })).status, 401));
  test("a portal cookie at the phone's address", async () => assert.equal((await site.ask("/api/staff/sync", { method: "POST", body: {}, cookie: site.cookies.owner })).status, 401));
  test("guessing from one address is slowed down", async () => { const ip = randomUUID(); let last; for (let i = 0; i < 25; i++) last = await login({ username: "x" + i, password: "Wrong-pass-1" }, { ip }); assert.equal(last.status, 429); });
  test("answers about people carry no password hash", async () => assert.doesNotMatch(JSON.stringify(await site.admin("GET", "users")), /[0-9a-f]{32}:[0-9a-f]{128}|totpSecret|passwordHash/));
});

describe("the website form from outside", () => {
  test("a good enquiry is saved and reaches the office's desk", async () => { const id = randomUUID(); assert.equal((await site.form({ id, name: "Outside Test" })).status, 201); assert.ok((await site.admin("GET", "desk", undefined, "backend")).items.some(x => x.id === id)); });
  test("the answer repeats nothing personal", async () => assert.doesNotMatch((await site.form()).text, /Priya|private/));
  test("the alert for the office counts it", async () => { const before = (await site.admin("GET", "alerts", undefined, "backend")).waiting; await site.form(); assert.equal((await site.admin("GET", "alerts", undefined, "backend")).waiting, before + 1); });
  test("pressed five times at once, it is saved once", async () => { const id = randomUUID(); const answers = await Promise.all(Array.from({ length: 5 }, () => site.form({ id, name: "Pressed Often" }))); assert.ok(answers.every(x => x.status === 201)); assert.equal((await site.admin("GET", "leads?q=Pressed%20Often")).total, 1); });
  test("forty visitors at once all get through", async () => { const answers = await Promise.all(Array.from({ length: 40 }, (_, i) => site.form({ name: "Crowd", phone: "98700005" + String(10 + i) }))); assert.ok(answers.every(x => x.status === 201)); assert.equal((await site.admin("GET", "leads?q=Crowd")).total, 40); });
  test("one visitor cannot flood it", async () => { const ip = randomUUID(); const answers = []; for (let i = 0; i < 10; i++) answers.push((await site.form({ name: "Flood" }, { ip })).status); assert.equal(answers.filter(x => x === 201).length, 8); assert.equal(answers.at(-1), 429); });
  test("not from another website", async () => assert.equal((await site.form({}, { origin: "https://evil.test" })).status, 403));
  for (const [label, options, expected] of [["not JSON", { body: "{oops" }, 400], ["a list", { body: "[]" }, 400], ["9 KB", { body: { message: "x".repeat(9000) } }, 400], ["form data", { body: "a=b", headers: { "Content-Type": "application/x-www-form-urlencoded" } }, 400], ["nothing", {}, 400]]) test("refused as " + label, async () => assert.equal((await site.ask("/api/appointments", { method: "POST", ...options })).status, expected));
  for (const method of ["GET", "PUT", "DELETE", "PATCH"]) test(method + " gives nobody's enquiry", async () => { const answer = await site.ask("/api/appointments", { method }); assert.equal(answer.status, 405); assert.doesNotMatch(answer.text, leak); });
  test("code in a name comes back as plain data", async () => { const name = "<img src=x onerror=alert(1)>"; const id = randomUUID(); await site.form({ id, name }); const answer = await site.ask("/api/admin/leads?id=" + id, { cookie: site.cookies.owner }); assert.equal(answer.data.name, name); assert.match(answer.headers.get("content-type"), /application\/json/); });
});

describe("addresses that must give nothing away", () => {
  for (const address of ["/.env", "/.env.local", "/.git/config", "/.data/ovira.sqlite", "/lib/auth.mjs", "/package.json", "/supabase/setup.sql", "/api/admin/session/../users", "/_next/../.env", "/android/ovira-work/README.md", "/tests/support/server.mjs", "/%2e%2e/%2e%2e/etc/passwd", "/ovira-work.jks", "/PASSWORD.txt"])
    test(address, async () => { const answer = await site.ask(address); assert.ok([400, 401, 404, 308].includes(answer.status), String(answer.status)); assert.doesNotMatch(answer.text, /ADMIN_|root:|CREATE TABLE|import /); });
  for (const address of ["/api/calls/webhook", "/api/calls/incoming", "/api/sms/webhook"]) test("the removed calling provider's " + address, async () => assert.equal((await site.ask(address, { method: "POST", body: {} })).status, 404));
  for (const address of ["/admin", "/staff", "/work"]) {
    test(address + " shows a sign-in and no client", async () => { const answer = await site.ask(address); assert.equal(answer.status, 200); assert.doesNotMatch(answer.text, leak); assert.doesNotMatch(answer.text, /Priya/); });
    test(address + " stays out of search engines", async () => { const answer = await site.ask(address); assert.match(answer.text + (answer.headers.get("x-robots-tag") || ""), /noindex/); });
    test(address + " cannot be put into another website", async () => { const { headers } = await site.ask(address); assert.match((headers.get("x-frame-options") || "") + (headers.get("content-security-policy") || ""), /DENY|SAMEORIGIN|frame-ancestors/i); });
  }
  for (const address of ["/api/admin/leads", "/api/admin/me", "/api/staff/sync"]) test(address + " is never kept in a cache", async () => { const answer = await site.ask(address, address.includes("staff") ? { method: "POST", body: {}, token: phoneToken } : { cookie: site.cookies.owner }); assert.match(answer.headers.get("cache-control"), /no-store/); });
  test("an unknown admin address", async () => assert.equal((await site.ask("/api/admin/constructor", { cookie: site.cookies.owner })).status, 404));
  test("a wrong method", async () => assert.equal((await site.ask("/api/admin/audit", { method: "DELETE", body: {}, cookie: site.cookies.owner })).status, 405));
  test("a recording without signing in", async () => assert.equal((await site.ask("/api/admin/recording?id=" + randomUUID())).status, 401));
  test("a shift recording as manager", async () => assert.equal((await site.ask("/api/admin/recording?shift=" + randomUUID(), { cookie: site.cookies.manager })).status, 403));
  test("a WhatsApp delivery without a signature", async () => assert.equal((await site.ask("/api/whatsapp/webhook", { method: "POST", body: { entry: [] } })).status, 403));
  test("WhatsApp's address check with a guessed word", async () => assert.equal((await site.ask("/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=guess&hub.challenge=1")).status, 403));
});

describe("the whole way of one enquiry, from outside", () => {
  const app = (resource, body = {}, method = "POST", search = "") => site.ask("/api/staff/" + resource + search, { method, token: phoneToken, ...(method === "POST" ? { body } : {}) });
  let id, call;
  test("1. the client sends the form", async () => { id = randomUUID(); assert.equal((await site.form({ id, name: "Neha Gupta", phone: "9870000777", email: "neha@private.test", message: "My husband: 98700 00778" })).status, 201); });
  test("2. the office sees the number", async () => assert.equal((await site.admin("GET", "desk?id=" + id, undefined, "backend")).number, "9870000777"));
  test("3. the executive does not have the client yet", async () => { await app("policy"); await app("shift", { on: true }); assert.equal((await app("client", {}, "GET", "?id=" + id)).status, 403); });
  test("4. the office confirms and assigns", async () => { const { updatedAt } = await site.admin("GET", "desk?id=" + id, undefined, "backend"); assert.equal((await site.admin("POST", "desk", { id, updatedAt, result: "confirmed", assignedTo: site.people.yash.id }, "backend")).assigned, true); });
  test("5. the executive is told, by name only", async () => { const answer = await app("sync"); assert.equal(answer.data.newClients[0].name, "Neha Gupta"); assert.doesNotMatch(answer.text, leak); });
  test("6. the client is told by SMS from the executive's SIM", async () => { const [sms] = (await app("sms-take")).data; assert.equal(sms.number, "+919870000777"); assert.match(sms.text, /Yash from Ovira/); });
  test("7. the page of the client hides both numbers", async () => { const answer = await app("client", {}, "GET", "?id=" + id); assert.equal(answer.status, 200); assert.doesNotMatch(answer.text, /98700|neha@/); });
  test("8. a call can be made", async () => { call = (await app("call", { leadId: id })).data.id; assert.equal((await app("dial", { id: call })).data.number, "+919870000777"); });
  test("9. its result is saved", async () => { await app("call-ended", { id: call, status: "completed", seconds: 61 }); assert.equal((await app("result", { id: call, outcome: "Booked", note: "Visit agreed", followUpAt: "2027-01-05T11:00" })).status, 200); });
  test("10. the client calls back and shows by name", async () => assert.equal((await app("caller", { number: "+919870000777" })).data.name, "Neha Gupta"));
  test("11. the owner sees every step", async () => { const { events, status } = await site.admin("GET", "leads?id=" + id); assert.equal(status, "Appointment Booked"); assert.ok(["Office called", "Assigned to Yash", "Call result: Booked"].every(text => events.some(e => e.text.includes(text)))); });
  test("12. an employee who has nothing to do with it cannot open it", async () => assert.equal((await site.ask("/api/admin/leads?id=" + id, { cookie: site.cookies.employee })).status, 403));
  test("13. blocking the phone ends everything at once", async () => { const [device] = (await site.admin("GET", "staff-phones")).devices; await site.admin("POST", "staff-phones", { id: device.id, action: "block" }); assert.equal((await app("sync")).status, 401); });
});
