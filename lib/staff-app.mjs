// The server side of "Ovira Work", the app on the locked company phones (android/ovira-work).
//
// - The same app also runs in a browser at /work (app/work), for any phone or tablet. Such a device
//   appears for approval only after someone signs in on it with the right password.
// - A phone introduces itself with a random secret it made on first start. It can do nothing until
//   the owner approves it in the panel, and blocking it there cuts it off on its next request.
// - Answers to the app never contain a client's phone number or email address, only the name.
//   tests/staff-app.test.mjs checks this for every answer. The exceptions are "dial" and "sms-take":
//   a fully locked company phone's own code gets the number of the call that was just started, or of
//   an SMS to send. It is not stored on the phone and no screen shows it.
// - Calls and SMS use the company phone's own SIM. WhatsApp and email go through the server.
import { createHash, randomUUID } from "node:crypto";
import { database } from "./database.mjs";
import { audit } from "./audit.mjs";
import { LoginError, currentUser, signIn, signOut, webAppSessionLifetime } from "./auth.mjs";
import { can, isOwner, phoneAppRoles } from "./roles.mjs";
import { closedLeadStatuses, dateTimeLabel, istDay, istDayStart, notInterestedReasons } from "./content.mjs";
import { addEvent, contactLead, updateLead } from "./leads.mjs";
import { hideContacts, refuseContacts } from "./privacy.mjs";
import { later } from "./notify.mjs";
import { callOutcomes, contactOptions, directCallEnded, directCaller, numberToDial, sendWhatsApp, setCallOutcome, startDirectCall } from "./telephony.mjs";
import { fetchMail, mailboxReady, receiveSms, sendMail, sendSms, smsSent, takeSms } from "./client-messages.mjs";
import { executiveDashboard } from "./executive-dashboard.mjs";
import { bookVisit, reportToBackend, saveRemark, visitMoment, visits } from "./bookings.mjs";
import { saveHistory } from "./browse-history.mjs";
import { changeMySpace, mySpace, openMyFile } from "./my-space.mjs";
import { publicSocials } from "./store.mjs";
import { locationSettings, saveLocations } from "./staff-locations.mjs";
import { receiveAudio, recordingSettings } from "./recordings.mjs";
import { listFiles, readFile } from "./field-files.mjs";
import { receiveFrame, watching } from "./screen-view.mjs";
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
    const { changes } = await database().prepare("INSERT OR IGNORE INTO shifts (id, userId, startedAt, startedBy) VALUES (?, ?, ?, ?)").run(randomUUID(), person.id, now(), by.username);
    if (changes) await audit(by, "shift.start", person.username);
  }
  if (!on && open) {
    await database().prepare("UPDATE shifts SET endedAt = ?, endedBy = ? WHERE userId = ? AND endedAt = ''").run(now(), by.username, person.id);
    await audit(by, "shift.end", person.username);
  }
}

// Asked again whenever the rules change.
export const policyVersion = "5";
const acceptedRules = ({ user, device }) => device.policyUserId === user.id && device.policyVersion === policyVersion;
function needRules(session) {
  if (!acceptedRules(session)) throw new InputError("Read and accept the phone rules first.");
}

async function needShift(user) {
  if (!await currentShift(user.id)) throw new InputError("Start your shift first.");
}

// The SIM is only used on a fully locked phone: only there does the app control the call screen,
// the call history and the messages.
// Why a button on the client's page is greyed out. Sent as simNote, which every installed app already shows.
function whyOff(sim, { call, whatsapp }, mailbox, lead) {
  return [
    !sim ? "Calls and SMS work only on your company phone." : !call.allowed && "Calls are not switched on for your account.",
    !whatsapp.allowed ? "WhatsApp is not switched on for your account." : !whatsapp.ready && "WhatsApp is not set up yet. Ask the owner.",
    !mailbox ? "Mail is not set up yet. Ask the owner." : !lead.email && "This client has no email address.",
  ].filter(Boolean).join(" ");
}
const usesSim = device => device.appVersion !== "web" && device.reportedLock === "full";
function needSim(device) {
  if (!usesSim(device)) throw new ForbiddenError();
}

// ---- What the app shows ----

