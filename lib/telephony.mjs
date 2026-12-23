// Masked calling and WhatsApp (steps 4 to 7 of the lead flow).
//
// - The owner types in the Ovira virtual numbers (bought from Exotel or a similar provider) and
//   the provider keys in Settings. Keys are stored server-side and never sent back to a browser.
// - Call: the provider rings the staff member's work phone first, then the patient. Both see only
//   the Ovira virtual number. The provider reports the result to /api/calls/webhook.
// - Patient calls the virtual number back: the provider asks /api/calls/incoming whom to ring.
// - WhatsApp: every chat goes out from one Ovira WhatsApp Business number (Cloud API) and is read
//   inside the panel. Replies arrive at /api/whatsapp/webhook.
// - The patient's real number never reaches a browser unless the person has "See full phone number".
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { database, phoneKey } from "./database.mjs";
import { audit } from "./audit.mjs";
import { can } from "./roles.mjs";
import { addEvent, contactLead, updateLead } from "./leads.mjs";
import { hideContactsFor, refuseContacts } from "./privacy.mjs";
import { later } from "./notify.mjs";
import { copyRecordings, storedRecording } from "./recordings.mjs";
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

// ---- Settings (owner or anyone with "Settings") ----

const blankConfig = {
  provider: "exotel",
  exotel: { sid: "", apiKey: "", apiToken: "", subdomain: "api.exotel.com", record: false },
  whatsapp: { displayNumber: "", phoneNumberId: "", accessToken: "", appSecret: "", templateName: "", templateLanguage: "en", templateParams: "name", graphVersion: "v23.0" },
  fallbackNumber: "",
  webhookSecret: "",
  whatsappVerifyToken: "",
};
const secretFields = { exotel: ["apiToken"], whatsapp: ["accessToken", "appSecret"] };

export async function readConfig() {
  const row = await database().prepare("SELECT value FROM settings WHERE key = 'telephony'").get();
  let saved = {};
  try { saved = row ? JSON.parse(row.value) : {}; } catch { saved = {}; }
  const config = {
    ...blankConfig, ...saved,
    exotel: { ...blankConfig.exotel, ...(saved.exotel || {}) },
    whatsapp: { ...blankConfig.whatsapp, ...(saved.whatsapp || {}) },
  };
  if (!config.webhookSecret || !config.whatsappVerifyToken) {
    // Generated once, so webhook addresses can be pasted into the provider and stay valid.
    config.webhookSecret ||= randomBytes(24).toString("base64url");
    config.whatsappVerifyToken ||= randomBytes(18).toString("base64url");
    await writeConfig(config);
  }
  return config;
}

async function writeConfig(config) {
  const value = JSON.stringify(config);
  await database().prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('telephony', ?)").run(value);
  await database().prepare("UPDATE settings SET value = ? WHERE key = 'telephony'").run(value);
}

export const callingReady = config => Boolean(config.exotel.sid && config.exotel.apiKey && config.exotel.apiToken);
export const whatsappReady = config => Boolean(config.whatsapp.phoneNumberId && config.whatsapp.accessToken);
const hint = value => value ? "saved, ends in " + String(value).slice(-4) : "";

function publicConfig(config) {
  const strip = (group, values) => Object.fromEntries(Object.entries(values).map(([key, value]) =>
    secretFields[group]?.includes(key) ? [key, hint(value)] : [key, value]));
  const base = siteOrigin.replace(/\/+$/, "");
  return {
    provider: config.provider,
    exotel: strip("exotel", config.exotel),
    whatsapp: strip("whatsapp", config.whatsapp),
    fallbackNumber: config.fallbackNumber,
    callingReady: callingReady(config),
    whatsappReady: whatsappReady(config),
    webhooks: {
      callStatus: base + "/api/calls/webhook?token=" + config.webhookSecret,
      incoming: base + "/api/calls/incoming?token=" + config.webhookSecret,
      whatsapp: base + "/api/whatsapp/webhook",
      whatsappVerifyToken: config.whatsappVerifyToken,
    },
  };
}

