// Tests for the paths a real visitor or staff member depends on: sign-in, request checks and the
// enquiry form. Run with `npm test`. They use a throwaway SQLite file and a generated test login,
// never real data or real credentials.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const folder = mkdtempSync(path.join(tmpdir(), "ovira-test-"));
const password = randomBytes(12).toString("base64url");
const salt = randomBytes(16);
process.env.OVIRA_DB_PATH = path.join(folder, "test.sqlite");
process.env.ADMIN_USERNAME = "test-admin@example.test";
process.env.ADMIN_PASSWORD_HASH = salt.toString("hex") + ":" + scryptSync(password, salt, 64).toString("hex");
process.env.ADMIN_SESSION_SECRET = randomBytes(32).toString("hex");
delete process.env.DATABASE_URL;
delete process.env.POSTGRES_URL;

const auth = await import("../lib/auth.mjs");
const http = await import("../lib/http.mjs");
const store = await import("../lib/store.mjs");
const leads = await import("../lib/leads.mjs");
const users = await import("../lib/users.mjs");
const audit = await import("../lib/audit.mjs");
const totp = await import("../lib/totp.mjs");
const content = await import("../lib/content.mjs");
const roles = await import("../lib/roles.mjs");
const telephony = await import("../lib/telephony.mjs");

// Windows keeps the SQLite file locked until the process exits, so cleanup is best effort.
after(() => { try { rmSync(folder, { recursive: true, force: true }); } catch {} });

describe("staff sign-in", () => {
  test("accepts the owner login from the hosting settings and rejects wrong ones", async () => {
    assert.equal(await auth.credentialsMatch("test-admin@example.test", password), true);
    assert.equal(await auth.credentialsMatch("TEST-ADMIN@example.test ", password), true);
    assert.equal(await auth.credentialsMatch("test-admin@example.test", password + "x"), false);
    assert.equal(await auth.credentialsMatch("someone@example.test", password), false);
    assert.equal(await auth.credentialsMatch("test-admin@example.test", { toString: () => password }), false);
  });

  test("sessions live in the database and end on sign-out", async () => {
    const token = await auth.signIn({ username: "test-admin@example.test", password });
    const user = await auth.currentUser(token);
    assert.equal(user.role, "owner");
    assert.equal(await auth.currentUser(token.slice(0, -1) + (token.endsWith("A") ? "B" : "A")), null);
    assert.equal(await auth.currentUser(""), null);
    assert.equal(await auth.currentUser(undefined), null);
    await auth.signOut(token);
    assert.equal(await auth.currentUser(token), null);
  });

  test("wrong passwords are refused and an account locks after repeated failures", async () => {
    await assert.rejects(auth.signIn({ username: "nobody@example.test", password: "wrong" }), /Incorrect/);
    for (let attempt = 0; attempt < 8; attempt++) {
      await assert.rejects(auth.signIn({ username: "lockme", password: "wrong" }), auth.LoginError);
    }
    await assert.rejects(auth.signIn({ username: "lockme", password: "wrong" }), /locked/);
  });

  test("failures from one address do not lock the account for everyone else", async () => {
    const attacker = { ip: "203.0.113.7" }, owner = { ip: "198.51.100.20" };
    for (let attempt = 0; attempt < 8; attempt++) {
      await assert.rejects(auth.signIn({ username: "test-admin@example.test", password: "wrong" }, attacker), auth.LoginError);
    }
    await assert.rejects(auth.signIn({ username: "test-admin@example.test", password }, attacker), /locked/);
    const token = await auth.signIn({ username: "test-admin@example.test", password }, owner);
    assert.equal((await auth.currentUser(token)).role, "owner");
    await auth.signOut(token);
    // Clear the failures so later tests (which sign in without an address) are not locked out.
    const { database } = await import("../lib/database.mjs");
    await database().prepare("DELETE FROM audit_log WHERE action = 'login.failed' AND target = ?").run("test-admin@example.test");
  });
});