// Finished calls that still need a result. A call the phone never reported on counts after 15 minutes.
async function callsWithoutResult(user) {
  const rows = await database().prepare(`SELECT calls.id, calls.leadId, calls.startedAt, calls.status, calls.direction, leads.name FROM calls
    JOIN leads ON leads.id = calls.leadId WHERE calls.userId = ? AND calls.outcome = '' AND calls.startedAt > ? AND leads.anonymized = 0
    AND leads.assignedTo = ? AND (calls.endedAt <> '' OR calls.startedAt < ?) AND (calls.direction = 'out' OR calls.status = 'completed')
    ORDER BY calls.startedAt DESC LIMIT 10`).all(user.id, new Date(Date.now() - 2 * 86400000).toISOString(), user.id, new Date(Date.now() - 15 * 60000).toISOString());
  return rows.map(row => ({ id: row.id, clientId: row.leadId, name: hideContacts(row.name), at: dateTimeLabel(row.startedAt), direction: row.direction }));
}

const listItem = (lead, talked, unread, missed, endOfToday) => ({
  id: lead.id, ref: lead.referralId, name: hideContacts(lead.name), city: hideContacts(lead.address), status: lead.status,
  followUpAt: lead.followUpAt, when: lead.followUpAt ? dateTimeLabel(lead.followUpAt) : "",
  due: Boolean(lead.followUpAt && lead.followUpAt < endOfToday), overdue: Boolean(lead.followUpAt && lead.followUpAt < now()),
  waitingSince: (lead.assignedAt ? talked.has(lead.id) : lead.firstContactAt) ? "" : lead.assignedAt || lead.createdAt, unread: unread.has(lead.id), missed: missed.has(lead.id),
});

// Everything the home screen needs in one answer. The app asks every 30 seconds while it is open or a shift is on.
export async function appSync({ user, device }, data = {}) {
  await database().prepare("UPDATE staff_devices SET reportedLock = ?, lastSeenAt = ? WHERE id = ?")
    .run(lockWord(data.lock, device.reportedLock), now(), device.id);
  const shift = await currentShift(user.id);
  const sim = usesSim({ ...device, reportedLock: lockWord(data.lock, device.reportedLock) });
  // Recording needs the owner's switch and this person's own yes on this phone.
  const wanted = sim ? await recordingSettings() : { calls: false, shift: false };
  const recording = { calls: wanted.calls, shift: wanted.shift, agreed: device.micUserId === user.id };
  // Company phones only, also outside a shift.
  // Never from a device that was given back.
  const location = { on: device.appVersion !== "web" && !Number(device.released) && (await locationSettings()).on, agreed: device.locationUserId === user.id };
  const base = {
    user: { name: user.name || user.username, role: user.role }, phone: { ...deviceState(device), sim }, recording, location,
    watch: await watching({ ...device, userId: user.id, reportedLock: lockWord(data.lock, device.reportedLock) }, policyVersion),
    shift: { on: Boolean(shift), since: shift?.startedAt || "" }, policyAccepted: acceptedRules({ user, device }),
    outcomes: callOutcomes, reasons: notInterestedReasons,
  };
  if (!base.policyAccepted) return { ...base, clients: [], newClients: [], results: [], doneToday: 0 };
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
  // Clients who rang and were not answered, until someone calls them or they get through.
  const missedCalls = await database().prepare(`SELECT leadId FROM calls WHERE leadId IN (SELECT id FROM leads WHERE assignedTo = ? AND anonymized = 0)
    GROUP BY leadId HAVING MAX(CASE WHEN direction = 'in' AND endedAt <> '' AND status <> 'completed' THEN startedAt ELSE '' END)
      > MAX(CASE WHEN direction = 'out' OR status = 'completed' THEN startedAt ELSE '' END)`).all(user.id);
  const missed = new Set(missedCalls.map(row => row.leadId));
  // The office already spoke to the client, so "new" means: not yet contacted by this person.
  const contacted = await database().prepare(`SELECT DISTINCT leads.id FROM leads JOIN lead_events ON lead_events.leadId = leads.id
    WHERE leads.assignedTo = ? AND leads.anonymized = 0 AND lead_events.userId = ? AND lead_events.at >= leads.assignedAt AND lead_events.kind IN ('call', 'whatsapp', 'sms', 'email')`).all(user.id, user.id);
  const talked = new Set(contacted.map(row => row.id));
  const clients = leads.map(lead => listItem(lead, talked, unread, missed, endOfToday));
  const done = await database().prepare(`SELECT COUNT(DISTINCT leadId) AS count FROM lead_events
    WHERE userId = ? AND at >= ? AND kind IN ('call', 'whatsapp', 'sms', 'email')`).get(user.id, startToday);
  return {
    ...base, clients: [...clients.filter(item => item.waitingSince), ...clients.filter(item => !item.waitingSince)],
    // Announced at the start of the next shift, not in the middle of the night.
    newClients: !shift ? [] : leads.filter(lead => lead.assignedAt && !lead.assignSeenAt).map(lead => ({ id: lead.id, name: hideContacts(lead.name) })),
    results: await callsWithoutResult(user), doneToday: Number(done.count),
  };
}

