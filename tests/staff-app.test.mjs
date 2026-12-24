// The way of an enquiry: the office confirms and assigns it, and the care executive works on it in the
// app. Approved phones only, and clients' numbers and addresses never in an answer to a screen.
// Providers are replaced by stand-ins; nothing here reaches the internet.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { createPublicKey, randomBytes, randomUUID, scryptSync, verify } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const password = "Owner-" + randomBytes(9).toString("base64url") + "1", salt = randomBytes(16);
process.env.OVIRA_DB_PATH = path.join(mkdtempSync(path.join(tmpdir(), "ovira-staff-")), "test.sqlite");
process.env.ADMIN_USERNAME = "owner@example.test";
process.env.ADMIN_PASSWORD_HASH = salt.toString("hex") + ":" + scryptSync(password, salt, 64).toString("hex");
process.env.ADMIN_SESSION_SECRET = randomBytes(32).toString("hex");
for (const name of ["DATABASE_URL", "POSTGRES_URL", "VERCEL", "SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL"]) delete process.env[name];

const { database } = await import("../lib/database.mjs");
const auth = await import("../lib/auth.mjs");
const leads = await import("../lib/leads.mjs");
const users = await import("../lib/users.mjs");
const roles = await import("../lib/roles.mjs");
const telephony = await import("../lib/telephony.mjs");
const messages = await import("../lib/client-messages.mjs");
const recordings = await import("../lib/recordings.mjs");
const push = await import("../lib/push.mjs");
const app = await import("../lib/staff-app.mjs");
const { hideContacts } = await import("../lib/privacy.mjs");
const route = await import("../app/api/staff/[resource]/route.js");

const clientPhone = "+91 98765 43210", clientEmail = "priya.client@example.test", staffPassword = "Staff-password-1";
const leaks = /98765|43210|priya\.client/i;
const realFetch = globalThis.fetch;
const requests = [];
let owner, yash, lead, token, smtp;
const device = randomBytes(32).toString("base64url");

// Calls the real route the phone uses and fails if any answer carries the client's number or address.
async function api(resource, data, { method = "POST", bearer = token, query = "" } = {}) {
  const request = new Request("https://ovira.test/api/staff/" + resource + query, {
    method, headers: { ...(bearer ? { Authorization: "Bearer " + bearer } : {}), "Content-Type": "application/json" },
    ...(method === "POST" ? { body: JSON.stringify(data || {}) } : {}),
  });
  const response = await route[method](request, { params: Promise.resolve({ resource }) });
  const text = await response.text();
  assert.doesNotMatch(text, leaks, resource + " leaked a contact detail");
  const result = JSON.parse(text);
  return { status: response.status, data: result.data, error: result.error };
}
const client = () => api("client", null, { method: "GET", query: "?id=" + lead.id });
const signInFromPhone = (extra = {}) => api("login", { username: "yash", password: staffPassword, device, model: "Test phone", ...extra }, { bearer: "" });

// A tiny mail server that accepts one message at a time and keeps it.
function mailServer() {
  const mails = [];
  const server = net.createServer(socket => {
    let reading = false, mail = "";
    socket.on("error", () => {});
    socket.write("220 test\r\n");
    socket.on("data", chunk => {
      const text = chunk.toString();
      if (reading) {
        mail += text;
        if (mail.endsWith("\r\n.\r\n")) { reading = false; mails.push(mail); mail = ""; socket.write("250 ok\r\n"); }
        return;
      }
      for (const line of text.split("\r\n").filter(Boolean)) {
        if (/^EHLO/.test(line)) socket.write("250-test\r\n250 AUTH PLAIN\r\n");
        else if (/^AUTH/.test(line)) socket.write("235 ok\r\n");
        else if (/^DATA/.test(line)) { reading = true; socket.write("354 go\r\n"); }
        else if (/^QUIT/.test(line)) socket.end("221 bye\r\n");
        else socket.write("250 ok\r\n");
      }
    });
  });
  return new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve({ server, mails, port: server.address().port })));
}

