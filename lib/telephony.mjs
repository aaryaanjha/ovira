// Calls and WhatsApp with clients.
//
// - Care executives' locked company phones call and are called on their own SIM, with no calling
//   provider in between. The app gets a client's number for one call at a time and never shows it.
// - The office team sees numbers and calls from an ordinary phone.
// - WhatsApp: each person writes from their own WhatsApp Business number (Cloud API), or the office's
//   if they have none, and reads inside the panel or the app. Replies arrive at /api/whatsapp/webhook.
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { database, phoneKey } from "./database.mjs";
import { audit } from "./audit.mjs";
import { can } from "./roles.mjs";
import { mailboxFor, mailReady, whatsappFor } from "./channels.mjs";
import { addEvent, contactLead, updateLead } from "./leads.mjs";
import { hideContactsFor, refuseContacts } from "./privacy.mjs";
import { storedRecording } from "./recordings.mjs";
import { siteOrigin } from "./seo.mjs";
import { ForbiddenError, InputError, optionalText, requiredText } from "./validation.mjs";
import { istDay } from "./content.mjs";

const now = () => new Date().toISOString();

// India numbers are often typed without the country code; providers want E.164 (+919876543210).
export function toE164(phone) {
  let digits = String(phone || "").replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  if (digits.length === 10) digits = "91" + digits;
  return digits.length >= 11 && digits.length <= 15 ? "+" + digits : "";
}

const validNumber = text => /^\+?[\d ().-]+$/.test(text) && /^\d{10,15}$/.test(text.replace(/\D/g, ""));

// The same text always gives the same UUID-like ID.
export const idFrom = text => createHash("sha256").update(text).digest("hex").replace(/^(.{8})(.{4})(.{4})(.{4})(.{12}).*$/, "$1-$2-$3-$4-$5");

// ---- Settings (owner or anyone with "Settings") ----

const blankConfig = {
  whatsapp: { displayNumber: "", phoneNumberId: "", accessToken: "", appSecret: "", templateName: "", templateLanguage: "en", templateParams: "name", graphVersion: "v23.0" },
  whatsappVerifyToken: "",
};
const secretFields = ["accessToken", "appSecret"];

export async function readConfig() {
  const row = await database().prepare("SELECT value FROM settings WHERE key = 'telephony'").get();
  let saved = {};
  try { saved = row ? JSON.parse(row.value) : {}; } catch { saved = {}; }
  const config = { whatsappVerifyToken: saved.whatsappVerifyToken || "", whatsapp: { ...blankConfig.whatsapp, ...(saved.whatsapp || {}) } };
  if (!config.whatsappVerifyToken) {
    // Generated once, so it can be pasted into Meta and stays valid.
    config.whatsappVerifyToken = randomBytes(18).toString("base64url");
    await writeConfig(config);
  }
  return config;
}

async function writeConfig(config) {
  const value = JSON.stringify(config);
  await database().prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('telephony', ?)").run(value);
  await database().prepare("UPDATE settings SET value = ? WHERE key = 'telephony'").run(value);
}

export const whatsappReady = config => Boolean(config.whatsapp.phoneNumberId && config.whatsapp.accessToken);
const hint = value => value ? "saved, ends in " + String(value).slice(-4) : "";

export async function telephonySettings(user) {
  if (!can(user, "settings.manage")) throw new ForbiddenError();
  const config = await readConfig();
  return {
    whatsapp: Object.fromEntries(Object.entries(config.whatsapp).map(([key, value]) => secretFields.includes(key) ? [key, hint(value)] : [key, value])),
    whatsappReady: whatsappReady(config),
    webhooks: { whatsapp: siteOrigin.replace(/\/+$/, "") + "/api/whatsapp/webhook", whatsappVerifyToken: config.whatsappVerifyToken },
  };
}