async function clientPage({ user, device }, id) {
  const lead = await contactLead(user, id);
  if (lead.assignedTo === user.id && !lead.assignSeenAt) {
    await database().prepare("UPDATE leads SET assignSeenAt = ? WHERE id = ?").run(now(), lead.id);
  }
  const options = await contactOptions(user, lead.id);
  const sim = usesSim(device);
  const notes = await database().prepare(`SELECT id, at, username, kind, text FROM lead_events WHERE leadId = ? AND (kind IN ('note', 'change') OR text LIKE 'Call result:%')
    ORDER BY at DESC LIMIT 40`).all(lead.id);
  const history = [
    ...options.calls.map(call => ({ kind: "call", mine: call.direction === "out", who: call.direction === "in" ? "Client called" : call.username,
      text: [call.status === "no-answer" ? "not answered" : call.status, call.durationSec ? Math.floor(call.durationSec / 60) + " min " + call.durationSec % 60 + " s" : "", call.outcome].filter(Boolean).join(", "), at: call.startedAt })),
    ...options.messages.map(item => ({ kind: "whatsapp", mine: item.direction === "out", who: item.direction === "in" ? "Client" : item.username, text: item.body, status: item.status, at: item.at })),
    ...options.written.map(item => ({ kind: item.channel, mine: item.direction === "out", who: item.direction === "in" ? "Client" : item.username, subject: item.subject, text: item.body, status: item.status, at: item.at })),
    ...notes.map(item => ({ kind: "note", mine: true, who: item.username, text: item.text, at: item.at })),
  ].sort((a, b) => a.at < b.at ? 1 : -1).slice(0, 150)
    .map(item => ({ ...item, subject: hideContacts(item.subject || ""), text: hideContacts(item.text), status: item.status || "", when: dateTimeLabel(item.at) }));
  return {
    id: lead.id, ref: lead.referralId, name: hideContacts(lead.name), city: hideContacts(lead.address), status: lead.status, appointment: lead.appointmentStatus,
    prefers: lead.contact, preferred: [lead.preferredDate, lead.preferredTime].filter(Boolean).join(", "), message: hideContacts(lead.message),
    followUp: lead.followUpAt ? dateTimeLabel(lead.followUpAt) : "", closed: closedLeadStatuses.includes(lead.status),
    call: options.call.allowed && sim, simNote: whyOff(sim, options, await mailboxReady(user.id), lead),
    whatsapp: { on: options.whatsapp.allowed && options.whatsapp.ready, canType: options.whatsapp.windowOpen, template: Boolean(options.whatsapp.templateName) },
    sms: { on: can(user, "sms.send") && sim },
    mail: { on: can(user, "mail.send") && await mailboxReady(user.id) && Boolean(lead.email), hasAddress: Boolean(lead.email) },
    history,
  };
}

const taskList = space => ({ today: space.today, items: space.items.map(({ id, kind, title, done, day, made, when, due, by, mine }) => ({ id, kind, title, done, day: day || made, when, due, from: mine ? "" : by })) });

// ---- Requests from the app (app/api/staff/[resource]/route.js) ----

