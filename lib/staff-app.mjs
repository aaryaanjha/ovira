// The server side of "Ovira Work", the app on the locked company phones (android/ovira-work).
//
// - The same app also runs in a browser at /work (app/work), for any phone or tablet. Such a device
//   appears for approval only after someone signs in on it with the right password.
// - A phone introduces itself with a random secret it made on first start. It can do nothing until
//   the owner approves it in the panel, and blocking it there cuts it off on its next request.
// - Answers to the app never contain a client's phone number or email address, only the name.
//   tests/staff-app.test.mjs checks this for every answer.
// - Calls, WhatsApp, SMS and email all go through the server, so there is nothing to find on the phone.
import { createHash, randomUUID } from "node:crypto";
import { database } from "./database.mjs";
import { audit } from "./audit.mjs";
import { LoginError, currentUser, signIn, signOut, webAppSessionLifetime } from "./auth.mjs";
import { can, isOwner, phoneAppRoles } from "./roles.mjs";
import { closedLeadStatuses, dateTimeLabel, istDay, istDayStart, lostReasons } from "./content.mjs";
import { contactLead } from "./leads.mjs";
import { hideContacts } from "./privacy.mjs";
import { later } from "./notify.mjs";
import { callOutcomes, callingReady, contactOptions, readConfig, sendWhatsApp, setCallOutcome, startCall, toE164 } from "./telephony.mjs";
import { fetchMail, messagesReady, readMessageSettings, sendMail, sendSms, smsTemplatesFor } from "./client-messages.mjs";
import { ForbiddenError, InputError, optionalText, requiredText } from "./validation.mjs";

const now = () => new Date().toISOString();
const secretPattern = /^[A-Za-z0-9_-]{43}$/;
const hashSecret = secret => createHash("sha256").update("ovira-device:" + secret).digest("hex");
const openLead = "status NOT IN ('Closed', 'Not Interested')";

// ---- The phone itself ----

const deviceState = device => ({
  status: device.status, locked: Boolean(Number(device.locked)), released: Boolean(Number(device.released)),
});

// Called by the app before anyone signs in, and by a phone that is waiting for approval.
const isWeb = data => data.appVersion === "web";

export async function registerDevice(data, { create = true, userId = "" } = {}) {
  const secret = String(data.device || "");
  if (!secretPattern.test(secret)) throw new InputError("This phone could not be recognised.");
  const secretHash = hashSecret(secret);
  const model = optionalText(data, "model", 80).replace(/[^\w .()+-]/g, ""), appVersion = optionalText(data, "appVersion", 20).replace(/[^\w.-]/g, "");
  let device = await database().prepare("SELECT * FROM staff_devices WHERE secretHash = ?").get(secretHash);
  if (!device && !create) return null;
  if (!device) {
    const waiting = await database().prepare("SELECT COUNT(*) AS count FROM staff_devices WHERE status = 'pending'").get();
    if (Number(waiting.count) >= 50) throw new InputError("Too many devices are waiting for approval. Ask the owner to clear the list.");
    await database().prepare(`INSERT OR IGNORE INTO staff_devices (id, secretHash, model, appVersion, userId, createdAt, lastSeenAt)
      VALUES (?, ?, ?, ?, ?, ?, ?)`).run(randomUUID(), secretHash, model, appVersion, userId, now(), now());
    device = await database().prepare("SELECT * FROM staff_devices WHERE secretHash = ?").get(secretHash);
  } else {
    await database().prepare("UPDATE staff_devices SET model = ?, appVersion = ?, reportedLock = ?, lastSeenAt = ? WHERE id = ?")
      .run(model || device.model, appVersion || device.appVersion, lockWord(data.lock, device.reportedLock), now(), device.id);
  }
  return device;
}

// What the app says about its own lock: "full" (phone set up as company-owned), "kiosk" or "off".
const lockWord = (value, fallback) => ["full", "kiosk", "off"].includes(value) ? value : fallback;

export async function deviceStatus(data) {
  // Anyone can open /work, so only looking at it does not put a device on the owner's list.
  const device = await registerDevice(data, { create: !isWeb(data) });
  return device ? deviceState(device) : { status: "new", locked: false, released: false };
}