describe("request checks", () => {
  const request = (headers, body = "{}") => new Request("https://www.ovirascience.com/api/appointments", {
    method: "POST", headers: { host: "www.ovirascience.com", "content-type": "application/json", ...headers }, body,
  });

  test("only same-site origins may write", () => {
    assert.equal(http.rejectOrigin(request({ origin: "https://www.ovirascience.com" })), false);
    assert.equal(http.rejectOrigin(request({ origin: "https://evil.example" })), true);
    assert.equal(http.rejectOrigin(request({})), true);
  });

  test("request bodies are size-limited and must be JSON objects", async () => {
    await assert.rejects(http.body(request({}, "x".repeat(100)), 50), /too large/);
    await assert.rejects(http.body(request({}, "[1,2]")), /invalid/);
    await assert.rejects(http.body(request({}, "{oops")), /invalid/);
    await assert.rejects(http.body(request({ "content-type": "text/plain" })), /JSON/);
    assert.deepEqual(await http.body(request({}, '{"a":1}')), { a: 1 });
  });
});

const owner = async () => auth.currentUser(await auth.signIn({ username: "test-admin@example.test", password }));
async function person(role, extra = {}) {
  const me = await owner();
  const username = role + "-" + randomBytes(4).toString("hex");
  const temporary = "Temporary-" + randomBytes(6).toString("hex") + "1";
  await users.createUser(me, { username, name: role + " tester", role, password: temporary, organization: role === "partner" ? "Test Clinic" : "", ...extra });
  return auth.currentUser(await auth.signIn({ username, password: temporary }));
}

describe("enquiry form", () => {
  const valid = () => ({ id: randomUUID(), name: "Test Visitor", phone: "+91 9" + String(Math.random()).slice(2, 11), contact: "Phone", consent: true });
  const find = async (id, user) => (await leads.listLeads(user || await owner(), { q: "" })).items.find(row => row.id === id);

  before(() => assert.equal(store.hasAppointmentStorage(), true));

  test("saves a valid enquiry once, even if sent twice, with a reference and its source page", async () => {
    const lead = { ...valid(), page: "/article/what-is-ivf", utmCampaign: "winter" };
    await store.newLead(lead);
    await store.newLead(lead);
    const all = (await leads.listLeads(await owner(), { q: lead.name.toLowerCase() })).items.filter(row => row.id === lead.id);
    assert.equal(all.length, 1);
    assert.equal(all[0].status, "New");
    assert.equal(all[0].appointmentStatus, "New Request");
    assert.equal(all[0].source, "/article/what-is-ivf");
    assert.equal(all[0].utmCampaign, "winter");
    assert.match(all[0].referralId, /^OV-[A-Z0-9]{6}$/);
  });

  test("rejects bad input with a clear message", async () => {
    await assert.rejects(store.newLead({ ...valid(), phone: "abc" }), /phone/);
    await assert.rejects(store.newLead({ ...valid(), consent: false }), /agree/);
    await assert.rejects(store.newLead({ ...valid(), contact: "Email" }), /email/);
    await assert.rejects(store.newLead({ ...valid(), id: "not-a-uuid" }), /request ID/);
    await assert.rejects(store.newLead({ ...valid(), preferredDate: "2026-02-31" }), /date/);
    await assert.rejects(store.newLead({ ...valid(), preferredDate: "2020-01-01" }), /from today/);
    const nextYear = new Date(Date.now() + 400 * 86400000).toISOString().slice(0, 10);
    await assert.rejects(store.newLead({ ...valid(), preferredDate: nextYear }), /within the next year/);
    await assert.rejects(store.newLead({ ...valid(), contact: undefined }), /how we should contact you/);
    await assert.rejects(store.newLead({ ...valid(), name: "x".repeat(500) }), store.InputError);
  });

  test("silently drops spam-bot submissions (honeypot)", async () => {
    const lead = { ...valid(), hp_nickname: "spam.example" };
    await store.newLead(lead);
    assert.equal(await find(lead.id), undefined);
  });

  test("marks a repeat phone number", async () => {
    const first = valid();
    await store.newLead(first);
    const second = { ...valid(), phone: first.phone };
    await store.newLead(second);
    assert.equal((await find(second.id)).duplicateOf, (await find(first.id)).referralId);
  });

  test("staff updates need the current version, so two people cannot overwrite each other", async () => {
    const lead = valid();
    await store.newLead(lead);
    const me = await owner();
    const saved = await find(lead.id, me);
    await assert.rejects(leads.updateLead(me, { id: lead.id, status: "Contacted" }), store.InputError);
    await assert.rejects(leads.updateLead(me, { id: lead.id, status: "Contacted", updatedAt: "2000-01-01" }), /changed/);
    const updated = await leads.updateLead(me, { id: lead.id, status: "Contacted", updatedAt: saved.updatedAt });
    assert.equal(updated.status, "Contacted");
    assert.ok(updated.firstContactAt);
    assert.match(updated.events[0].text, /Status: New → Contacted/);
    await assert.rejects(leads.updateLead(me, { id: lead.id, status: "Not Interested", updatedAt: updated.updatedAt }), /reason/);
  });
});