export async function saveTelephonySettings(user, data) {
  if (!can(user, "settings.manage")) throw new ForbiddenError();
  const config = await readConfig();
  const changed = [];
  const text = (source, key, max) => optionalText({ [key]: typeof source?.[key] === "string" ? source[key] : "" }, key, max);
  if (data.whatsapp) {
    const next = { ...config.whatsapp };
    next.displayNumber = text(data.whatsapp, "displayNumber", 40);
    if (next.displayNumber && !validNumber(next.displayNumber)) throw new InputError("Enter the WhatsApp Business number with its country code.");
    next.phoneNumberId = text(data.whatsapp, "phoneNumberId", 40).replace(/\D/g, "");
    for (const key of ["accessToken", "appSecret"]) {
      const value = text(data.whatsapp, key, 600);
      if (value) next[key] = value;
    }
    if (data.whatsapp.clearSecrets === true) { next.accessToken = ""; next.appSecret = ""; }
    next.templateName = text(data.whatsapp, "templateName", 120).replace(/[^a-z0-9_]/gi, "").toLowerCase();
    next.templateLanguage = text(data.whatsapp, "templateLanguage", 10).replace(/[^a-zA-Z_]/g, "") || "en";
    next.templateParams = ["none", "name", "name_ref"].includes(data.whatsapp.templateParams) ? data.whatsapp.templateParams : "name";
    next.graphVersion = /^v\d{1,2}\.\d$/.test(data.whatsapp.graphVersion || "") ? data.whatsapp.graphVersion : config.whatsapp.graphVersion;
    config.whatsapp = next;
    changed.push("WhatsApp");
  }
  await writeConfig(config);
  await audit(user, "settings.update", "telephony", changed.join(", "));
  return telephonySettings(user);
}

// The number clients see and can call back: the SIM in the person's company phone.
export async function clientFacingNumber(userId) {
  return toE164((await database().prepare("SELECT workPhone FROM users WHERE id = ?").get(userId))?.workPhone || "");
}

// ---- What the panel shows on one lead ----

export async function contactOptions(user, leadId) {
  const lead = await contactLead(user, leadId);
  const config = await whatsappFor(user.id, await readConfig());
  const mail = await mailboxFor(user.id);
  const calls = await database().prepare(`SELECT id, userId, username, direction, status, durationSec, recordingPath, outcome, startedAt, endedAt
    FROM calls WHERE leadId = ? ORDER BY startedAt DESC LIMIT 50`).all(lead.id);
  const hearAll = can(user, "calls.recordingsAll"), hearOwn = can(user, "calls.recordingsOwn");
  const chatAllowed = lead.assignedTo === user.id || lead.partnerId === user.id || can(user, "whatsapp.readAll");
  const messages = chatAllowed ? await database().prepare(`SELECT id, username, direction, templateName, body, status, at
    FROM whatsapp_messages WHERE leadId = ? ORDER BY at ASC LIMIT 200`).all(lead.id) : [];
  // WhatsApp opens free typing only for the number the client wrote to.
  const lastInbound = await database().prepare("SELECT at FROM whatsapp_messages WHERE leadId = ? AND direction = 'in' AND numberId IN (?, '') ORDER BY at DESC LIMIT 1")
    .get(lead.id, config.whatsapp.phoneNumberId);
  const windowOpen = Boolean(lastInbound && Date.now() - Date.parse(lastInbound.at) < 24 * 3600000);
  for (const message of messages) message.body = hideContactsFor(user, message.body);
  const written = chatAllowed ? await database().prepare(`SELECT id, username, channel, direction, subject, body, status, at
    FROM client_messages WHERE leadId = ? ORDER BY at ASC LIMIT 200`).all(lead.id) : [];
  for (const message of written) {
    message.subject = hideContactsFor(user, message.subject);
    message.body = hideContactsFor(user, message.body);
  }
  return {
    leadId: lead.id,
    call: { allowed: can(user, "calls.make") },
    whatsapp: {
      allowed: can(user, "whatsapp.send"), ready: whatsappReady(config), displayNumber: config.whatsapp.displayNumber,
      canRead: chatAllowed, windowOpen, templateName: config.whatsapp.templateName,
    },
    mail: { allowed: can(user, "mail.send") && Boolean(lead.email), ready: mailReady(mail), address: mail.address },
    calls: calls.map(call => ({
      ...call, recordingPath: undefined,
      canDeleteRecording: Boolean(call.recordingPath) && can(user, "calls.recordingsDelete"),
      hasRecording: Boolean(call.recordingPath) && (hearAll || (hearOwn && call.userId === user.id)),
    })),
    messages, written,
  };
}

// What the person heard on the call. Moves the lead along the usual pipeline.
export const callOutcomes = ["Interested", "Call back", "Booked", "Not interested", "No answer"];