export async function telephonySettings(user) {
  if (!can(user, "settings.manage")) throw new ForbiddenError();
  const config = await readConfig();
  const numbers = await database().prepare(`SELECT virtual_numbers.*, users.name AS userName, users.username AS userUsername
    FROM virtual_numbers LEFT JOIN users ON users.id = virtual_numbers.userId ORDER BY virtual_numbers.createdAt`).all();
  const staff = await database().prepare("SELECT id, name, username, role, workPhone FROM users WHERE active = 1 AND role <> 'data_entry' ORDER BY name, username").all();
  return {
    ...publicConfig(config),
    numbers: numbers.map(row => ({ id: row.id, number: row.number, label: row.label, userId: row.userId,
      userName: row.userId ? row.userName || row.userUsername || "Removed account" : "", active: Boolean(Number(row.active)) })),
    staff: staff.map(row => ({ id: row.id, label: row.name || row.username, role: row.role, hasWorkPhone: Boolean(row.workPhone) })),
  };
}

export async function saveTelephonySettings(user, data) {
  if (!can(user, "settings.manage")) throw new ForbiddenError();
  const config = await readConfig();
  const changed = [];
  const text = (source, key, max) => optionalText({ [key]: typeof source?.[key] === "string" ? source[key] : "" }, key, max);
  if (data.exotel) {
    const next = { ...config.exotel };
    next.sid = text(data.exotel, "sid", 100);
    next.apiKey = text(data.exotel, "apiKey", 200);
    const token = text(data.exotel, "apiToken", 200);
    if (token) next.apiToken = token; // Left blank means "keep the saved token".
    if (data.exotel.clearToken === true) next.apiToken = "";
    next.subdomain = ["api.exotel.com", "api.in.exotel.com"].includes(data.exotel.subdomain) ? data.exotel.subdomain : "api.exotel.com";
    next.record = data.exotel.record === true;
    config.exotel = next;
    changed.push("calling provider");
  }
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
  if (data.fallbackNumber !== undefined) {
    const fallback = text(data, "fallbackNumber", 40);
    if (fallback && !validNumber(fallback)) throw new InputError("Enter a valid fallback number with its country code.");
    config.fallbackNumber = fallback;
    changed.push("call-back fallback number");
  }
  await writeConfig(config);
  await audit(user, "settings.update", "telephony", changed.join(", "));
  return telephonySettings(user);
}

// Virtual (masked) numbers the owner bought from the provider and types in here.
export async function saveVirtualNumber(user, data) {
  if (!can(user, "settings.manage")) throw new ForbiddenError();
  const number = requiredText(data, "number", 40);
  if (!validNumber(number)) throw new InputError("Enter the virtual number with its country code, for example +91 80 4567 8900.");
  const label = optionalText(data, "label", 80);
  const userId = optionalText(data, "userId", 36);
  if (userId && !await database().prepare("SELECT 1 AS found FROM users WHERE id = ?").get(userId)) throw new InputError("Choose an existing person.");
  const active = data.active === false || data.active === "false" ? 0 : 1;
  const e164 = toE164(number);
  if (data.id) {
    const id = requiredText(data, "id", 36);
    const taken = await database().prepare("SELECT id FROM virtual_numbers WHERE number = ? AND id <> ?").get(e164, id);
    if (taken) throw new InputError("That number is already in the list.");
    const result = await database().prepare("UPDATE virtual_numbers SET number = ?, label = ?, userId = ?, active = ?, updatedAt = ? WHERE id = ?")
      .run(e164, label, userId, active, now(), id);
    if (!result.changes) throw new InputError("Number not found.");
    await audit(user, "virtual_number.update", e164, (userId ? "assigned to one person" : "shared") + (active ? "" : ", turned off"));
  } else {
    if (await database().prepare("SELECT 1 AS taken FROM virtual_numbers WHERE number = ?").get(e164)) throw new InputError("That number is already in the list.");
    await database().prepare("INSERT INTO virtual_numbers (id, number, label, userId, active, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(randomUUID(), e164, label, userId, active, now(), now());
    await audit(user, "virtual_number.add", e164, userId ? "assigned to one person" : "shared");
  }
  return telephonySettings(user);
}

export async function deleteVirtualNumber(user, data) {
  if (!can(user, "settings.manage")) throw new ForbiddenError();
  const id = requiredText(data, "id", 36);
  const row = await database().prepare("SELECT number FROM virtual_numbers WHERE id = ?").get(id);
  if (!row) throw new InputError("Number not found.");
  await database().prepare("DELETE FROM virtual_numbers WHERE id = ?").run(id);
  await audit(user, "virtual_number.delete", row.number);
  return telephonySettings(user);
}

// The person's own number if they have one, otherwise the first shared active number.
export async function virtualNumberFor(userId) {
  const own = await database().prepare("SELECT number FROM virtual_numbers WHERE active = 1 AND userId = ? ORDER BY createdAt LIMIT 1").get(userId);
  if (own) return own.number;
  const shared = await database().prepare("SELECT number FROM virtual_numbers WHERE active = 1 AND userId = '' ORDER BY createdAt LIMIT 1").get();
  return shared?.number || "";
}

// ---- What the panel shows on one lead ----

export async function contactOptions(user, leadId) {
  const lead = await contactLead(user, leadId);
  const config = await readConfig();
  const calls = await database().prepare(`SELECT id, userId, username, direction, status, durationSec, recordingUrl, recordingPath, outcome, startedAt, endedAt, virtualNumber
    FROM calls WHERE leadId = ? ORDER BY startedAt DESC LIMIT 50`).all(lead.id);
  const hearAll = can(user, "calls.recordingsAll"), hearOwn = can(user, "calls.recordingsOwn");
  const chatAllowed = lead.assignedTo === user.id || lead.partnerId === user.id || can(user, "whatsapp.readAll");
  const messages = chatAllowed ? await database().prepare(`SELECT id, username, direction, templateName, body, status, at
    FROM whatsapp_messages WHERE leadId = ? ORDER BY at ASC LIMIT 200`).all(lead.id) : [];
  const lastInbound = await database().prepare("SELECT at FROM whatsapp_messages WHERE leadId = ? AND direction = 'in' ORDER BY at DESC LIMIT 1").get(lead.id);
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
    call: {
      allowed: can(user, "calls.make"), ready: callingReady(config),
      virtualNumber: await virtualNumberFor(user.id),
      hasWorkPhone: Boolean((await database().prepare("SELECT workPhone FROM users WHERE id = ?").get(user.id))?.workPhone),
    },
    whatsapp: {
      allowed: can(user, "whatsapp.send"), ready: whatsappReady(config), displayNumber: config.whatsapp.displayNumber,
      canRead: chatAllowed, windowOpen, templateName: config.whatsapp.templateName,
    },
    calls: calls.map(call => ({
      ...call, recordingUrl: undefined, recordingPath: undefined,
      canDeleteRecording: Boolean(call.recordingUrl || call.recordingPath) && can(user, "calls.recordingsDelete"),
      hasRecording: Boolean(call.recordingUrl || call.recordingPath) && (hearAll || (hearOwn && call.userId === user.id)),
    })),
    messages, written,
  };
}