describe("roles keep leads from leaking", () => {
  test("an employee sees only enquiries assigned to them and cannot export", async () => {
    const me = await owner();
    const employee = await person("employee");
    // Only the owner sets passwords: new staff can work straight away but cannot change their own.
    assert.equal(employee.mustChangePassword, false);
    await assert.rejects(users.changeOwnPassword(employee, { current: "x", password: "Another-password-123" }), store.ForbiddenError);
    const mine = { id: randomUUID(), name: "Assigned Person", phone: "+91 9811111111", contact: "Phone", consent: true };
    const other = { id: randomUUID(), name: "Other Person", phone: "+91 9822222222", contact: "Phone", consent: true };
    await store.newLead(mine);
    await store.newLead(other);
    const row = (await leads.listLeads(me, { q: "assigned person" })).items[0];
    await leads.updateLead(me, { id: row.id, assignedTo: employee.id, updatedAt: row.updatedAt });
    const visible = (await leads.listLeads(employee, {})).items.map(item => item.id);
    assert.deepEqual(visible, [mine.id]);
    await assert.rejects(leads.leadDetail(employee, other.id), store.ForbiddenError);
    await assert.rejects(leads.exportLeads(employee, {}), store.ForbiddenError);
    await assert.rejects(leads.updateLead(employee, { id: mine.id, assignedTo: "", updatedAt: (await leads.leadDetail(employee, mine.id)).updatedAt }), store.ForbiddenError);
  });

  test("data entry can add enquiries but not list them, and cannot publish", async () => {
    const clerk = await person("data_entry");
    const result = await leads.addLead(clerk, { name: "Walk In", phone: "+91 9833333333", source: "Walk-in", consent: true });
    assert.match(result.referralId, /^OV-/);
    await assert.rejects(leads.listLeads(clerk, {}), store.ForbiddenError);
    await assert.rejects(leads.addLead(clerk, { name: "Walk In Again", phone: "9833333333", source: "Walk-in", consent: true }), /already has an enquiry/);
    await assert.rejects(store.saveMyth(clerk, { myth: "M", fact: "F", status: "Published" }), /Draft or Needs Review/);
    const draft = await store.saveMyth(clerk, { myth: "M", fact: "F", status: "Needs Review" });
    assert.equal(draft.status, "Needs Review");
    await assert.rejects(store.deleteMyth(clerk, draft.id), store.ForbiddenError);
  });

  test("only the owner exports, and only after re-entering the password can contact details change", async () => {
    const me = await owner();
    const manager = await person("manager");
    await assert.rejects(leads.exportLeads(manager, {}), store.ForbiddenError);
    await assert.rejects(store.saveContact(manager, {}), store.ForbiddenError);
    const csv = await leads.exportLeads(me, {});
    assert.match(csv, /Reference/);
    const contact = await store.adminContact(me);
    const change = { ...contact, phone: "+91 90000 11111" };
    await assert.rejects(store.saveContact(me, { ...change, password: "wrong" }), /password/);
    const saved = await store.saveContact(me, { ...change, password });
    assert.equal(saved.phone, "+91 90000 11111");
    const log = await audit.auditEntries({ action: "contact" });
    assert.equal(log.items[0].username, "test-admin@example.test");
    assert.ok((await audit.auditEntries({ action: "leads.export" })).total >= 1);
  });

  test("a partner sees only their referrals, and the phone only after accepting", async () => {
    const me = await owner();
    const partner = await person("partner");
    const lead = { id: randomUUID(), name: "Referred Person", phone: "+91 9844444444", contact: "Phone", consent: true, message: "Call after 6" };
    await store.newLead(lead);
    const row = (await leads.listLeads(me, { q: "referred person" })).items[0];
    await leads.updateLead(me, { id: row.id, partnerId: partner.id, updatedAt: row.updatedAt });
    const [sent] = await leads.partnerLeads(partner);
    assert.equal(sent.name, "Referred");
    assert.equal(sent.phone, "");
    assert.equal(sent.message, "");
    await leads.partnerUpdate(partner, { id: lead.id, partnerStatus: "Accepted" });
    const [accepted] = await leads.partnerLeads(partner);
    // After accepting they can contact the person, but only through the masked number.
    assert.equal(accepted.phone, "+91 98XXX XX444");
    assert.equal(accepted.canCall, true);
    await assert.rejects(leads.listLeads(partner, {}), store.ForbiddenError);
  });

  test("disabling an account ends its sessions at once", async () => {
    const me = await owner();
    const employee = await person("employee");
    await users.updateUser(me, { id: employee.id, active: false });
    assert.equal(await auth.currentUser("x".repeat(43)), null);
    const sessions = await auth.activeSessions(employee.id);
    assert.equal(sessions.length, 0);
  });

  test("privacy deletion removes personal details", async () => {
    const me = await owner();
    const lead = { id: randomUUID(), name: "Forget Me", phone: "+91 9855555555", contact: "Phone", consent: true };
    await store.newLead(lead);
    await leads.anonymizeLead(me, { id: lead.id });
    assert.equal((await leads.listLeads(me, { q: "forget me" })).total, 0);
  });
});