export async function appSignIn(data, { ip = "", userAgent = "" } = {}) {
  const web = isWeb(data);
  let device = await registerDevice(data, { create: !web });
  if (device?.status === "blocked") throw new LoginError("This device is blocked. Ask the owner.");
  const waiting = "This device is waiting for approval. Ask the owner to approve it in Staff phones.";
  if (device && device.status !== "approved") throw new LoginError(waiting);
  const token = await signIn(data, { ip, userAgent: userAgent || "Ovira Work", deviceId: device?.id || "new", lifetime: web ? webAppSessionLifetime : 0 });
  const user = await currentUser(token, { app: true });
  if (!user || !phoneAppRoles.includes(user.role)) {
    await signOut(token);
    throw new LoginError("This account cannot use Ovira Work. Ask the owner to give you the Care executive role.");
  }
  if (!device) {
    // The password was right, so the owner sees who is asking. Nothing opens until they approve.
    await signOut(token);
    device = await registerDevice(data, { userId: user.id });
    await audit(user, "phone.request", device.model, "", ip);
    throw new LoginError(waiting);
  }
  // One person per phone: whoever used it before is signed out of it.
  await database().prepare("DELETE FROM sessions WHERE deviceId = ? AND userId <> ?").run(device.id, user.id);
  await database().prepare("UPDATE staff_devices SET userId = ?, lastSeenAt = ? WHERE id = ?").run(user.id, now(), device.id);
  return { token };
}

// The person and phone behind a request, or null when either is no longer allowed.
export async function appUser(token) {
  const user = await currentUser(token, { app: true });
  if (!user || !phoneAppRoles.includes(user.role)) return null;
  const device = await database().prepare("SELECT * FROM staff_devices WHERE id = ?").get(user.deviceId);
  if (!device || device.status !== "approved") {
    await signOut(token);
    return null;
  }
  return { user, device };
}

// ---- Shift ----

const currentShift = userId => database().prepare("SELECT * FROM shifts WHERE userId = ? AND endedAt = '' ORDER BY startedAt DESC LIMIT 1").get(userId);

async function setShift(person, on, by) {
  const open = await currentShift(person.id);
  if (on && !open) {
    await database().prepare("INSERT INTO shifts (id, userId, startedAt, startedBy) VALUES (?, ?, ?, ?)").run(randomUUID(), person.id, now(), by.username);
    await audit(by, "shift.start", person.username);
  }
  if (!on && open) {
    await database().prepare("UPDATE shifts SET endedAt = ?, endedBy = ? WHERE userId = ? AND endedAt = ''").run(now(), by.username, person.id);
    await audit(by, "shift.end", person.username);
  }
}

async function needShift(user) {
  if (!await currentShift(user.id)) throw new InputError("Start your shift first.");
}

// ---- What the app shows ----

// Numbers the phone may ring for: our own virtual numbers and the office. Everything else is rejected.
async function allowedNumbers() {
  const rows = await database().prepare("SELECT number FROM virtual_numbers WHERE active = 1").all();
  const { fallbackNumber } = await readConfig();
  const { officeNumbers } = await readMessageSettings();
  return [...new Set([...rows.map(row => row.number), ...officeNumbers, toE164(fallbackNumber)].filter(Boolean))];
}

// Finished calls that still need a result. A call with no report from the provider counts after 15 minutes.
async function callsWithoutResult(user) {
  const rows = await database().prepare(`SELECT calls.id, calls.leadId, calls.startedAt, calls.status, calls.direction, leads.name FROM calls
    JOIN leads ON leads.id = calls.leadId WHERE calls.userId = ? AND calls.outcome = '' AND calls.startedAt > ? AND leads.anonymized = 0
    AND leads.assignedTo = ? AND (calls.endedAt <> '' OR calls.startedAt < ?) AND (calls.direction = 'out' OR calls.status = 'completed')
    ORDER BY calls.startedAt DESC LIMIT 10`).all(user.id, new Date(Date.now() - 2 * 86400000).toISOString(), user.id, new Date(Date.now() - 15 * 60000).toISOString());
  return rows.map(row => ({ id: row.id, clientId: row.leadId, name: hideContacts(row.name), at: dateTimeLabel(row.startedAt), direction: row.direction }));
}

