// SMS and email with clients, and the message a client gets when someone is assigned to them.
//
// - SMS goes out through Exotel from the Ovira sender name. India's DLT rules only allow approved
//   templates, so staff choose one and never type an SMS themselves.
// - Email goes out from, and is read back into, one Ovira mailbox on Titan. The password stays on
//   the server. Only mail from a known client's address is stored; everything else is ignored.
// - Whoever writes sees the client's name only. The number and address are filled in here.
import { randomUUID } from "node:crypto";
import nodemailer from "nodemailer";
import { ImapFlow } from "imapflow";
import PostalMime from "postal-mime";
import { database } from "./database.mjs";
import { audit } from "./audit.mjs";
import { can } from "./roles.mjs";
import { dateTimeLabel } from "./content.mjs";
import { addEvent, contactLead } from "./leads.mjs";
import { refuseContacts } from "./privacy.mjs";
import { siteOrigin } from "./seo.mjs";
import { callingReady, readConfig as telephonyConfig, sendToMeta, toE164, tokenMatches, virtualNumberFor, whatsappReady } from "./telephony.mjs";
import { ForbiddenError, InputError, optionalText, requiredText } from "./validation.mjs";

const now = () => new Date().toISOString();
const emailValid = text => /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(text);
const firstName = name => String(name || "").trim().split(/\s+/)[0] || "there";

// ---- Settings ----

const blankSettings = {
  sms: { senderId: "", entityId: "", templates: [] },
  mail: { address: "", password: "", imapHost: "imap.titan.email", imapPort: 993, smtpHost: "smtp.titan.email", smtpPort: 465, secure: true },
  assignment: {
    enabled: false, whatsappTemplate: "", smsTemplateId: "",
    emailSubject: "Your contact person at Ovira",
    emailBody: "Hello {client},\n\n{executive} from Ovira will help you from here and will call you soon from {number}. You can call the same number if you need anything.\n\nTeam Ovira",
  },
  officeNumbers: [],
};

export async function readMessageSettings() {
  const row = await database().prepare("SELECT value FROM settings WHERE key = 'client_messages'").get();
  let saved = {};
  try { saved = row ? JSON.parse(row.value) : {}; } catch { saved = {}; }
  return {
    ...blankSettings, ...saved,
    sms: { ...blankSettings.sms, ...(saved.sms || {}) }, mail: { ...blankSettings.mail, ...(saved.mail || {}) },
    assignment: { ...blankSettings.assignment, ...(saved.assignment || {}) },
  };
}

const smsReady = (settings, telephony) => Boolean(callingReady(telephony) && settings.sms.senderId && settings.sms.entityId && settings.sms.templates.length);
const mailReady = settings => Boolean(settings.mail.address && settings.mail.password);

export async function messagesReady() {
  const settings = await readMessageSettings();
  return { sms: smsReady(settings, await telephonyConfig()), mail: mailReady(settings) };
}

export async function messageSettings(user) {
  if (!can(user, "settings.manage")) throw new ForbiddenError();
  const settings = await readMessageSettings();
  const telephony = await telephonyConfig();
  return {
    sms: settings.sms, smsReady: smsReady(settings, telephony),
    mail: { address: settings.mail.address, hasPassword: Boolean(settings.mail.password) }, mailReady: mailReady(settings),
    assignment: settings.assignment, officeNumbers: settings.officeNumbers,
  };
}

const placeholders = ["client", "executive", "number", "reference", "time"];
function checkPlaceholders(text) {
  for (const [, name] of text.matchAll(/\{(\w+)\}/g)) {
    if (!placeholders.includes(name)) throw new InputError("{" + name + "} is not known. Use " + placeholders.map(item => "{" + item + "}").join(", ") + ".");
  }
  return text;
}