export const appHandlers = {
  sync: { POST: (session, { data }) => appSync(session, data) },
  policy: {
    POST: async ({ user, device }) => {
      await database().prepare("UPDATE staff_devices SET policyUserId = ?, policyVersion = ?, policyAt = ? WHERE id = ?").run(user.id, policyVersion, now(), device.id);
      await audit(user, "phone.policy", device.model, "accepted version " + policyVersion);
      return true;
    },
  },
  shift: { POST: async ({ user, device }, { data }) => {
    needRules({ user, device });
    await setShift(user, data.on === true, user);
    return true;
  } },
  // Assigned clients, remarks and the dashboard are there at any time. Calling and writing need a shift.
  client: { GET: async (session, { query }) => { needRules(session); return clientPage(session, String(query.id || "")); } },
  overview: { GET: session => { needRules(session); return executiveDashboard(session.user); } },
  // Ovira Remarks, the calendar, Today's Task, My Ovira and Ovira Office.
  remarks: { POST: async (session, { data }) => {
    needRules(session);
    await saveRemark(session.user, data);
    return clientPage(session, data.leadId);
  } },
  visits: { GET: session => { needRules(session); return visits(session.user); } },
  tasks: {
    GET: async session => { needRules(session); return taskList(await mySpace(session.user)); },
    POST: async (session, { data }) => {
      needRules(session);
      if (!["add", "done"].includes(data.action)) throw new InputError("Unknown action.");
      return taskList(await changeMySpace(session.user, { action: data.action, id: data.id, done: data.done, kind: data.kind, title: data.title, due: data.due }));
    },
  },
  socials: { GET: async session => { needRules(session); return publicSocials(); } },
  office: { GET: async (session, { query }) => {
    needRules(session);
    if (query.id) {
      const file = await openMyFile(session.user, query.id);
      return { id: file.id, name: file.name, kind: file.kind, paragraphs: file.paragraphs, slides: file.slides, rows: file.rows };
    }
    return (await mySpace(session.user)).files.filter(file => file.kind !== "gallery");
  } },
  history: { POST: ({ user, device }, { data }) => {
    if (device.appVersion === "web") throw new InputError("Unknown action.");
    return saveHistory(user.id, device.id, data.pages);
  } },
  files: { GET: session => { needRules(session); return listFiles(); } },
  file: { GET: (session, { query }) => { needRules(session); return readFile(String(query.id || "")); } },
  // Binary: one picture of the screen, only while the owner is looking (lib/screen-view.mjs).
  screen: { binary: true, POST: ({ device }, { bytes }) => receiveFrame(device, bytes, policyVersion) },
  remark: { POST: async (session, { data }) => {
    needRules(session);
    const lead = await contactLead(session.user, data.leadId), text = requiredText(data, "text", 1000);
    refuseContacts(session.user, text);
    await addEvent(session.user, lead.id, "note", text);
    return clientPage(session, lead.id);
  } },
  "deal-closed": { POST: async (session, { data }) => {
    needRules(session);
    const { user } = session, lead = await contactLead(user, data.leadId), text = requiredText(data, "text", 1000);
    refuseContacts(user, text);
    if (closedLeadStatuses.includes(lead.status)) throw new InputError("This client is already closed.");
    await updateLead(user, { id: lead.id, updatedAt: lead.updatedAt, status: "Closed", lostReason: "Deal closed", followUpAt: "" });
    await addEvent(user, lead.id, "note", "Deal closed. " + text);
    await reportToBackend(user, lead.id);
    return clientPage(session, lead.id);
  } },
  // The person's one-time yes to location at sign-in. There is no stop from the phone; the owner's
  // switch is the only way to turn it off.
  gps: { POST: async ({ user, device }, { data }) => {
    if (data.action !== "agree" || device.appVersion === "web") throw new InputError("Unknown action.");
    if (!(await locationSettings()).on) throw new InputError("Location is switched off by the owner.");
    await database().prepare("UPDATE staff_devices SET locationUserId = ? WHERE id = ?").run(user.id, device.id);
    await audit(user, "phone.location", device.model, "agreed to location");
    return true;
  } },
  location: { POST: (session, { data }) => saveLocations(session, data) },
  call: {
    POST: async ({ user, device }, { data, ip }) => {
      await needShift(user);
      if ((await callsWithoutResult(user)).length) throw new InputError("Save the result of your last call first.");
      if (!usesSim(device)) throw new InputError("Calls work only on your company phone.");
      const lead = await contactLead(user, data.leadId);
      return { ...await startDirectCall(user, { leadId: lead.id }, ip), name: hideContacts(lead.name) };
    },
  },
  // Only the phone's own code asks for these, never the app's screens.
  dial: { POST: async ({ user, device }, { data }) => { needSim(device); await needShift(user); return { number: await numberToDial(user, data.id) }; } },
  // Clients can ring at any time, so these two also work outside a shift.
  caller: { POST: async ({ user, device }, { data }) => {
    needSim(device);
    const caller = await directCaller(user, data.number);
    return { ...caller, name: hideContacts(caller.name) };
  } },
  "sms-take": { POST: ({ user, device }) => { needSim(device); return takeSms(user); } },
  "sms-sent": { POST: ({ user }, { data }) => smsSent(user, data) },
  "sms-in": { POST: ({ user, device }, { data }) => { needSim(device); return receiveSms(user, data); } },
  // Binary: one piece of a recording (see route.js).
  audio: { binary: true, POST: ({ user, device }, { query, bytes }) => {
    if (device.appVersion === "web" || device.micUserId !== user.id) throw new InputError("This phone has no agreement to record.");
    return receiveAudio(user, query, bytes);
  } },
  // The person's one-time yes to recording at sign-in, and a note that they told a client at a visit.
  // There is no pause or stop from the phone; the owner's switch is the only way to turn it off.
  mic: { POST: async ({ user, device }, { data }) => {
    const action = String(data.action || "");
    if (action === "agree") {
      await database().prepare("UPDATE staff_devices SET micUserId = ? WHERE id = ?").run(user.id, device.id);
      await audit(user, "phone.mic", device.model, "agreed to recording");
    } else if (action === "told") {
      const lead = await contactLead(user, data.leadId);
      await addEvent(user, lead.id, "note", "Told the client that the visit is recorded.");
    } else throw new InputError("Unknown action.");
    return true;
  } },
  "call-ended": { POST: async ({ user }, { data }) => { await directCallEnded(user, data); return true; } },
  result: {
    // Every call needs a result, a remark and, unless the client said no, a next date.
    POST: async (session, { data }) => {
      requiredText(data, "note", 1000);
      if (data.outcome !== "Not interested" && !data.followUpAt) throw new InputError("Choose the next date and time.");
      if (data.followUpAt && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(data.followUpAt)) throw new InputError("Choose a valid next date and time.");
      if (data.outcome === "Not interested" && !notInterestedReasons.includes(data.lostReason)) throw new InputError("Choose the reason.");
      // A booked visit needs a time that can be a visit, before anything is saved.
      if (data.outcome === "Booked") visitMoment(data.followUpAt);
      const { leadId } = await setCallOutcome(session.user, data);
      if (data.outcome === "Booked") await bookVisit(session.user, leadId, { at: data.followUpAt });
      // Nobody to check with the client when the client did not answer.
      if (data.outcome !== "No answer") await reportToBackend(session.user, leadId);
      return clientPage(session, leadId);
    },
  },
  whatsapp: { POST: async (session, { data, ip }) => {
    const { user } = session;
    await needShift(user);
    const { leadId } = await sendWhatsApp(user, { leadId: data.leadId, text: data.text, template: data.template === true }, ip);
    return clientPage(session, leadId);
  } },
  sms: { POST: async (session, { data, ip }) => { await needShift(session.user); await sendSms(session.user, data, ip); return clientPage(session, data.leadId); } },
  mail: { POST: async (session, { data, ip }) => { await needShift(session.user); await sendMail(session.user, data, ip); return clientPage(session, data.leadId); } },
};