const listItem = (lead, unread, endOfToday) => ({
  id: lead.id, ref: lead.referralId, name: hideContacts(lead.name), city: hideContacts(lead.address), status: lead.status,
  followUpAt: lead.followUpAt, when: lead.followUpAt ? dateTimeLabel(lead.followUpAt) : "",
  due: Boolean(lead.followUpAt && lead.followUpAt < endOfToday), overdue: Boolean(lead.followUpAt && lead.followUpAt < now()),
  waitingSince: lead.firstContactAt ? "" : lead.assignedAt || lead.createdAt, unread: unread.has(lead.id),
});

// Everything the home screen needs in one answer. The app asks every 30 seconds during a shift.
export async function appSync({ user, device }, data = {}) {
  await database().prepare("UPDATE staff_devices SET reportedLock = ?, lastSeenAt = ? WHERE id = ?")
    .run(lockWord(data.lock, device.reportedLock), now(), device.id);
  const shift = await currentShift(user.id);
  const base = {
    user: { name: user.name || user.username, role: user.role }, phone: deviceState(device), allowedNumbers: await allowedNumbers(),
    shift: { on: Boolean(shift), since: shift?.startedAt || "" }, policyAccepted: device.policyUserId === user.id,
    outcomes: callOutcomes, reasons: lostReasons,
  };
  if (!base.policyAccepted || !shift) return { ...base, clients: [], newClients: [], results: [], doneToday: 0 };
  if (can(user, "mail.send")) later(fetchMail, "Client mail");
  const startToday = istDayStart(istDay(Date.now())), endOfToday = new Date(Date.parse(startToday) + 86400000).toISOString();
  const leads = await database().prepare(`SELECT id, referralId, name, address, status, followUpAt, firstContactAt, assignedAt, assignSeenAt, createdAt
    FROM leads WHERE assignedTo = ? AND anonymized = 0 AND ${openLead}
    ORDER BY CASE WHEN firstContactAt = '' THEN 0 WHEN followUpAt <> '' THEN 1 ELSE 2 END, followUpAt ASC, createdAt DESC LIMIT 300`).all(user.id);
  // A client is waiting when their last message, on WhatsApp or email, is newer than our last answer.
  const waiting = await database().prepare(`SELECT leadId FROM (SELECT leadId, direction, at FROM whatsapp_messages
      UNION ALL SELECT leadId, direction, at FROM client_messages) AS talk
    WHERE leadId IN (SELECT id FROM leads WHERE assignedTo = ? AND anonymized = 0)
    GROUP BY leadId HAVING MAX(CASE WHEN direction = 'in' THEN at ELSE '' END) > MAX(CASE WHEN direction = 'out' THEN at ELSE '' END)`).all(user.id);
  const unread = new Set(waiting.map(row => row.leadId));
  const done = await database().prepare(`SELECT COUNT(DISTINCT leadId) AS count FROM lead_events
    WHERE userId = ? AND at >= ? AND kind IN ('call', 'whatsapp', 'sms', 'email')`).get(user.id, startToday);
  return {
    ...base, clients: leads.map(lead => listItem(lead, unread, endOfToday)),
    newClients: leads.filter(lead => lead.assignedAt && !lead.assignSeenAt).map(lead => ({ id: lead.id, name: hideContacts(lead.name) })),
    results: await callsWithoutResult(user), doneToday: Number(done.count),
  };
}