// ---- Masked calling ----

export async function startCall(user, data, ip = "") {
  if (!can(user, "calls.make")) throw new ForbiddenError();
  const lead = await contactLead(user, data.leadId);
  const config = await readConfig();
  if (!callingReady(config)) throw new InputError("Masked calling is not set up yet. The owner adds the calling provider in Settings → Calling & WhatsApp.");
  const me = await database().prepare("SELECT workPhone FROM users WHERE id = ?").get(user.id);
  const agent = toE164(me?.workPhone || "");
  if (!agent) throw new InputError("Your work phone is not saved. Ask the owner to add it to your account in Staff & partners.");
  const virtualNumber = await virtualNumberFor(user.id);
  if (!virtualNumber) throw new InputError("No Ovira virtual number is available. The owner adds one in Settings → Calling & WhatsApp.");
  const patient = toE164(lead.phone);
  if (!patient) throw new InputError("This enquiry's phone number is not valid.");
  const id = randomUUID();
  const { sid, apiKey, apiToken, subdomain, record } = config.exotel;
  const form = new URLSearchParams({
    From: agent, To: patient, CallerId: virtualNumber, CallType: "trans", Record: record ? "true" : "false",
    StatusCallback: siteOrigin.replace(/\/+$/, "") + "/api/calls/webhook?token=" + config.webhookSecret,
    "StatusCallbackEvents[0]": "terminal", StatusCallbackContentType: "application/json", CustomField: id,
  });
  let providerCallId = "";
  try {
    const response = await fetch("https://" + subdomain + "/v1/Accounts/" + encodeURIComponent(sid) + "/Calls/connect.json", {
      method: "POST", body: form,
      headers: { Authorization: "Basic " + Buffer.from(apiKey + ":" + apiToken).toString("base64"), "Content-Type": "application/x-www-form-urlencoded" },
      signal: AbortSignal.timeout(10000),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.error("Exotel call failed (" + response.status + ").");
      throw new InputError("The calling provider refused the call (" + response.status + "). Check the provider keys and virtual number in Settings.");
    }
    providerCallId = String(result?.Call?.Sid || "").slice(0, 100);
  } catch (error) {
    if (error instanceof InputError) throw error;
    throw new InputError("Could not reach the calling provider. Try again in a minute.");
  }
  await database().prepare(`INSERT INTO calls (id, leadId, userId, username, direction, providerCallId, virtualNumber, status, startedAt)
    VALUES (?, ?, ?, ?, 'out', ?, ?, 'ringing', ?)`).run(id, lead.id, user.id, user.username, providerCallId, virtualNumber, now());
  await addEvent(user, lead.id, "call", "Masked call started from " + virtualNumber + ". Your phone rings first.");
  if (!lead.firstContactAt) await database().prepare("UPDATE leads SET firstContactAt = ? WHERE id = ?").run(now(), lead.id);
  await audit(user, "call.start", lead.referralId, virtualNumber, ip);
  return { id, virtualNumber, message: "Your phone will ring in a few seconds. Pick up and you will be connected to the patient." };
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
  await database().prepare("UPDATE calls SET outcome = ? WHERE id = ?").run(outcome, call.id);
  const note = optionalText(data, "note", 1000);
  await addEvent(user, lead.id, "call", "Call result: " + outcome + (note ? ". " + note : ""));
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
    try { await updateLead(user, { id: lead.id, updatedAt: lead.updatedAt, ...change }); } catch (error) {
      if (!(error instanceof InputError)) throw error;
    }
  }
  return contactOptions(user, lead.id);
}