describe("Today screen per profile", () => {
  test("an employee's to-do list holds only their own leads, and quick actions log the contact", async () => {
    const me = await owner();
    const employee = await person("employee");
    const mine = { id: randomUUID(), name: "Today Mine", phone: "+91 9833333333", contact: "Phone", consent: true };
    const other = { id: randomUUID(), name: "Today Other", phone: "+91 9844444444", contact: "Phone", consent: true };
    await store.newLead(mine);
    await store.newLead(other);
    const row = (await leads.listLeads(me, { q: "today mine" })).items[0];
    await leads.updateLead(me, { id: row.id, assignedTo: employee.id, updatedAt: row.updatedAt });
    const day = await leads.today(employee);
    assert.deepEqual(day.tasks.map(task => task.id), [mine.id]);
    assert.equal(day.team, undefined);
    assert.equal(day.content, undefined);
    await assert.rejects(leads.quickAction(employee, { id: other.id, action: "called" }), store.ForbiddenError);
    const called = await leads.quickAction(employee, { id: mine.id, action: "called" });
    assert.equal(called.status, "Contacted");
    const later = await leads.quickAction(employee, { id: mine.id, action: "tomorrow" });
    assert.ok(later.followUpAt > new Date().toISOString());
    assert.equal((await leads.today(employee)).tasks.length, 0);
    assert.equal((await leads.today(employee)).doneToday, 1);
  });

  test("owners see team workload; data entry and partners get counts only, never lead details", async () => {
    const me = await owner();
    const ownerDay = await leads.today(me);
    assert.ok(Array.isArray(ownerDay.team));
    assert.ok(ownerDay.unassigned.open >= 0);
    const typist = await person("data_entry");
    await leads.addLead(typist, { name: "Walk In", phone: "+91 9855555555", contact: "Phone", source: manualSourceForTest(), consent: true, allowDuplicate: true });
    const typistDay = await leads.today(typist);
    assert.equal(typistDay.tasks, undefined);
    assert.equal(typistDay.team, undefined);
    assert.equal(typistDay.addedToday, 1);
    assert.ok(Array.isArray(typistDay.content));
    const partner = await person("partner");
    const partnerDay = await leads.today(partner);
    assert.deepEqual(Object.keys(partnerDay).filter(key => ["tasks", "team", "content"].includes(key)), []);
    assert.deepEqual(partnerDay.referrals, {});
  });
});