async function clientPage(user, id) {
  const lead = await contactLead(user, id);
  if (lead.assignedTo === user.id && !lead.assignSeenAt) {
    await database().prepare("UPDATE leads SET assignSeenAt = ? WHERE id = ?").run(now(), lead.id);
  }
  const options = await contactOptions(user, lead.id);
  const ready = await messagesReady();
  const notes = await database().prepare(`SELECT id, at, username, kind, text FROM lead_events WHERE leadId = ? AND (kind IN ('note', 'change') OR text LIKE 'Call result:%')
    ORDER BY at DESC LIMIT 40`).all(lead.id);
  const history = [
    ...options.calls.map(call => ({ kind: "call", mine: call.direction === "out", who: call.direction === "in" ? "Client called" : call.username,
      text: [call.status, call.durationSec ? Math.floor(call.durationSec / 60) + " min " + call.durationSec % 60 + " s" : "", call.outcome].filter(Boolean).join(", "), at: call.startedAt })),
    ...options.messages.map(item => ({ kind: "whatsapp", mine: item.direction === "out", who: item.direction === "in" ? "Client" : item.username, text: item.body, status: item.status, at: item.at })),
    ...options.written.map(item => ({ kind: item.channel, mine: item.direction === "out", who: item.direction === "in" ? "Client" : item.username, subject: item.subject, text: item.body, status: item.status, at: item.at })),
    ...notes.map(item => ({ kind: "note", mine: true, who: item.username, text: item.text, at: item.at })),
  ].sort((a, b) => a.at < b.at ? 1 : -1).slice(0, 150)
    .map(item => ({ ...item, subject: hideContacts(item.subject || ""), text: hideContacts(item.text), status: item.status || "", when: dateTimeLabel(item.at) }));
  return {
    id: lead.id, ref: lead.referralId, name: hideContacts(lead.name), city: hideContacts(lead.address), status: lead.status, appointment: lead.appointmentStatus,
    prefers: lead.contact, preferred: [lead.preferredDate, lead.preferredTime].filter(Boolean).join(", "), message: hideContacts(lead.message),
    followUp: lead.followUpAt ? dateTimeLabel(lead.followUpAt) : "", closed: closedLeadStatuses.includes(lead.status),
    call: options.call.allowed && options.call.ready,
    whatsapp: { on: options.whatsapp.allowed && options.whatsapp.ready, canType: options.whatsapp.windowOpen, template: Boolean(options.whatsapp.templateName) },
    sms: { on: can(user, "sms.send") && ready.sms, templates: can(user, "sms.send") && ready.sms ? await smsTemplatesFor(user, lead) : [] },
    mail: { on: can(user, "mail.send") && ready.mail && Boolean(lead.email), hasAddress: Boolean(lead.email) },
    history,
  };
}

// Who is on the phone right now: the app only sees an Ovira number ring, so it asks for the name.
async function ringingClient(user) {
  const call = await database().prepare(`SELECT calls.id, calls.leadId, calls.direction, leads.name FROM calls JOIN leads ON leads.id = calls.leadId
    WHERE calls.userId = ? AND calls.endedAt = '' AND calls.startedAt > ? ORDER BY calls.startedAt DESC LIMIT 1`)
    .get(user.id, new Date(Date.now() - 3 * 60000).toISOString());
  return call ? { id: call.id, clientId: call.leadId, name: hideContacts(call.name), direction: call.direction } : { id: "", clientId: "", name: "", direction: "" };
}

const policyVersion = "1";

// ---- Requests from the app (app/api/staff/[resource]/route.js) ----

export const appHandlers = {
  sync: { POST: (session, { data }) => appSync(session, data) },
  policy: {
    POST: async ({ user, device }) => {
      await database().prepare("UPDATE staff_devices SET policyUserId = ?, policyAt = ? WHERE id = ?").run(user.id, now(), device.id);
      await audit(user, "phone.policy", device.model, "accepted version " + policyVersion);
      return true;
    },
  },
  shift: { POST: async ({ user, device }, { data }) => {
    if (device.policyUserId !== user.id) throw new InputError("Read and accept the phone rules first.");
    await setShift(user, data.on === true, user);
    return true;
  } },
  client: { GET: async ({ user }, { query }) => { await needShift(user); return clientPage(user, String(query.id || "")); } },
  ringing: { GET: ({ user }) => ringingClient(user) },
  call: {
    POST: async ({ user }, { data, ip }) => {
      await needShift(user);
      if ((await callsWithoutResult(user)).length) throw new InputError("Save the result of your last call first.");
      const lead = await contactLead(user, data.leadId);
      const { id } = await startCall(user, { leadId: lead.id }, ip);
      return { id, name: hideContacts(lead.name) };
    },
  },
  result: {
    // Every call needs a result, a remark and, unless the client said no, a next date.
    POST: async ({ user }, { data }) => {
      requiredText(data, "note", 1000);
      if (data.outcome !== "Not interested" && !data.followUpAt) throw new InputError("Choose the next date and time.");
      if (data.followUpAt && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(data.followUpAt)) throw new InputError("Choose a valid next date and time.");
      if (data.outcome === "Not interested" && !lostReasons.includes(data.lostReason)) throw new InputError("Choose the reason.");
      const { leadId } = await setCallOutcome(user, data);
      return clientPage(user, leadId);
    },
  },
  whatsapp: { POST: async ({ user }, { data, ip }) => {
    await needShift(user);
    const { leadId } = await sendWhatsApp(user, { leadId: data.leadId, text: data.text, template: data.template === true }, ip);
    return clientPage(user, leadId);
  } },
  sms: { POST: async ({ user }, { data, ip }) => { await needShift(user); await sendSms(user, data, ip); return clientPage(user, data.leadId); } },
  mail: { POST: async ({ user }, { data, ip }) => { await needShift(user); await sendMail(user, data, ip); return clientPage(user, data.leadId); } },
};