// ---- Staff phones in the panel ----

export async function staffPhones(user) {
  if (!can(user, "users.manage")) throw new ForbiddenError();
  const devices = await database().prepare(`SELECT staff_devices.*, users.name AS personName, users.username AS personUsername FROM staff_devices
    LEFT JOIN users ON users.id = staff_devices.userId ORDER BY CASE staff_devices.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, staff_devices.createdAt DESC`).all();
  const people = await database().prepare(`SELECT id, name, username, role, workPhone FROM users WHERE active = 1 AND role IN ('owner', 'care_executive') ORDER BY name, username`).all();
  const since = istDayStart(istDay(Date.now() - 6 * 86400000));
  const shifts = await database().prepare("SELECT * FROM shifts WHERE startedAt >= ? OR endedAt = '' ORDER BY startedAt DESC LIMIT 500").all(since);
  const audio = new Map((await database().prepare("SELECT shiftId, COUNT(*) AS files FROM shift_audio WHERE path <> '' GROUP BY shiftId").all()).map(row => [row.shiftId, row.files]));
  const names = new Map(people.map(person => [person.id, person.name || person.username]));
  return {
    devices: devices.map(device => ({
      id: device.id, model: device.model, appVersion: device.appVersion, ...deviceState(device), reportedLock: device.reportedLock,
      person: device.personName || device.personUsername || "", policyAt: device.policyAt, createdAt: device.createdAt, lastSeenAt: device.lastSeenAt,
    })),
    people: people.map(person => ({ id: person.id, name: person.name || person.username, role: person.role, hasWorkPhone: Boolean(person.workPhone),
      onShift: shifts.some(shift => shift.userId === person.id && !shift.endedAt) })),
    shifts: shifts.map(shift => ({ id: shift.id, name: names.get(shift.userId) || "Removed account", startedAt: shift.startedAt, startedBy: shift.startedBy,
      audio: Number(audio.get(shift.id) || 0),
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