export async function saveMessageSettings(user, data) {
  if (!can(user, "settings.manage")) throw new ForbiddenError();
  const settings = await readMessageSettings();
  const changed = [];
  if (data.sms) {
    const senderId = optionalText(data.sms, "senderId", 14).toUpperCase();
    if (senderId && !/^[A-Z0-9-]{3,14}$/.test(senderId)) throw new InputError("Enter the approved SMS sender name, for example OVIRAS.");
    if (!Array.isArray(data.sms.templates) || data.sms.templates.length > 30) throw new InputError("Save up to 30 SMS templates.");
    settings.sms = {
      senderId, entityId: optionalText(data.sms, "entityId", 40).replace(/\D/g, ""),
      templates: data.sms.templates.map(item => ({
        id: /^[0-9a-f-]{36}$/.test(item?.id || "") ? item.id : randomUUID(),
        name: requiredText(item || {}, "name", 80),
        dltTemplateId: requiredText(item || {}, "dltTemplateId", 40).replace(/\D/g, ""),
        text: checkPlaceholders(requiredText(item || {}, "text", 1000)),
      })),
    };
    changed.push("SMS");
  }
  if (data.mail) {
    const address = optionalText(data.mail, "address", 254).toLowerCase();
    if (address && !emailValid(address)) throw new InputError("Enter the full mailbox address.");
    // A saved password belongs to the saved mailbox, so a new address needs its own.
    if (address !== settings.mail.address) settings.mail.password = "";
    const password = typeof data.mail.password === "string" ? data.mail.password.slice(0, 200) : "";
    settings.mail = { ...settings.mail, address, password: password || settings.mail.password };
    changed.push("mailbox");
  }
  if (data.assignment) {
    settings.assignment = {
      enabled: data.assignment.enabled === true,
      whatsappTemplate: optionalText(data.assignment, "whatsappTemplate", 120).replace(/[^a-z0-9_]/gi, "").toLowerCase(),
      smsTemplateId: settings.sms.templates.some(item => item.id === data.assignment.smsTemplateId) ? data.assignment.smsTemplateId : "",
      emailSubject: checkPlaceholders(optionalText(data.assignment, "emailSubject", 200)),
      emailBody: checkPlaceholders(optionalText(data.assignment, "emailBody", 3000)),
    };
    changed.push("assignment message");
  }
  if (data.officeNumbers !== undefined) {
    const numbers = String(data.officeNumbers).split(/[,\n]/).map(item => item.trim()).filter(Boolean).slice(0, 20);
    settings.officeNumbers = numbers.map(item => {
      const number = /^\+?[\d ().-]+$/.test(item) ? toE164(item) : "";
      if (!number) throw new InputError("\"" + item.slice(0, 30) + "\" is not a phone number.");
      return number;
    });
    changed.push("office numbers");
  }
  await writeSetting("client_messages", JSON.stringify(settings));
  await audit(user, "settings.update", "client_messages", changed.join(", "));
  return messageSettings(user);
}

async function writeSetting(key, value) {
  await database().prepare("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)").run(key, value);
  await database().prepare("UPDATE settings SET value = ? WHERE key = ?").run(value, key);
}

// ---- Shared ----