// ---- Staff phones in the panel ----

export async function staffPhones(user) {
  if (!can(user, "users.manage")) throw new ForbiddenError();
  const devices = await database().prepare(`SELECT staff_devices.*, users.name AS personName, users.username AS personUsername FROM staff_devices
    LEFT JOIN users ON users.id = staff_devices.userId ORDER BY CASE staff_devices.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, staff_devices.createdAt DESC`).all();
  const people = await database().prepare(`SELECT id, name, username, role, workPhone FROM users WHERE active = 1 AND role IN ('owner', 'care_executive') ORDER BY name, username`).all();
  const since = istDayStart(istDay(Date.now() - 6 * 86400000));
  const shifts = await database().prepare("SELECT * FROM shifts WHERE startedAt >= ? OR endedAt = '' ORDER BY startedAt DESC LIMIT 500").all(since);
  const names = new Map(people.map(person => [person.id, person.name || person.username]));
  return {
    callingReady: callingReady(await readConfig()),
    devices: devices.map(device => ({
      id: device.id, model: device.model, appVersion: device.appVersion, ...deviceState(device), reportedLock: device.reportedLock,
      person: device.personName || device.personUsername || "", policyAt: device.policyAt, createdAt: device.createdAt, lastSeenAt: device.lastSeenAt,
    })),
    people: people.map(person => ({ id: person.id, name: person.name || person.username, role: person.role, hasWorkPhone: Boolean(person.workPhone),
      onShift: shifts.some(shift => shift.userId === person.id && !shift.endedAt) })),
    shifts: shifts.map(shift => ({ id: shift.id, name: names.get(shift.userId) || "Removed account", startedAt: shift.startedAt, startedBy: shift.startedBy,
      endedAt: shift.endedAt, endedBy: shift.endedBy })),
  };
}

export async function changeStaffPhone(user, data, ip = "") {
  if (!can(user, "users.manage")) throw new ForbiddenError();
  const action = String(data.action || "");
  if (action === "shift-start" || action === "shift-end") {
    const person = await database().prepare("SELECT id, username FROM users WHERE id = ? AND active = 1").get(requiredText(data, "userId", 36));
    if (!person) throw new InputError("Account not found.");
    await setShift(person, action === "shift-start", user);
    return staffPhones(user);
  }
  const device = await database().prepare("SELECT * FROM staff_devices WHERE id = ?").get(requiredText(data, "id", 36));
  if (!device) throw new InputError("Device not found.");
  const change = {
    approve: "status = 'approved'", block: "status = 'blocked'",
    lock: "locked = 1", unlock: "locked = 0",
    // Gives the phone back: the app removes its own control over the phone. Only the owner.
    release: "locked = 0, released = 1", keep: "released = 0, locked = 1",
  }[action];
  if (action === "remove") {
    if (device.status === "approved") throw new InputError("Block the device before removing it.");
    await database().prepare("DELETE FROM staff_devices WHERE id = ?").run(device.id);
  } else if (!change) throw new InputError("Unknown action.");
  else {
    // Letting a device in, and lifting the lock, is for the owner alone, whatever switches others have.
    if (["approve", "unlock", "release"].includes(action) && !isOwner(user)) throw new ForbiddenError();
    await database().prepare("UPDATE staff_devices SET " + change + " WHERE id = ?").run(device.id);
  }
  if (action === "block") await database().prepare("DELETE FROM sessions WHERE deviceId = ?").run(device.id);
  await audit(user, "phone." + action, device.model || device.id, "", ip);
  return staffPhones(user);
}