export const tokenMatches = (given, expected) => {
  const a = Buffer.from(String(given || "")), b = Buffer.from(String(expected || ""));
  return Boolean(expected) && a.length === b.length && timingSafeEqual(a, b);
};

const terminalStatuses = ["completed", "failed", "busy", "no-answer", "canceled"];

// The provider reports how a call ended (and the recording link, if recording is on).
export async function callWebhook(token, payload) {
  const config = await readConfig();
  if (!tokenMatches(token, config.webhookSecret)) return false;
  const providerCallId = String(payload.CallSid || "").slice(0, 100);
  const customId = String(payload.CustomField || "").slice(0, 36);
  const call = customId ? await database().prepare("SELECT * FROM calls WHERE id = ?").get(customId)
    : providerCallId ? await database().prepare("SELECT * FROM calls WHERE providerCallId = ?").get(providerCallId) : null;
  if (!call) return true;
  const status = terminalStatuses.includes(String(payload.Status || payload.CallStatus || "").toLowerCase())
    ? String(payload.Status || payload.CallStatus).toLowerCase() : String(payload.Status || call.status).slice(0, 30);
  const duration = Math.max(0, Math.min(86400, Number.parseInt(payload.ConversationDuration ?? payload.DialCallDuration, 10) || 0));
  let recordingUrl = "";
  try {
    const url = new URL(String(payload.RecordingUrl || ""));
    // A late or repeated report must not bring back a recording the owner deleted.
    if (url.protocol === "https:" && !call.recordingDeletedAt) recordingUrl = url.href.slice(0, 600);
  } catch {}
  await database().prepare("UPDATE calls SET status = ?, durationSec = ?, recordingUrl = ?, endedAt = ?, providerCallId = ? WHERE id = ?")
    .run(status, duration, recordingUrl || call.recordingUrl, now(), providerCallId || call.providerCallId, call.id);
  const words = { completed: "connected", busy: "busy", "no-answer": "not answered", failed: "failed", canceled: "cancelled" }[status] || status;
  await addEvent({ id: call.userId, username: call.username || "Calling" }, call.leadId, "call",
    (call.direction === "in" ? "Patient called back: " : "Masked call ") + words +
    (duration ? ", " + Math.floor(duration / 60) + " min " + (duration % 60) + " s" : "") + (recordingUrl ? ". Recording saved." : "."));
  // Providers delete recordings after some weeks, so keep our own private copy.
  if (recordingUrl) later(copyRecordings, "Recording copy");
  return true;
}