before(async () => {
  globalThis.fetch = async (url, options = {}) => {
    const address = String(url);
    requests.push({ url: address, body: String(options.body || ""), headers: options.headers || {} });
    if (address.includes("fcm.googleapis.com")) return new Response(null, { status: address.endsWith("gone") ? 410 : 201 });
    if (address.includes("graph.facebook.com")) return Response.json({ messages: [{ id: "wamid." + requests.length }] });
    throw new Error("Unexpected request to " + address);
  };
  smtp = await mailServer();
  owner = await auth.currentUser(await auth.signIn({ username: "owner@example.test", password }));
  await users.createUser(owner, { username: "yash", name: "Yash", role: "care_executive", password: staffPassword, workPhone: "+91 90000 00001" });
  yash = (await users.listUsers(owner)).find(person => person.username === "yash");
  lead = { id: randomUUID(), name: "Priya Sharma", phone: clientPhone, email: clientEmail, address: "Noida",
    message: "Call me on 98765-43210 or " + clientEmail, contact: "Phone", consent: true };
  await leads.newLead(lead);
});
after(() => { globalThis.fetch = realFetch; smtp.server.close(); });

describe("hiding contact details in text", () => {
  test("numbers and addresses are hidden however they are typed", () => {
    for (const text of ["9876543210", "+91 98765 43210", "98765-43210", "9 8 7 6 5 4 3 2 1 0", "(987) 654.3210", "९८७६५४३२१०", "me@site.in", "me (at) site.in"]) {
      assert.match(hideContacts("Hi " + text + " ok"), /^Hi \[(number|email) hidden\] ok$/, text);
    }
  });
  test("dates, prices and short numbers stay readable", () => {
    for (const text of ["Meet on 2026-12-24 10:30", "Meet on 24/12/2026 10:30", "Rs 1,50,000", "Call 112", "Pin 201318"]) assert.equal(hideContacts(text), text);
  });
});

describe("the phone", () => {
  test("a new phone can do nothing until the owner approves it", async () => {
    assert.equal((await api("device", { device: "short" }, { bearer: "" })).status, 400);
    assert.deepEqual((await api("device", { device, model: "Test phone" }, { bearer: "" })).data, { status: "pending", locked: true, released: false });
    const early = await signInFromPhone();
    assert.equal(early.status, 403);
    assert.match(early.error, /waiting for approval/);
    const [phone] = (await app.staffPhones(owner)).devices;
    await assert.rejects(app.changeStaffPhone(yash, { id: phone.id, action: "approve" }), leads.ForbiddenError);
    await app.changeStaffPhone(owner, { id: phone.id, action: "approve" });
    assert.equal((await signInFromPhone({ password: "wrong" })).status, 403);
    token = (await signInFromPhone()).data.token;
    assert.equal((await api("sync", {})).data.user.name, "Yash");
  });

  test("the app's token does not open the website panel, and a website token does not open the app", async () => {
    assert.equal(await auth.currentUser(token), null);
    assert.equal((await api("sync", {})).status, 200, "looking it up as a cookie must not end the app session");
    const ownerWeb = await auth.signIn({ username: "owner@example.test", password });
    assert.equal((await api("sync", {}, { bearer: ownerWeb })).status, 401);
    assert.equal((await api("sync", {}, { bearer: "" })).status, 401);
  });

  test("a care executive works in the phone app only, unless the owner allows the website panel", async () => {
    await assert.rejects(auth.signIn({ username: "yash", password: staffPassword }), /Ovira Work app only/);
    await users.saveUserOverrides(owner, { id: yash.id, overrides: { "app.only": "deny" } });
    const web = await auth.signIn({ username: "yash", password: staffPassword });
    assert.equal((await auth.currentUser(web)).username, "yash");
    await users.saveUserOverrides(owner, { id: yash.id, overrides: {} });
    assert.equal(await auth.currentUser(web), null, "an open website session stops working too");
    assert.equal((await api("sync", {})).status, 200);
  });

  test("other roles cannot use the phone app", async () => {
    await users.createUser(owner, { username: "office", name: "Office", role: "employee", password: staffPassword });
    assert.match((await signInFromPhone({ username: "office" })).error, /Care executive role/);
    assert.equal((await api("sync", {})).status, 200, "the executive on this phone stays signed in");
  });

  test("rules come before clients and the shift", async () => {
    assert.match((await api("shift", { on: true })).error, /rules/);
    assert.deepEqual((await api("sync", {})).data.clients, []);
    await api("policy", {});
    assert.equal((await client()).status, 403, "without a shift too, only one's own clients open");
    await api("shift", { on: true });
    assert.equal((await api("sync", {})).data.shift.on, true);
    await app.changeStaffPhone(owner, { action: "shift-end", userId: yash.id });
    assert.equal((await api("sync", {})).data.shift.on, false);
    await app.changeStaffPhone(owner, { action: "shift-start", userId: yash.id });
    assert.equal((await app.staffPhones(owner)).people.find(person => person.id === yash.id).onShift, true);
  });
});