const manualSourceForTest = () => content.manualSources[0];

describe("work history", () => {
  test("only the owner can open a person's work history, which lists their actions", async () => {
    const me = await owner();
    const employee = await person("employee");
    const lead = { id: randomUUID(), name: "History Lead", phone: "+91 9866666666", contact: "Phone", consent: true };
    await store.newLead(lead);
    const row = (await leads.listLeads(me, { q: "history lead" })).items[0];
    await leads.updateLead(me, { id: row.id, assignedTo: employee.id, updatedAt: row.updatedAt });
    await leads.quickAction(employee, { id: lead.id, action: "called" });
    const history = await users.workHistory(me, { id: employee.id });
    assert.equal(history.person.id, employee.id);
    assert.equal(history.last30.calls, 1);
    assert.ok(history.items.some(item => item.action === "login"));
    await assert.rejects(users.workHistory(employee, { id: employee.id }), store.ForbiddenError);
  });
});

describe("two-step login", () => {
  test("codes from the authenticator app are checked", async () => {
    const secret = totp.newTotpSecret();
    const now = Date.now();
    assert.equal(totp.verifyTotp(secret, totp.totpCode(secret, now), now), true);
    assert.equal(totp.verifyTotp(secret, totp.totpCode(secret, now - 30000), now), true);
    assert.equal(totp.verifyTotp(secret, totp.totpCode(secret, now - 120000), now), false);
    assert.equal(totp.verifyTotp(secret, "12345", now), false);
    // RFC 6238 test vector (SHA-1, 30 s): 59 s -> 94287082, last six digits.
    assert.equal(totp.totpCode(totp.base32Encode(Buffer.from("12345678901234567890")), 59000), "287082");
  });
});