// A patient rings the virtual number back: ring the person assigned to their latest enquiry.
// The provider expects only the number(s) to dial, as plain text.
export async function incomingCallRoute(token, query) {
  const config = await readConfig();
  if (!tokenMatches(token, config.webhookSecret)) return null;
  const from = String(query.CallFrom || query.From || "");
  const key = phoneKey(from);
  const lead = key.length === 10 ? await database().prepare(`SELECT id, assignedTo, partnerId, partnerStatus FROM leads WHERE phoneKey = ? AND anonymized = 0
    ORDER BY createdAt DESC LIMIT 1`).get(key) : null;
  let target = "", owner = null;
  if (lead?.assignedTo) {
    owner = await database().prepare("SELECT id, username, workPhone FROM users WHERE id = ? AND active = 1").get(lead.assignedTo);
    target = toE164(owner?.workPhone || "");
  }
  if (!target) { owner = null; target = toE164(config.fallbackNumber); }
  if (lead) {
    await database().prepare(`INSERT INTO calls (id, leadId, userId, username, direction, providerCallId, virtualNumber, status, startedAt)
      VALUES (?, ?, ?, ?, 'in', ?, ?, 'ringing', ?)`).run(randomUUID(), lead.id, owner?.id || "", owner?.username || "Fallback",
      String(query.CallSid || "").slice(0, 100), toE164(String(query.CallTo || query.To || "")), now());
  }
  return target;
}

// The provider's copy. The provider keys are only ever sent to the provider itself.
export async function providerRecording(address) {
  const config = await readConfig();
  const url = new URL(address);
  const headers = {};
  if (/(^|\.)exotel\.(com|in)$/.test(url.hostname) && config.exotel.apiKey) {
    headers.Authorization = "Basic " + Buffer.from(config.exotel.apiKey + ":" + config.exotel.apiToken).toString("base64");
  }
  return fetch(url, { headers, signal: AbortSignal.timeout(20000) });
}

// Streams a call recording to someone allowed to hear it, so provider links never reach a browser.
export async function recordingFor(user, callId, ip = "") {
  const call = await database().prepare("SELECT * FROM calls WHERE id = ?").get(requiredText({ id: callId }, "id", 36));
  if (!call?.recordingUrl && !call?.recordingPath) throw new InputError("No recording for this call.");
  await contactLead(user, call.leadId);
  if (!(can(user, "calls.recordingsAll") || (can(user, "calls.recordingsOwn") && call.userId === user.id))) throw new ForbiddenError();
  const response = call.recordingPath ? await storedRecording(call.recordingPath) : await providerRecording(call.recordingUrl);
  if (!response.ok || !response.body) throw new InputError("The recording could not be loaded from the provider.");
  await audit(user, "call.recording", call.id, "", ip);
  return response;
}

// ---- WhatsApp (one Ovira business number, chats inside the panel) ----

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
  const config = await readConfig();
  if (!whatsappReady(config)) throw new InputError("WhatsApp is not set up yet. The owner adds the WhatsApp Business number in Settings → Calling & WhatsApp.");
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
  await database().prepare(`INSERT INTO whatsapp_messages (id, leadId, userId, username, direction, templateName, body, waMessageId, status, at)
    VALUES (?, ?, ?, ?, 'out', ?, ?, ?, 'sent', ?)`).run(randomUUID(), lead.id, user.id, user.username, record.templateName, record.body, waMessageId, now());
  await addEvent(user, lead.id, "whatsapp", useTemplate ? "WhatsApp template sent from the Ovira number." : "WhatsApp message sent from the Ovira number.");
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
  for (const entry of payload?.entry || []) {
    for (const change of entry?.changes || []) {
      const value = change?.value || {};
      for (const status of value.statuses || []) {
        if (["sent", "delivered", "read", "failed"].includes(status.status)) {
          await database().prepare("UPDATE whatsapp_messages SET status = ? WHERE waMessageId = ?").run(status.status, String(status.id || "").slice(0, 200));
        }
      }
      for (const message of value.messages || []) {
        const key = phoneKey(message.from);
        if (key.length !== 10) continue;
        const lead = await database().prepare("SELECT id, assignedTo FROM leads WHERE phoneKey = ? AND anonymized = 0 ORDER BY createdAt DESC LIMIT 1").get(key);
        if (!lead) continue;
        const waMessageId = String(message.id || "").slice(0, 200);
        if (waMessageId && await database().prepare("SELECT 1 AS seen FROM whatsapp_messages WHERE waMessageId = ?").get(waMessageId)) continue;
        const text = message.type === "text" ? String(message.text?.body || "")
          : message.type === "button" ? String(message.button?.text || "") : "[" + String(message.type || "message") + " received]";
        const at = Number(message.timestamp) ? new Date(Number(message.timestamp) * 1000).toISOString() : now();
        await database().prepare(`INSERT INTO whatsapp_messages (id, leadId, userId, username, direction, templateName, body, waMessageId, status, at)
          VALUES (?, ?, '', 'Patient', 'in', '', ?, ?, 'received', ?)`).run(randomUUID(), lead.id, text.slice(0, 4000), waMessageId, at);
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