describe("any other phone or tablet, in the browser", () => {
  const tablet = randomBytes(32).toString("base64url");
  const web = { device: tablet, model: "iPad (Safari)", appVersion: "web" };
  const onList = async () => (await app.staffPhones(owner)).devices.find(item => item.model === "iPad (Safari)");

  test("it reaches the owner's list only after the right password, with the person's name", async () => {
    assert.equal((await api("device", web, { bearer: "" })).data.status, "new");
    assert.equal((await signInFromPhone({ ...web, password: "wrong" })).status, 403);
    assert.equal(await onList(), undefined);
    const first = await signInFromPhone(web);
    assert.match(first.error, /waiting for approval/);
    assert.equal(first.data, undefined);
    assert.equal((await onList()).person, "Yash");
    assert.equal((await onList()).status, "pending");
    assert.equal((await database().prepare("SELECT COUNT(*) AS count FROM sessions WHERE deviceId = 'new'").get()).count, 0);
    assert.equal((await api("device", web, { bearer: "" })).data.status, "pending");
  });

  test("only the owner can approve a device, whatever switches someone else has", async () => {
    await users.createUser(owner, { username: "head", name: "Head", role: "manager", password: staffPassword });
    const head = (await users.listUsers(owner)).find(person => person.username === "head");
    await users.saveUserOverrides(owner, { id: head.id, overrides: { "users.manage": "allow" } });
    const manager = await auth.currentUser(await auth.signIn({ username: "head", password: staffPassword }));
    const { id } = await onList();
    assert.ok((await app.staffPhones(manager)).devices.length);
    await assert.rejects(app.changeStaffPhone(manager, { id, action: "approve" }), leads.ForbiddenError);
    assert.equal((await onList()).status, "pending");
  });

  test("after approval it works beside the phone, for half a day, until the owner blocks it", async () => {
    const { id } = await onList();
    await app.changeStaffPhone(owner, { id, action: "approve" });
    const { token: bearer } = (await signInFromPhone(web)).data;
    assert.equal((await api("sync", {}, { bearer })).data.user.name, "Yash");
    assert.equal((await api("sync", {})).status, 200, "the phone stays signed in");
    const session = await database().prepare("SELECT createdAt, expiresAt FROM sessions WHERE deviceId = ?").get(id);
    assert.equal(Date.parse(session.expiresAt) - Date.parse(session.createdAt), 12 * 3600000);
    await app.changeStaffPhone(owner, { id, action: "block" });
    assert.equal((await api("sync", {}, { bearer })).status, 401);
    assert.match((await signInFromPhone(web)).error, /blocked/);
  });
});

describe("clients in the app", () => {
  test("only assigned clients can be opened, by name only, and a new one is announced once", async () => {
    assert.equal((await client()).status, 403);
    await leads.deskResult(owner, { id: lead.id, updatedAt: (await leads.desk(owner, { id: lead.id })).updatedAt, result: "confirmed", assignedTo: yash.id, note: "Prefers mornings" });
    const home = (await api("sync", {})).data;
    assert.deepEqual(home.newClients, [{ id: lead.id, name: "Priya Sharma" }]);
    assert.ok(home.clients[0].waitingSince, "new for the executive, although the office already called");
    const page = (await client()).data;
    assert.equal(page.name, "Priya Sharma");
    assert.equal(page.message, "Call me on [number hidden] or [email hidden]");
    assert.deepEqual((await api("sync", {})).data.newClients, []);
  });

  test("the website panel would hide the email from an executive too, and search cannot be used to guess", async () => {
    const detail = JSON.stringify([await leads.leadDetail(yash, lead.id), await leads.listLeads(yash, {}), await telephony.contactOptions(yash, lead.id)]);
    assert.doesNotMatch(detail, leaks);
    assert.equal((await leads.listLeads(yash, { q: "43210" })).total, 0);
    assert.equal((await leads.listLeads(yash, { q: "priya.cl" })).total, 0);
    assert.equal((await leads.listLeads(yash, { q: "98765 43210" })).total, 1);
    assert.equal((await leads.leadDetail(owner, lead.id)).email, clientEmail);
  });

  test("role switches saved before these permissions existed keep their meaning", () => {
    const old = { manager: ["leads.viewAll"] };
    assert.equal(roles.resolvePermissions("manager", old).includes("leads.seeEmail"), true);
    assert.equal(roles.resolvePermissions("manager", { ...old, known: [...roles.permissions] }).includes("leads.seeEmail"), false);
  });
});