describe("roles, permissions and hidden numbers", () => {

  test("phone numbers are masked", () => {
    assert.equal(roles.maskPhone("+91 98123 45321"), "+91 98XXX XX321");
    assert.equal(roles.maskPhone("9812345321"), "+91 98XXX XX321");
    assert.equal(telephony.toE164("098123 45321"), "+919812345321");
  });

  test("an employee never receives a real number unless allowed, and every reveal is logged", async () => {
    const me = await owner();
    const employee = await person("employee");
    const lead = { id: randomUUID(), name: "Masked Person", phone: "+91 9877766543", contact: "Phone", consent: true };
    await store.newLead(lead);
    const row = (await leads.listLeads(me, { q: "masked person" })).items[0];
    assert.equal(row.phone, "+91 98XXX XX543");
    await leads.updateLead(me, { id: row.id, assignedTo: employee.id, updatedAt: row.updatedAt });
    const detail = await leads.leadDetail(employee, lead.id);
    assert.equal(detail.phone, "+91 98XXX XX543");
    assert.equal(JSON.stringify(detail).includes("9877766543"), false);
    await assert.rejects(leads.revealPhone(employee, { id: lead.id }), store.ForbiddenError);
    assert.equal((await leads.revealPhone(me, { id: lead.id })).phone, "+91 9877766543");
    assert.ok((await audit.auditEntries({ action: "lead.reveal_phone" })).total >= 1);
  });

  test("the owner's switches and per-person overrides decide access", async () => {
    const me = await owner();
    const employee = await person("employee");
    assert.equal(employee.permissions.includes("leads.seePhone"), false);
    const { matrix } = await users.rolePermissions(me);
    await users.saveRolePermissions(me, { matrix: { ...matrix, employee: [...matrix.employee, "leads.seePhone"] } });
    const again = await person("employee");
    assert.equal(again.permissions.includes("leads.seePhone"), true);
    await users.saveUserOverrides(me, { id: again.id, overrides: { "leads.seePhone": "deny", "reports.view": "allow" } });
    const listed = (await users.listUsers(me)).find(item => item.id === again.id);
    assert.equal(listed.permissions.includes("leads.seePhone"), false);
    assert.equal(listed.permissions.includes("reports.view"), true);
    await assert.rejects(users.saveRolePermissions(again, { matrix }), store.ForbiddenError);
    await assert.rejects(users.rolePermissions(await person("manager")), store.ForbiddenError);
    await users.saveRolePermissions(me, { matrix });
    assert.ok((await audit.auditEntries({ action: "permissions" })).total >= 2);
  });

  test("access is set per named person, and a personal deny also turns off website analytics", async () => {
    const me = await owner();
    const yash = await person("employee", { name: "Yash", analyticsAccess: "on" });
    const deepak = await person("employee", { name: "Deepak" });
    assert.equal(roles.can(yash, "webanalytics.view"), true);
    await users.saveUserOverrides(me, { id: yash.id, overrides: { "webanalytics.view": "deny", "leads.export": "allow" } });
    await users.saveUserOverrides(me, { id: deepak.id, overrides: { "calls.make": "deny" } });
    const listed = await users.listUsers(me);
    const yashNow = listed.find(item => item.id === yash.id), deepakNow = listed.find(item => item.id === deepak.id);
    assert.equal(yashNow.analyticsAccess, false);
    assert.equal(roles.can(yashNow, "webanalytics.view"), false);
    assert.equal(roles.can(yashNow, "leads.export"), true);
    assert.equal(roles.can(yashNow, "calls.make"), true);
    assert.equal(roles.can(deepakNow, "calls.make"), false);
    assert.equal(roles.can(deepakNow, "leads.export"), false);
    await users.saveUserOverrides(me, { id: deepak.id, overrides: { "webanalytics.view": "allow" } });
    assert.equal(roles.can((await users.listUsers(me)).find(item => item.id === deepak.id), "webanalytics.view"), true);
  });

  test("the owner types in virtual numbers; calling stays off until a provider is saved", async () => {
    const me = await owner();
    const employee = await person("employee", { workPhone: "+91 9000000001" });
    const saved = await telephony.saveVirtualNumber(me, { number: "+91 80 4567 8900", label: "Main" });
    assert.equal(saved.numbers.at(-1).number, "+918045678900");
    await assert.rejects(telephony.saveVirtualNumber(me, { number: "08045678900" }), /already/);
    await assert.rejects(telephony.saveVirtualNumber(employee, { number: "+91 80 1111 2222" }), store.ForbiddenError);
    const lead = { id: randomUUID(), name: "Call Person", phone: "+91 9811122233", contact: "Phone", consent: true };
    await store.newLead(lead);
    const row = (await leads.listLeads(me, { q: "call person" })).items[0];
    await leads.updateLead(me, { id: row.id, assignedTo: employee.id, updatedAt: row.updatedAt });
    const options = await telephony.contactOptions(employee, lead.id);
    assert.equal(options.call.allowed, true);
    assert.equal(options.call.ready, false);
    assert.equal(options.call.virtualNumber, "+918045678900");
    await assert.rejects(telephony.startCall(employee, { leadId: lead.id }), /not set up/);
    const settings = await telephony.telephonySettings(me);
    assert.equal(JSON.stringify(settings).includes("apiToken\":\"secret"), false);
    // A patient calling back is routed to the employee assigned to their enquiry.
    const secret = new URL(settings.webhooks.incoming).searchParams.get("token");
    assert.equal(await telephony.incomingCallRoute("wrong", { CallFrom: "09811122233" }), null);
    assert.equal(await telephony.incomingCallRoute(secret, { CallFrom: "09811122233" }), "+919000000001");
  });
});