export async function setCallOutcome(user, data) {
  const call = await database().prepare("SELECT * FROM calls WHERE id = ?").get(requiredText(data, "id", 36));
  if (!call) throw new InputError("Call not found.");
  const lead = await contactLead(user, call.leadId);
  if (call.userId !== user.id && !can(user, "leads.viewAll")) throw new ForbiddenError();
  const outcome = requiredText(data, "outcome", 30);
  if (!callOutcomes.includes(outcome)) throw new InputError("Choose what happened on the call.");
  const note = optionalText(data, "note", 1000);
  // Partners only report through their own updates; staff move the lead's status.
  if (can(user, "leads.viewAll") || can(user, "leads.viewAssigned")) {
    const tomorrow = istDay(Date.now() + 86400000) + "T10:00";
    const change = {
      Interested: { status: "Contacted" },
      "Call back": { status: "Follow-up Required", followUpAt: tomorrow },
      Booked: { status: "Appointment Booked", appointmentStatus: "Confirmed" },
      "Not interested": { status: "Not Interested", lostReason: data.lostReason || "Not ready yet" },
      "No answer": { followUpAt: tomorrow, status: lead.status === "New" ? "Follow-up Required" : undefined },
    }[outcome];
    if (data.followUpAt && outcome !== "Not interested") change.followUpAt = String(data.followUpAt);
    // First the client's record. If that is refused, the call keeps waiting for its result, so nothing gets lost.
    await updateLead(user, { id: lead.id, updatedAt: lead.updatedAt, ...change });
  }
  await database().prepare("UPDATE calls SET outcome = ? WHERE id = ?").run(outcome, call.id);
  await addEvent(user, lead.id, "call", "Call result: " + outcome + (note ? ". " + note : ""));
  return contactOptions(user, lead.id);
}

export const tokenMatches = (given, expected) => {
  const a = Buffer.from(String(given || "")), b = Buffer.from(String(expected || ""));
  return Boolean(expected) && a.length === b.length && timingSafeEqual(a, b);
};

async function finishCall(call, { status, duration }) {
  // The phone may report the end twice at the same moment: only the first one counts.
  const { changes } = await database().prepare("UPDATE calls SET status = ?, durationSec = ?, endedAt = ? WHERE id = ? AND endedAt = ''").run(status, duration, now(), call.id);
  if (!changes) return;
  const words = { completed: "connected", busy: "busy", "no-answer": "not answered", failed: "failed" }[status] || status;
  await addEvent({ id: call.userId, username: call.username || "Calling" }, call.leadId, "call",
    (call.direction === "in" ? "Client called: " : "Call ") + words + (duration ? ", " + Math.floor(duration / 60) + " min " + (duration % 60) + " s" : "") + ".");
}

// ---- Calls on a locked company phone's own SIM ----

export async function startDirectCall(user, data, ip = "") {
  if (!can(user, "calls.make")) throw new ForbiddenError();
  const lead = await contactLead(user, data.leadId);
  if (!toE164(lead.phone)) throw new InputError("This client's phone number is not valid.");
  const id = randomUUID();
  await database().prepare(`INSERT INTO calls (id, leadId, userId, username, direction, providerCallId, virtualNumber, status, startedAt)
    VALUES (?, ?, ?, ?, 'out', ?, '', 'ringing', ?)`).run(id, lead.id, user.id, user.username, "sim:" + id, now());
  await addEvent(user, lead.id, "call", "Call started from the company phone.");
  if (!lead.firstContactAt) await database().prepare("UPDATE leads SET firstContactAt = ? WHERE id = ?").run(now(), lead.id);
  await audit(user, "call.start", lead.referralId, "company phone", ip);
  return { id };
}

// The number for a call that was just started, handed to the phone's own code once. The screens of
// the app cannot ask for it (MainActivity.RESOURCES).
export async function numberToDial(user, id) {
  const call = await database().prepare("SELECT * FROM calls WHERE id = ? AND userId = ?").get(requiredText({ id }, "id", 36), user.id);
  if (!call || call.providerCallId !== "sim:" + call.id || call.endedAt || Date.parse(call.startedAt) < Date.now() - 60000) throw new InputError("This call has ended. Press Call again.");
  const lead = await contactLead(user, call.leadId);
  const { changes } = await database().prepare("UPDATE calls SET providerCallId = ? WHERE id = ? AND providerCallId = ?").run("sim:dialled:" + call.id, call.id, "sim:" + call.id);
  if (!changes) throw new InputError("This call has ended. Press Call again.");
  return toE164(lead.phone);
}