// For what only the phone's own code receives, without the check that no number is in the answer.
const raw = async (resource, data, { query = "", bytes } = {}) => {
  const response = await route.POST(new Request("https://ovira.test/api/staff/" + resource + query, { method: "POST", body: bytes || JSON.stringify(data || {}),
    headers: { Authorization: "Bearer " + token, "Content-Type": bytes ? "audio/mp4" : "application/json" } }), { params: Promise.resolve({ resource }) });
  return { status: response.status, ...await response.json() };
};
const finish = () => database().prepare("UPDATE calls SET outcome = 'Interested', endedAt = CASE WHEN endedAt = '' THEN startedAt ELSE endedAt END").run();

describe("calls from the company phone's SIM", () => {
  let callId;
  test("they need a fully locked phone", async () => {
    assert.equal((await raw("caller", { number: clientPhone })).status, 403);
    assert.equal((await raw("sms-take")).status, 403);
    assert.match((await api("call", { leadId: lead.id })).error, /only on your company phone/);
    assert.equal((await client()).data.call, false);
    assert.equal((await api("sync", { lock: "full" })).data.phone.sim, true);
    assert.equal((await client()).data.call, true);
  });

  test("the number goes once to the phone's own code, for the call that was just started", async () => {
    const before = requests.length;
    const call = (await api("call", { leadId: lead.id })).data;
    callId = call.id;
    assert.deepEqual([call.name, requests.length], ["Priya Sharma", before]);
    assert.equal((await raw("dial", { id: call.id })).data.number, "+919876543210");
    assert.match((await raw("dial", { id: call.id })).error, /ended/);
    await api("call-ended", { id: call.id, status: "completed", seconds: 65 });
    assert.match((await client()).data.history.find(item => item.kind === "call").text, /completed, 1 min 5 s/);
  });

  test("the next call waits until the last one has a result, a remark and a next date", async () => {
    assert.equal((await api("sync", { lock: "full" })).data.results[0].id, callId);
    assert.match((await api("call", { leadId: lead.id })).error, /result/);
    assert.match((await api("result", { id: callId, outcome: "Interested" })).error, /note/);
    assert.match((await api("result", { id: callId, outcome: "Interested", note: "Wants details" })).error, /next date/);
    const saved = await api("result", { id: callId, outcome: "Interested", note: "Said call on 9876543210", followUpAt: "2027-01-05T11:00" });
    assert.match(saved.data.followUp, /5 Jan 2027/);
    assert.ok(saved.data.history.some(item => item.text.includes("[number hidden]")));
    assert.deepEqual((await api("sync", { lock: "full" })).data.results, []);
  });

  test("a client who rings shows by name, also outside a shift, and a missed call is listed", async () => {
    await app.changeStaffPhone(owner, { action: "shift-end", userId: yash.id });
    const caller = (await api("caller", { number: "09876543210" })).data;
    assert.equal(caller.name, "Priya Sharma");
    await api("call-ended", { id: caller.id, status: "no-answer", seconds: 0 });
    await app.changeStaffPhone(owner, { action: "shift-start", userId: yash.id });
    assert.equal((await api("sync", { lock: "full" })).data.clients[0].missed, true);
    const call = (await api("call", { leadId: lead.id })).data;
    assert.equal((await api("sync", { lock: "full" })).data.clients[0].missed, false);
    await api("call-ended", { id: call.id, status: "busy" });
    await finish();
  });

  test("anyone else is unknown on the phone, and the owner can find the number", async () => {
    assert.deepEqual((await raw("caller", { number: "+91 91111 22222" })).data, { id: "", clientId: "", name: "" });
    assert.equal((await database().prepare("SELECT target FROM audit_log WHERE action = 'call.unknown'").get()).target, "+919111122222");
    const other = { id: randomUUID(), name: "Not Yours", phone: "+91 92222 33333", contact: "Phone", consent: true };
    await leads.newLead(other);
    const caller = (await raw("caller", { number: other.phone })).data;
    assert.deepEqual([caller.name, caller.clientId], ["", ""]);
    await api("call-ended", { id: caller.id, status: "completed", seconds: 5 });
    assert.equal((await raw("caller", { number: "9000000001" })).data.name, "Ovira: Yash");
  });
});