describe("content", () => {
  test("changing a published article's address keeps the old one redirecting", async () => {
    const me = await owner();
    const post = await store.savePost(me, { title: "Redirect test", category: "Test", status: "Published", intro: "Text", sections: [] });
    const moved = await store.savePost(me, { ...post, slug: "redirect-test-new", sections: [] });
    assert.equal(await store.articleRedirect("redirect-test"), "redirect-test-new");
    assert.equal(moved.previousSlug, "redirect-test");
  });

  test("a testimonial needs a recorded permission before it is published", async () => {
    const me = await owner();
    await assert.rejects(store.saveTestimonial(me, { name: "A", content: "B", status: "Published" }), /permission/);
    const saved = await store.saveTestimonial(me, { name: "A", content: "B", status: "Published", consentBy: "A", consentDate: "2026-12-01" });
    assert.equal(saved.status, "Published");
  });

  test("a future publish time schedules an article", async () => {
    const me = await owner();
    await store.savePost(me, { title: "Future article", category: "Test", status: "Published", intro: "Text", sections: [], publishAt: new Date(Date.now() + 86400000).toISOString() });
    assert.equal((await store.publicArticles()).some(article => article.slug === "future-article"), false);
  });
});

describe("India time", () => {
  test("dates near midnight fall on the India calendar day", () => {
    assert.equal(content.istDay("2026-12-13T19:00:00.000Z"), "2026-12-14");
    assert.equal(content.istDayStart("2026-12-14"), "2026-12-13T18:30:00.000Z");
    assert.equal(content.istInputToIso("2026-12-14T09:30"), "2026-12-14T04:00:00.000Z");
  });
});

describe("Google Ads click IDs", () => {
  test("only well-formed click IDs are kept with an enquiry", () => {
    assert.deepEqual(leads.cleanAdClick({ adClickType: "gclid", adClickId: "Cj0KCQiA_abc-123XYZ" }), { adClickType: "gclid", adClickId: "Cj0KCQiA_abc-123XYZ" });
    assert.deepEqual(leads.cleanAdClick({ adClickType: "gclid", adClickId: "<script>alert(1)</script>" }), { adClickType: "", adClickId: "" });
    assert.deepEqual(leads.cleanAdClick({ adClickType: "fbclid", adClickId: "Cj0KCQiA_abc-123XYZ" }), { adClickType: "", adClickId: "" });
    assert.deepEqual(leads.cleanAdClick({}), { adClickType: "", adClickId: "" });
  });

  test("the conversion file holds only click IDs and times", async () => {
    await leads.newLead({ id: randomUUID(), name: "Ads Test", phone: "9876501234", contact: "Phone", consent: true,
      page: "/contact", adClickType: "gclid", adClickId: "TeSt_gclid-0123456789" });
    const owner = await auth.currentUser(await auth.signIn({ username: "test-admin@example.test", password }));
    const csv = await leads.exportAdConversions(owner, {});
    const lines = csv.split("\r\n");
    assert.equal(lines[0], '"Parameters:TimeZone=+0530"');
    assert.match(lines[1], /Google Click ID/);
    assert.ok(lines.some(line => line.startsWith('"TeSt_gclid-0123456789","Enquiry","')));
    assert.ok(!csv.includes("9876501234") && !csv.includes("Ads Test"));
  });
});