async function saveMessage(user, lead, message) {
  await database().prepare(`INSERT INTO client_messages (id, leadId, userId, username, channel, direction, subject, body, providerId, status, at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(message.id || randomUUID(), lead.id, user?.id || "", user?.username || "", message.channel,
    message.direction, message.subject || "", message.body, message.providerId || "", message.status, message.at || now());
}

async function markContacted(lead) {
  if (!lead.firstContactAt) await database().prepare("UPDATE leads SET firstContactAt = ? WHERE id = ? AND firstContactAt = ''").run(now(), lead.id);
}

async function valuesFor(person, lead) {
  return {
    client: firstName(lead.name), executive: person.name || person.username, number: await virtualNumberFor(person.id),
    reference: lead.referralId, time: lead.followUpAt ? dateTimeLabel(lead.followUpAt) : "",
  };
}

function fill(text, values) {
  return text.replace(/\{(\w+)\}/g, (whole, name) => {
    if (!placeholders.includes(name)) return whole;
    if (!values[name]) throw new InputError(name === "time" ? "Set the next date and time first." : "The " + name + " for this message is missing.");
    return values[name];
  });
}

// ---- SMS ----

export async function smsTemplatesFor(user, lead) {
  const { sms } = await readMessageSettings();
  const values = await valuesFor(user, lead);
  return sms.templates.map(item => {
    try { return { id: item.id, name: item.name, text: fill(item.text, values), problem: "" }; }
    catch (error) { return { id: item.id, name: item.name, text: "", problem: error.message }; }
  });
}

async function deliverSms(person, lead, templateId, sender) {
  const settings = await readMessageSettings();
  const config = await telephonyConfig();
  if (!smsReady(settings, config)) throw new InputError("SMS is not set up yet. The owner adds the sender name and templates in Staff phones.");
  const template = settings.sms.templates.find(item => item.id === templateId);
  if (!template) throw new InputError("Choose an SMS.");
  const to = toE164(lead.phone);
  if (!to) throw new InputError("This client's phone number is not valid.");
  const body = fill(template.text, await valuesFor(person, lead));
  const id = randomUUID();
  const { sid, apiKey, apiToken, subdomain } = config.exotel;
  const response = await fetch("https://" + subdomain + "/v1/Accounts/" + encodeURIComponent(sid) + "/Sms/send.json", {
    method: "POST",
    headers: { Authorization: "Basic " + Buffer.from(apiKey + ":" + apiToken).toString("base64") },
    body: new URLSearchParams({
      From: settings.sms.senderId, To: to, Body: body, DltEntityId: settings.sms.entityId, DltTemplateId: template.dltTemplateId,
      SmsType: "transactional", CustomField: id, StatusCallback: siteOrigin.replace(/\/+$/, "") + "/api/sms/webhook?token=" + config.webhookSecret,
    }),
    signal: AbortSignal.timeout(10000),
  }).catch(() => null);
  if (!response) throw new InputError("Could not reach the SMS provider. Try again in a minute.");
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    console.error("SMS send failed (" + response.status + ").");
    throw new InputError("The SMS provider refused the message (" + response.status + "). Check the sender name and template.");
  }
  await saveMessage(sender, lead, { id, channel: "sms", direction: "out", body, providerId: String(result?.SMSMessage?.Sid || "").slice(0, 100), status: "sent" });
}

export async function sendSms(user, data, ip = "") {
  if (!can(user, "sms.send")) throw new ForbiddenError();
  const lead = await contactLead(user, data.leadId);
  await deliverSms(user, lead, String(data.templateId || ""), user);
  await addEvent(user, lead.id, "sms", "SMS sent from the Ovira sender name.");
  await markContacted(lead);
  await audit(user, "sms.send", lead.referralId, "", ip);
}

export async function smsWebhook(token, payload) {
  if (!tokenMatches(token, (await telephonyConfig()).webhookSecret)) return false;
  const status = { sent: "delivered", failed: "failed", "failed-dnd": "failed" }[String(payload.Status || "").toLowerCase()];
  if (status) await database().prepare("UPDATE client_messages SET status = ? WHERE id = ? AND channel = 'sms'").run(status, String(payload.CustomField || "").slice(0, 36));
  return true;
}

// ---- Email ----

async function deliverMail(person, lead, { subject, text }, sender) {
  const { mail } = await readMessageSettings();
  if (!mail.address || !mail.password) throw new InputError("Email is not set up yet. The owner connects the Titan mailbox in Staff phones.");
  if (!emailValid(lead.email)) throw new InputError("This client has no email address.");
  const last = await database().prepare(`SELECT providerId FROM client_messages WHERE leadId = ? AND channel = 'email' AND direction = 'in'
    AND providerId <> '' ORDER BY at DESC LIMIT 1`).get(lead.id);
  const transport = nodemailer.createTransport({
    host: mail.smtpHost, port: mail.smtpPort, secure: mail.secure, auth: { user: mail.address, pass: mail.password },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000,
  });
  let sent;
  try {
    sent = await transport.sendMail({
      from: { name: (person.name || person.username).replace(/["\r\n]/g, "") + " from Ovira", address: mail.address },
      to: { name: "", address: lead.email }, subject, text,
      ...(last ? { inReplyTo: last.providerId, references: last.providerId } : {}),
      disableFileAccess: true, disableUrlAccess: true,
    });
  } catch (error) {
    console.error("Client email failed: " + (error.code || "unknown"));
    throw new InputError(error.code === "EAUTH" ? "The mailbox refused the saved password. Ask the owner to check it." : "The email could not be sent. Try again in a minute.");
  } finally { transport.close(); }
  await saveMessage(sender, lead, { channel: "email", direction: "out", subject, body: text, providerId: String(sent.messageId || "").slice(0, 300), status: "sent" });
}

export async function sendMail(user, data, ip = "") {
  if (!can(user, "mail.send")) throw new ForbiddenError();
  const lead = await contactLead(user, data.leadId);
  const subject = requiredText(data, "subject", 200).replace(/[\r\n]+/g, " ");
  const text = requiredText(data, "text", 8000);
  refuseContacts(user, subject);
  refuseContacts(user, text);
  await deliverMail(user, lead, { subject, text: text + "\n\n" + (user.name || user.username) + "\nOvira" }, user);
  await addEvent(user, lead.id, "email", "Email sent from the Ovira mailbox.");
  await markContacted(lead);
  await audit(user, "mail.send", lead.referralId, "", ip);
}

// Email is untrusted, so HTML-only mail becomes plain text in one pass without building a page from it.
const entities = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " " };
function htmlToText(html) {
  const source = html.slice(0, 500000);
  const lower = source.toLowerCase();
  let text = "";
  for (let at = 0; at < source.length;) {
    const open = source.indexOf("<", at);
    if (open < 0) { text += source.slice(at); break; }
    text += source.slice(at, open);
    const hidden = ["style", "script", "head", "title"].find(tag => lower.startsWith("<" + tag, open) && /[\s>]/.test(lower[open + tag.length + 1] || ""));
    const closing = lower.startsWith("<!--", open) ? "-->" : hidden ? "</" + hidden + ">" : ">";
    const end = lower.indexOf(closing, open);
    if (end < 0) break;
    if (/^<\/?(p|div|br|li|tr|h[1-6]|blockquote)[\s/>]/.test(lower.slice(open, open + 14))) text += "\n";
    at = end + closing.length;
  }
  return text.replace(/&(#\d{1,7}|#x[0-9a-f]{1,6}|[a-z]{2,6});/gi, (whole, name) => {
    if (name[0] !== "#") return entities[name.toLowerCase()] ?? whole;
    const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return code > 31 && code <= 0x10ffff ? String.fromCodePoint(code) : " ";
  }).split("\n").map(line => line.replace(/[^\S\n]+/g, " ").trim()).join("\n").replace(/\n{3,}/g, "\n\n");
}

// Stores one received email if it is from a client. Returns true when it was new.
export async function storeInboundMail(source) {
  const parsed = await PostalMime.parse(source);
  const from = parsed.from?.address?.toLowerCase() || "";
  if (!emailValid(from)) return false;
  const lead = await database().prepare("SELECT id FROM leads WHERE LOWER(email) = ? AND anonymized = 0 ORDER BY createdAt DESC LIMIT 1").get(from);
  if (!lead) return false;
  const providerId = String(parsed.messageId || "").slice(0, 300);
  if (providerId && await database().prepare("SELECT 1 AS seen FROM client_messages WHERE providerId = ? AND direction = 'in'").get(providerId)) return false;
  const files = parsed.attachments.filter(item => !item.related && item.disposition !== "inline").length;
  const body = (parsed.text || htmlToText(parsed.html || "")).trim().slice(0, 8000) +
    (files ? "\n\n[" + files + (files === 1 ? " file" : " files") + " attached. Ask the office to open it.]" : "");
  const date = new Date(parsed.date || "");
  const sentAt = date < new Date() ? date.toISOString() : now();
  await saveMessage({ id: "", username: "Client" }, lead, { channel: "email", direction: "in", subject: String(parsed.subject || "").slice(0, 200),
    body: body || "[empty message]", providerId, status: "received", at: sentAt });
  await addEvent({ id: "", username: "Client" }, lead.id, "email", "Client replied by email.");
  return true;
}

// Reads mail that arrived since the last check. Called while staff use the app, at most once every
// two minutes across all phones. Messages stay unread in the mailbox, so the office sees them too.
export async function fetchMail() {
  const { mail } = await readMessageSettings();
  if (!mail.address || !mail.password) return 0;
  const row = await database().prepare("SELECT value FROM settings WHERE key = 'mail_state'").get();
  let state = {};
  try { state = JSON.parse(row?.value || "{}"); } catch {}
  if (state.address !== mail.address) state = { address: mail.address };
  if (state.checkedAt && Date.now() - Date.parse(state.checkedAt) < 120000) return 0;
  const claimed = JSON.stringify({ ...state, checkedAt: now() });
  if (row) {
    // Two phones asking at the same moment: only the one whose update lands does the work.
    if (!(await database().prepare("UPDATE settings SET value = ? WHERE key = 'mail_state' AND value = ?").run(claimed, row.value)).changes) return 0;
  } else await writeSetting("mail_state", claimed);

  const client = new ImapFlow({
    host: mail.imapHost, port: mail.imapPort, secure: mail.secure, auth: { user: mail.address, pass: mail.password },
    logger: false, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000,
  });
  client.on("error", () => {});
  let stored = 0;
  try {
    await client.connect();
    const lock = await client.getMailboxLock("INBOX", { readOnly: true });
    try {
      const validity = String(client.mailbox.uidValidity);
      const known = state.validity === validity ? Number(state.uid) || 0 : 0;
      // First connection: look back one week, never through the whole mailbox.
      const uids = await client.search(known ? { uid: (known + 1) + ":*" } : { since: new Date(Date.now() - 7 * 86400000) }, { uid: true }) || [];
      const fresh = uids.filter(uid => uid > known).sort((a, b) => a - b).slice(0, 25);
      let last = known;
      for (const uid of fresh) {
        // Very large mail is read only up to 2 MB: enough for its text.
        const message = await client.fetchOne(String(uid), { source: { start: 0, maxLength: 2 * 1024 * 1024 } }, { uid: true });
        if (message?.source && await storeInboundMail(message.source)) stored++;
        last = uid;
      }
      // An empty inbox still sets a starting point, so the next check does not search by date again.
      if (!last && client.mailbox.uidNext) last = Number(client.mailbox.uidNext) - 1;
      await writeSetting("mail_state", JSON.stringify({ address: mail.address, validity, uid: last, checkedAt: now() }));
    } finally { lock.release(); }
    await client.logout();
  } catch (error) {
    console.error("Reading client mail failed: " + (error.authenticationFailed ? "the mailbox refused the password" : error.code || error.message));
    client.close();
  }
  return stored;
}

// ---- "Your contact person at Ovira" ----

// Neutral on purpose: other people may read the client's phone, so it never mentions treatment.
export async function announceAssignment(leadId) {
  const settings = await readMessageSettings();
  if (!settings.assignment.enabled) return [];
  const lead = await database().prepare("SELECT * FROM leads WHERE id = ? AND anonymized = 0").get(leadId);
  const person = lead?.assignedTo && await database().prepare("SELECT id, username, name FROM users WHERE id = ? AND active = 1").get(lead.assignedTo);
  if (!person) return [];
  const config = await telephonyConfig();
  const system = { id: "", username: "Ovira (automatic)" };
  const values = await valuesFor(person, lead);
  const sent = [];
  const attempt = async (label, send) => {
    try { await send(); sent.push(label); } catch (error) { console.error("Assignment " + label + " failed: " + error.message); }
  };
  const { whatsappTemplate, smsTemplateId, emailSubject, emailBody } = settings.assignment;
  if (whatsappTemplate && whatsappReady(config)) await attempt("WhatsApp", async () => {
    const to = toE164(lead.phone).slice(1);
    if (!to || !values.number) throw new Error("a number is missing");
    const waMessageId = await sendToMeta(config, { to, type: "template", template: {
      name: whatsappTemplate, language: { code: config.whatsapp.templateLanguage },
      components: [{ type: "body", parameters: [values.client, values.executive, values.number].map(text => ({ type: "text", text })) }],
    } });
    await database().prepare(`INSERT INTO whatsapp_messages (id, leadId, userId, username, direction, templateName, body, waMessageId, status, at)
      VALUES (?, ?, '', ?, 'out', ?, ?, ?, 'sent', ?)`).run(randomUUID(), lead.id, system.username, whatsappTemplate, "Template: " + whatsappTemplate, waMessageId, now());
  });
  if (smsTemplateId && smsReady(settings, config)) await attempt("SMS", () => deliverSms(person, lead, smsTemplateId, system));
  if (lead.email && emailSubject && emailBody && mailReady(settings)) {
    await attempt("email", () => deliverMail(person, lead, { subject: fill(emailSubject, values), text: fill(emailBody, values) }, system));
  }
  if (sent.length) await addEvent(system, lead.id, "note", "Client told that " + values.executive + " will look after them (" + sent.join(", ") + ").");
  return sent;
}