describe("recordings from the company phone", () => {
  const sound = Buffer.from("sound"), started = () => Date.now() - 1000;
  const callAudio = (id, part = 0, parts = 1, bytes = sound) => raw("audio", null, { query: "?kind=call&id=" + id + "&part=" + part + "&parts=" + parts, bytes });
  const shiftAudio = (id, startedAt = started()) => raw("audio", null, { query: "?kind=shift&id=" + id + "&seconds=180&startedAt=" + startedAt, bytes: sound });
  let callId;

  test("nothing is saved until the owner switches it on and the person agrees on the phone", async () => {
    callId = (await database().prepare("SELECT id FROM calls WHERE userId = ? AND direction = 'out' ORDER BY startedAt LIMIT 1").get(yash.id)).id;
    assert.deepEqual((await api("sync", { lock: "full" })).data.recording, { calls: false, shift: false, agreed: false });
    assert.match((await callAudio(callId)).error, /no agreement/);
    await api("mic", { action: "agree" });
    assert.match((await callAudio(callId)).error, /switched off/);
    await assert.rejects(recordings.saveRecordingSettings(yash, { calls: true, confirmed: true }), leads.ForbiddenError);
    await assert.rejects(recordings.saveRecordingSettings(owner, { calls: true, shift: true }), /lawyer/);
    await recordings.saveRecordingSettings(owner, { calls: true, shift: true, confirmed: true });
    assert.deepEqual((await api("sync", { lock: "full" })).data.recording, { calls: true, shift: true, agreed: true });
  });

  test("a call arrives in pieces, plays as one file, and only the owner can delete it for good", async () => {
    assert.equal((await callAudio(randomUUID())).status, 400, "not this person's call");
    assert.equal((await callAudio("../../x")).status, 400);
    await callAudio(callId, 0, 2);
    await assert.rejects(telephony.recordingFor(owner, callId), /No recording/);
    await callAudio(callId, 1, 2, Buffer.from(" two"));
    assert.equal(await (await telephony.recordingFor(owner, callId)).text(), "sound two");
    await assert.rejects(telephony.recordingFor(yash, callId), leads.ForbiddenError);
    await assert.rejects(recordings.deleteRecording(yash, { id: callId }), leads.ForbiddenError);
    await recordings.deleteRecording(owner, { id: callId });
    assert.equal((await callAudio(callId)).status, 400, "a repeated upload must not bring it back");
    await assert.rejects(telephony.recordingFor(owner, callId), /No recording/);
  });

  test("shift audio is kept only from inside a shift, for the owner alone", async () => {
    const id = randomUUID();
    assert.equal((await shiftAudio(randomUUID(), Date.now() - 40 * 86400000)).status, 400);
    assert.equal((await shiftAudio(id)).status, 200);
    assert.equal((await shiftAudio(id)).status, 200, "sent twice, saved once");
    const shift = (await app.staffPhones(owner)).shifts.find(item => item.audio);
    assert.equal(shift.audio, 1);
    await assert.rejects(recordings.shiftAudio(yash, shift.id), leads.ForbiddenError);
    assert.equal((await recordings.shiftAudio(owner, shift.id))[0].id, id);
    assert.equal(await (await recordings.shiftAudioFile(owner, id)).text(), "sound");
    await recordings.deleteRecording(owner, { shiftId: shift.id });
    await shiftAudio(id);
    await assert.rejects(recordings.shiftAudioFile(owner, id), /deleted/);
  });

  test("a visit note is kept, and recording cannot be paused or withdrawn from the phone", async () => {
    await api("mic", { action: "told", leadId: lead.id });
    assert.ok((await client()).data.history.some(item => /recorded/.test(item.text)));
    for (const action of ["pause", "withdraw", "client-no"]) assert.equal((await raw("mic", { action })).status, 400);
    assert.equal((await api("sync", { lock: "full" })).data.recording.agreed, true);
  });
});