// A call rings on the company phone. The answer is a name for the person's own client, else nothing.
export async function directCaller(user, number) {
  const key = phoneKey(String(number || ""));
  const find = extra => database().prepare("SELECT id, name, assignedTo FROM leads WHERE phoneKey = ? AND anonymized = 0" + extra + " ORDER BY createdAt DESC LIMIT 1");
  const lead = key.length !== 10 ? null : await find(" AND assignedTo = ?").get(key, user.id) || await find("").get(key);
  // A colleague, such as the backend team calling with a question.
  const colleague = !lead && key.length === 10 && (await database().prepare("SELECT name, username, workPhone FROM users WHERE active = 1 AND workPhone <> ''").all())
    .find(person => phoneKey(person.workPhone) === key);
  if (colleague) return { id: "", clientId: "", name: "Ovira: " + (colleague.name || colleague.username) };
  if (!lead) {
    // Could be a new client. The phone only says "Unknown", so the owner finds the number in the activity log.
    if (key.length === 10) await audit(user, "call.unknown", toE164(number), "called the company phone");
    return { id: "", clientId: "", name: "" };
  }
  const id = randomUUID();
  await database().prepare(`INSERT INTO calls (id, leadId, userId, username, direction, providerCallId, virtualNumber, status, startedAt)
    VALUES (?, ?, ?, ?, 'in', ?, '', 'ringing', ?)`).run(id, lead.id, user.id, user.username, "sim:in:" + id, now());
  const own = lead.assignedTo === user.id;
  return { id, clientId: own ? lead.id : "", name: own ? lead.name : "" };
}

export async function directCallEnded(user, data) {
  const call = await database().prepare("SELECT * FROM calls WHERE id = ? AND userId = ?").get(requiredText(data, "id", 36), user.id);
  if (!call || !call.providerCallId.startsWith("sim:")) throw new InputError("Call not found.");
  if (call.endedAt) return;
  const duration = Math.max(0, Math.min(86400, Number.parseInt(data.seconds, 10) || 0));
  await finishCall(call, { status: ["completed", "busy", "no-answer", "failed"].includes(data.status) ? data.status : "failed", duration });
}

// Streams a call recording to someone allowed to hear it, so its storage address never reaches a browser.
export async function recordingFor(user, callId, ip = "") {
  const call = await database().prepare("SELECT * FROM calls WHERE id = ?").get(requiredText({ id: callId }, "id", 36));
  if (!call?.recordingPath) throw new InputError("No recording for this call.");
  await contactLead(user, call.leadId);
  if (!(can(user, "calls.recordingsAll") || (can(user, "calls.recordingsOwn") && call.userId === user.id))) throw new ForbiddenError();
  const response = await storedRecording(call.recordingPath);
  if (!response.ok || !response.body) throw new InputError("The recording could not be loaded.");
  await audit(user, "call.recording", call.id, "", ip);
  return response;
}

// ---- WhatsApp (chats inside the panel) ----

export async function sendToMeta(config, body) {
  const { graphVersion, phoneNumberId, accessToken } = config.whatsapp;
  const response = await fetch("https://graph.facebook.com/" + graphVersion + "/" + phoneNumberId + "/messages", {
    method: "POST", body: JSON.stringify({ messaging_product: "whatsapp", ...body }),
    headers: { Authorization: "Bearer " + accessToken, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(10000),
  }).catch(() => null);
  if (!response) throw new InputError("Could not reach WhatsApp. Try again in a minute.");
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    console.error("WhatsApp send failed (" + response.status + ", code " + (result?.error?.code || "?") + ").");
    if (result?.error?.code === 131047) throw new InputError("More than 24 hours since the patient last wrote. Send the approved template instead.");
    throw new InputError("WhatsApp refused the message (" + response.status + "). Check the WhatsApp settings and template.");
  }
  return String(result?.messages?.[0]?.id || "").slice(0, 200);
}

export async function sendWhatsApp(user, data, ip = "") {
  if (!can(user, "whatsapp.send")) throw new ForbiddenError();
  const lead = await contactLead(user, data.leadId);
  const config = await whatsappFor(user.id, await readConfig());
  if (!whatsappReady(config)) throw new InputError("WhatsApp is not set up yet. The owner adds this person's WhatsApp number under Staff.");
  const to = toE164(lead.phone).slice(1);
  if (!to) throw new InputError("This enquiry's phone number is not valid.");
  const useTemplate = data.template === true;
  let body, record;
  if (useTemplate) {
    const { templateName, templateLanguage, templateParams } = config.whatsapp;
    if (!templateName) throw new InputError("No WhatsApp template is saved. The owner adds an approved template name in Settings.");
    const values = templateParams === "none" ? [] : templateParams === "name_ref"
      ? [String(lead.name).split(/\s+/)[0], lead.referralId] : [String(lead.name).split(/\s+/)[0]];
    body = { to, type: "template", template: { name: templateName, language: { code: templateLanguage },
      ...(values.length ? { components: [{ type: "body", parameters: values.map(text => ({ type: "text", text })) }] } : {}) } };
    record = { templateName, body: "Template: " + templateName };
  } else {
    const text = requiredText(data, "text", 2000);
    refuseContacts(user, text);
    body = { to, type: "text", text: { body: text, preview_url: false } };
    record = { templateName: "", body: text };
  }
  const waMessageId = await sendToMeta(config, body);
  await database().prepare(`INSERT INTO whatsapp_messages (id, leadId, userId, username, direction, templateName, body, waMessageId, numberId, status, at)
    VALUES (?, ?, ?, ?, 'out', ?, ?, ?, ?, 'sent', ?)`).run(randomUUID(), lead.id, user.id, user.username, record.templateName, record.body, waMessageId, config.whatsapp.phoneNumberId, now());
  await addEvent(user, lead.id, "whatsapp", useTemplate ? "WhatsApp template sent." : "WhatsApp message sent.");
  if (!lead.firstContactAt) await database().prepare("UPDATE leads SET firstContactAt = ? WHERE id = ?").run(now(), lead.id);
  await audit(user, "whatsapp.send", lead.referralId, useTemplate ? "template" : "text", ip);
  return contactOptions(user, lead.id);
}