describe("WhatsApp, SMS and email", () => {
  test("WhatsApp goes out from the Ovira number and refuses contact details", async () => {
    await telephony.saveTelephonySettings(owner, { whatsapp: { phoneNumberId: "123", accessToken: "secret", appSecret: "app", templateName: "hello" } });
    const page = await api("whatsapp", { leadId: lead.id, text: "Hello, this is Yash from Ovira." });
    assert.equal(page.data.history.find(item => item.kind === "whatsapp").text, "Hello, this is Yash from Ovira.");
    assert.match(requests.at(-1).body, /919876543210/);
    assert.match((await api("whatsapp", { leadId: lead.id, text: "My own number is 90000 00001" })).error, /cannot be sent/);
  });

  test("an SMS leaves from the phone's own SIM, once, and the screens never see the number", async () => {
    assert.match((await api("sms", { leadId: lead.id, text: "Call me on 90000 00001" })).error, /cannot be sent/);
    const page = await api("sms", { leadId: lead.id, text: "Your visit is on Monday." });
    assert.equal(page.data.history.find(item => item.kind === "sms").status, "queued");
    const [sms, ...more] = (await raw("sms-take")).data;
    assert.deepEqual([sms.number, sms.text, more.length], ["+919876543210", "Your visit is on Monday.", 0]);
    assert.deepEqual((await raw("sms-take")).data, []);
    await api("sms-sent", { id: sms.id, ok: true });
    assert.equal((await client()).data.history.find(item => item.kind === "sms").status, "sent");
  });

  test("a client's SMS joins the conversation without the number; others are only for the owner", async () => {
    const id = randomUUID(), sms = { id, number: "+919876543210", text: "Yes, call 98765 43210" };
    assert.deepEqual((await api("sms-in", sms)).data, { known: true });
    await api("sms-in", sms);
    const received = (await client()).data.history.filter(item => item.kind === "sms" && !item.mine);
    assert.deepEqual(received.map(item => item.text), ["Yes, call [number hidden]"]);
    assert.equal((await api("sync", { lock: "full" })).data.clients[0].unread, true);
    assert.deepEqual((await raw("sms-in", { id: randomUUID(), number: "VM-SIMCO", text: "Your plan ends soon" })).data, { known: false });
    assert.equal((await database().prepare("SELECT target FROM audit_log WHERE action = 'sms.unknown'").get()).target, "VM-SIMCO");
  });

  test("email goes out from the Ovira mailbox and the client's reply shows without the address", async () => {
    await messages.saveMessageSettings(owner, { mail: { address: "care@ovira.test", password: "mail-secret" } });
    assert.equal(JSON.stringify(await messages.messageSettings(owner)).includes("mail-secret"), false);
    const saved = JSON.parse((await database().prepare("SELECT value FROM settings WHERE key = 'client_messages'").get()).value);
    Object.assign(saved.mail, { smtpHost: "127.0.0.1", smtpPort: smtp.port, secure: false });
    await database().prepare("UPDATE settings SET value = ? WHERE key = 'client_messages'").run(JSON.stringify(saved));
    const sent = await api("mail", { leadId: lead.id, subject: "Your visit", text: "Please bring your papers." });
    assert.equal(sent.error, undefined);
    assert.match(smtp.mails[0], /From: Yash from Ovira <care@ovira\.test>/);
    assert.match(smtp.mails[0], /To: priya\.client@example\.test/);
    const reply = "From: Priya <" + clientEmail + ">\r\nTo: care@ovira.test\r\nSubject: Re: Your visit\r\nMessage-ID: <r1@example.test>\r\nDate: Mon, 21 Dec 2026 10:00:00 +0530\r\n\r\nOk. My number is 98765 43210.\r\n> On Monday " + clientEmail + " wrote\r\n";
    assert.equal(await messages.storeInboundMail(reply), true);
    assert.equal(await messages.storeInboundMail(reply), false, "the same mail is stored once");
    assert.equal(await messages.storeInboundMail(reply.replaceAll(clientEmail, "stranger@example.test")), false);
    const history = (await client()).data.history.filter(item => item.kind === "email");
    assert.equal(history.length, 2);
    assert.match(history.find(item => !item.mine).text, /My number is \[number hidden\]/);
  });

  test("a reply sent only as HTML is stored as plain text, and hostile HTML is harmless", async () => {
    const html = (id, body, headers = "") => "From: " + clientEmail + "\r\nMessage-ID: <" + id + "@example.test>\r\n" + headers + "Content-Type: text/html; charset=utf-8\r\n\r\n" + body;
    const latest = async id => (await database().prepare("SELECT body FROM client_messages WHERE providerId = ?").get("<" + id + "@example.test>")).body;
    await messages.storeInboundMail(html("h1", "<head><title>x</title></head><style>p{color:red}</style><p>Hello&nbsp;<b>Yash</b> &amp; team</p><!-- <p>no</p> --><div>See you &#2344;</div><script>bad()</script>"));
    assert.equal(await latest("h1"), "Hello Yash & team\n\nSee you न");
    const started = Date.now();
    for (const [index, piece] of ["<div>", "<", "<style ", "<!--", "&#1;", "<style></style"].entries()) {
      await messages.storeInboundMail(html("bad" + index, piece.repeat(200000)));
    }
    assert.ok(Date.now() - started < 5000);
    await messages.storeInboundMail("From: " + clientEmail + "\r\nMessage-ID: <f1@example.test>\r\nDate: nonsense\r\nContent-Type: multipart/mixed; boundary=b\r\n\r\n--b\r\nContent-Type: text/plain\r\n\r\nMy report\r\n--b\r\nContent-Type: application/pdf\r\nContent-Disposition: attachment; filename=r.pdf\r\n\r\nxx\r\n--b--\r\n");
    assert.match(await latest("f1"), /^My report\n\n\[1 file attached/);
  });

  test("the client is told who will look after them, by WhatsApp, SMS from the executive's phone and email", async () => {
    await messages.saveMessageSettings(owner, { assignment: { enabled: false } });
    assert.deepEqual(await messages.announceAssignment(lead.id), []);
    await assert.rejects(messages.saveMessageSettings(owner, { assignment: { enabled: true, smsText: "{phone}" } }), /not known/);
    await messages.saveMessageSettings(owner, { assignment: { enabled: true, whatsappTemplate: "assigned", smsText: "Hello {client}, I am {executive} from Ovira.",
      emailSubject: "Your contact person", emailBody: "Hello {client}, {executive} will call from {number}." } });
    assert.deepEqual(await messages.announceAssignment(lead.id), ["WhatsApp", "SMS", "email"]);
    assert.match(smtp.mails.at(-1), /Hello Priya, Yash will call from \+919000000001/);
    assert.equal((await raw("sms-take")).data[0].text, "Hello Priya, I am Yash from Ovira.");
  });
});

describe("the office's desk", () => {
  const add = async (name, phone) => {
    const enquiry = { id: randomUUID(), name, phone, contact: "Phone", consent: true };
    await leads.newLead(enquiry);
    return enquiry.id;
  };
  const fresh = async id => (await leads.desk(asha, { id })).updatedAt;
  let asha;
  before(async () => {
    await users.createUser(owner, { username: "asha", name: "Asha", role: "backend", password: staffPassword });
    asha = await auth.currentUser(await auth.signIn({ username: "asha", password: staffPassword }));
  });

  test("a form gives the backend team an alert without any personal detail", async () => {
    await assert.rejects(push.savePush(yash, { endpoint: "https://fcm.googleapis.com/x" }), leads.ForbiddenError);
    for (const endpoint of ["http://fcm.googleapis.com/x", "https://localhost/x", "https://fcm.googleapis.com.evil.test/x", "https://fcm.googleapis.com:8443/x"]) {
      await assert.rejects(push.savePush(asha, { endpoint }), /not supported/);
    }
    await push.savePush(asha, { endpoint: "https://fcm.googleapis.com/fcm/send/asha" });
    await push.savePush(owner, { endpoint: "https://fcm.googleapis.com/fcm/send/gone" });
    const waiting = (await leads.enquiryAlerts(asha)).waiting;
    await add("Ravi Kumar", "+91 93333 44444");
    for (let i = 0; i < 50 && !requests.some(item => item.url.endsWith("/gone")); i++) await new Promise(resolve => setTimeout(resolve, 20));
    const alert = requests.find(item => item.url.endsWith("/asha"));
    assert.equal(alert.body, "");
    const [, head, claims, signature, key] = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(alert.headers.Authorization);
    const point = Buffer.from(key, "base64url");
    const publicKey = createPublicKey({ format: "jwk", key: { kty: "EC", crv: "P-256", x: point.subarray(1, 33).toString("base64url"), y: point.subarray(33).toString("base64url") } });
    assert.ok(verify("sha256", Buffer.from(head + "." + claims), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url")));
    assert.equal(JSON.parse(Buffer.from(claims, "base64url")).aud, "https://fcm.googleapis.com");
    assert.equal((await leads.enquiryAlerts(asha)).waiting, waiting + 1);
    assert.deepEqual(await leads.enquiryAlerts(yash), { waiting: 0, newest: "" });
    for (let i = 0; i < 50 && (await database().prepare("SELECT COUNT(*) AS count FROM push_subscriptions").get()).count > 1; i++) await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal((await database().prepare("SELECT COUNT(*) AS count FROM push_subscriptions").get()).count, 1, "a removed app is forgotten");
  });

  test("an enquiry is called, confirmed and only then given to a care executive", async () => {
    const id = await add("Meena Rao", "+91 94444 55555");
    await assert.rejects(leads.desk(yash, {}), leads.ForbiddenError);
    const list = await leads.desk(asha, {});
    assert.equal(list.items.find(item => item.id === id).phone, "+91 94444 55555");
    assert.equal(list.executives.find(item => item.id === yash.id).hasSim, true);
    assert.equal((await leads.desk(asha, { id })).number, "+91 94444 55555");
    await assert.rejects(leads.updateLead(asha, { id, updatedAt: await fresh(id), assignedTo: yash.id }), /confirm the enquiry/);
    await assert.rejects(leads.deskResult(asha, { id, updatedAt: await fresh(id), result: "later" }), /when to call/);
    await leads.deskResult(asha, { id, updatedAt: await fresh(id), result: "no-answer" });
    assert.ok((await leads.desk(asha, { stage: "later" })).items.some(item => item.id === id));
    const stale = await fresh(id);
    await leads.deskResult(asha, { id, updatedAt: stale, result: "confirmed", note: "Wants a home visit" });
    assert.ok((await leads.desk(asha, { stage: "assign" })).items.some(item => item.id === id));
    await assert.rejects(leads.deskResult(asha, { id, updatedAt: stale, result: "confirmed", assignedTo: yash.id }), /Someone else/);
    await assert.rejects(leads.deskResult(asha, { id, updatedAt: await fresh(id), result: "confirmed", assignedTo: asha.id }), /care executive/);
    await leads.deskResult(asha, { id, updatedAt: await fresh(id), result: "confirmed", assignedTo: yash.id });
    assert.equal((await leads.desk(asha, { stage: "field" })).items[0].executive, "Yash");
    const home = (await api("sync", { lock: "full" })).data;
    assert.deepEqual(home.newClients, [{ id, name: "Meena Rao" }]);
    assert.equal(home.clients[0].id, id);
  });

  test("the page's own checks do not keep a sign-in alive", async () => {
    const session = await auth.signIn({ username: "asha", password: staffPassword });
    const seen = async () => (await database().prepare("SELECT lastSeenAt FROM sessions ORDER BY createdAt DESC LIMIT 1").get()).lastSeenAt;
    const before = new Date(Date.now() - 5 * 60000).toISOString();
    await database().prepare("UPDATE sessions SET lastSeenAt = ? WHERE userId = ?").run(before, asha.id);
    assert.ok(await auth.currentUser(session, { quiet: true }));
    assert.equal(await seen(), before);
    await auth.currentUser(session);
    assert.notEqual(await seen(), before);
  });
});

test("blocking a phone cuts it off at once", async () => {
  const [phone] = (await app.staffPhones(owner)).devices;
  await app.changeStaffPhone(owner, { id: phone.id, action: "release" });
  assert.deepEqual((await api("device", { device }, { bearer: "" })).data, { status: "approved", locked: false, released: true });
  await app.changeStaffPhone(owner, { id: phone.id, action: "block" });
  assert.equal((await api("sync", {})).status, 401);
  assert.match((await signInFromPhone()).error, /blocked/);
});