export async function whatsappVerify(query) {
  const config = await readConfig();
  return query["hub.mode"] === "subscribe" && tokenMatches(query["hub.verify_token"], config.whatsappVerifyToken)
    ? String(query["hub.challenge"] || "") : null;
}

// Meta signs each delivery with the app secret (X-Hub-Signature-256).
export async function whatsappWebhook(rawBody, signature) {
  const config = await readConfig();
  if (!config.whatsapp.appSecret) return false;
  const expected = "sha256=" + createHmac("sha256", config.whatsapp.appSecret).update(rawBody).digest("hex");
  if (!tokenMatches(signature, expected)) return false;
  let payload;
  try { payload = JSON.parse(rawBody.toString("utf8")); } catch { return true; }
  const list = value => Array.isArray(value) ? value.filter(item => item && typeof item === "object") : [];
  for (const entry of list(payload?.entry)) {
    for (const change of list(entry.changes)) {
      const value = change.value || {};
      for (const status of list(value.statuses)) {
        if (["sent", "delivered", "read", "failed"].includes(status.status)) {
          await database().prepare("UPDATE whatsapp_messages SET status = ? WHERE waMessageId = ?").run(status.status, String(status.id || "").slice(0, 200));
        }
      }
      for (const message of list(value.messages)) {
        const key = phoneKey(message.from);
        if (key.length !== 10) continue;
        const lead = await database().prepare("SELECT id, assignedTo FROM leads WHERE phoneKey = ? AND anonymized = 0 ORDER BY createdAt DESC LIMIT 1").get(key);
        if (!lead) continue;
        const waMessageId = String(message.id || "").slice(0, 200);
        if (waMessageId && await database().prepare("SELECT 1 AS seen FROM whatsapp_messages WHERE waMessageId = ?").get(waMessageId)) continue;
        const text = message.type === "text" ? String(message.text?.body || "")
          : message.type === "button" ? String(message.button?.text || "") : "[" + String(message.type || "message") + " received]";
        const at = Number(message.timestamp) ? new Date(Number(message.timestamp) * 1000).toISOString() : now();
        // The ID comes from Meta's own, so two deliveries at the same moment still make one message.
        const { changes } = await database().prepare(`INSERT OR IGNORE INTO whatsapp_messages (id, leadId, userId, username, direction, templateName, body, waMessageId, numberId, status, at)
          VALUES (?, ?, '', 'Patient', 'in', '', ?, ?, ?, 'received', ?)`).run(waMessageId ? idFrom("whatsapp:" + waMessageId) : randomUUID(), lead.id, text.slice(0, 4000), waMessageId, String(value.metadata?.phone_number_id || "").slice(0, 40), at);
        if (!changes) continue;
        await addEvent({ id: "", username: "Patient" }, lead.id, "whatsapp", "Patient replied on WhatsApp.");
      }
    }
  }
  return true;
}

// Leads this person can see with WhatsApp replies nobody has answered yet (for Today).
export async function unreadWhatsApp(user) {
  if (!can(user, "whatsapp.send")) return [];
  const mine = !can(user, "whatsapp.readAll");
  const rows = await database().prepare(`SELECT leads.id, leads.referralId, leads.name, MAX(m.at) AS at FROM whatsapp_messages m
    JOIN leads ON leads.id = m.leadId WHERE m.direction = 'in' AND leads.anonymized = 0
    ${mine ? "AND (leads.assignedTo = ? OR leads.partnerId = ?)" : ""}
    AND NOT EXISTS (SELECT 1 FROM whatsapp_messages o WHERE o.leadId = m.leadId AND o.direction = 'out' AND o.at > m.at)
    GROUP BY leads.id, leads.referralId, leads.name ORDER BY at DESC LIMIT 20`).all(...(mine ? [user.id, user.id] : []));
  return rows;
}
