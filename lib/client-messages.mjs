// SMS and email with clients, and the message a client gets when a care executive is assigned.
//
// - SMS goes out from and comes in on the SIM of the care executive's locked company phone. The
//   server keeps the texts; the phone's own code sends them and never shows the number.
// - Email goes out from, and is read back into, each person's own mailbox on Titan, or the office's
//   for people without one. Passwords stay on the server. Only mail from a known client's address
//   is stored; everything else is ignored.
// - Whoever writes in the app sees the client's name only. Number and address are filled in here.
import { randomUUID } from "node:crypto";
import nodemailer from "nodemailer";
import { ImapFlow } from "imapflow";
import PostalMime from "postal-mime";
import { database, phoneKey } from "./database.mjs";
import { audit } from "./audit.mjs";
import { can } from "./roles.mjs";
import { allMailboxes, mailboxFor, mailReady, readMessageSettings, whatsappFor } from "./channels.mjs";
import { dateTimeLabel } from "./content.mjs";
import { addEvent, contactLead } from "./leads.mjs";
import { refuseContacts } from "./privacy.mjs";
import { clientFacingNumber, idFrom, readConfig as telephonyConfig, sendToMeta, toE164, whatsappReady } from "./telephony.mjs";
import { ForbiddenError, InputError, optionalText, requiredText } from "./validation.mjs";

const now = () => new Date().toISOString();
const emailValid = text => /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(text);
const firstName = name => String(name || "").trim().split(/\s+/)[0] || "there";

// ---- Settings ----

export const mailboxReady = async userId => mailReady(await mailboxFor(userId));

export async function messageSettings(user) {
  if (!can(user, "settings.manage")) throw new ForbiddenError();
  const settings = await readMessageSettings();
  return {
    mail: { address: settings.mail.address, hasPassword: Boolean(settings.mail.password) }, mailReady: mailReady(settings.mail),
    assignment: settings.assignment,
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
      smsText: checkPlaceholders(optionalText(data.assignment, "smsText", 600)),
      emailSubject: checkPlaceholders(optionalText(data.assignment, "emailSubject", 200)),
      emailBody: checkPlaceholders(optionalText(data.assignment, "emailBody", 3000)),
    };
    changed.push("assignment message");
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
  const { changes } = await database().prepare(`INSERT OR IGNORE INTO client_messages (id, leadId, userId, username, channel, direction, subject, body, providerId, status, at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(message.id || randomUUID(), lead.id, user?.id || "", user?.username || "", message.channel,
    message.direction, message.subject || "", message.body, message.providerId || "", message.status, message.at || now());
  return changes > 0; // Not when this one was saved before, or at the same moment.
}

async function markContacted(lead) {
  if (!lead.firstContactAt) await database().prepare("UPDATE leads SET firstContactAt = ? WHERE id = ? AND firstContactAt = ''").run(now(), lead.id);
}

async function valuesFor(person, lead) {
  return {
    client: firstName(lead.name), executive: person.name || person.username, number: await clientFacingNumber(person.id),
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

// ---- SMS through the company phone ----

// Written here, sent by the phone on its next check. An executive's messages leave from their own SIM.
async function queueSms(person, lead, text, sender) {
  if (!toE164(lead.phone)) throw new InputError("This client's phone number is not valid.");
  await saveMessage({ id: person.id, username: sender.username }, lead, { channel: "sms", direction: "out", body: text, status: "queued" });
}

export async function sendSms(user, data, ip = "") {
  if (!can(user, "sms.send")) throw new ForbiddenError();
  const lead = await contactLead(user, data.leadId);
  const text = requiredText(data, "text", 600);
  refuseContacts(user, text);
  await queueSms(user, lead, text, user);
  await addEvent(user, lead.id, "sms", "SMS written on the company phone.");
  await markContacted(lead);
  await audit(user, "sms.send", lead.referralId, "", ip);
}

// Hands waiting messages to the phone's own code, each one once: a message is better lost than sent
// twice. The app's screens cannot ask for this (MainActivity.RESOURCES).
export async function takeSms(user) {
  const yesterday = new Date(Date.now() - 86400000).toISOString();
  await database().prepare("UPDATE client_messages SET status = 'failed' WHERE channel = 'sms' AND direction = 'out' AND userId = ? AND status IN ('queued', 'sending') AND at < ?")
    .run(user.id, yesterday);
  const rows = await database().prepare(`SELECT client_messages.id, client_messages.body, leads.phone FROM client_messages JOIN leads ON leads.id = client_messages.leadId
    WHERE client_messages.channel = 'sms' AND client_messages.direction = 'out' AND client_messages.status = 'queued' AND client_messages.userId = ?
    AND leads.assignedTo = ? AND leads.anonymized = 0 ORDER BY client_messages.at LIMIT 10`).all(user.id, user.id);
  const taken = [];
  for (const row of rows) {
    const { changes } = await database().prepare("UPDATE client_messages SET status = 'sending' WHERE id = ? AND status = 'queued'").run(row.id);
    if (changes) taken.push({ id: row.id, number: toE164(row.phone), text: row.body });
  }
  return taken;
}

export async function smsSent(user, data) {
  await database().prepare("UPDATE client_messages SET status = ? WHERE id = ? AND userId = ? AND channel = 'sms' AND direction = 'out' AND status = 'sending'")
    .run(data.ok === true ? "sent" : "failed", requiredText(data, "id", 36), user.id);
  return true;
}

// An SMS arrived on the company phone. A client's goes into their conversation. Anything else is
// only "Unknown" on the phone, and the owner finds it in the activity log.
export async function receiveSms(user, data) {
  const id = requiredText(data, "id", 36);
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new InputError("This SMS cannot be saved.");
  const from = optionalText(data, "number", 40), text = String(data.text || "").slice(0, 2000) || "[empty message]";
  const key = phoneKey(from);
  const find = extra => database().prepare("SELECT id FROM leads WHERE phoneKey = ? AND anonymized = 0" + extra + " ORDER BY createdAt DESC LIMIT 1");
  const lead = key.length === 10 ? await find(" AND assignedTo = ?").get(key, user.id) || await find("").get(key) : null;
  if (!lead) {
    await audit(user, "sms.unknown", from || "hidden sender", text.slice(0, 500));
    return { known: false };
  }
  // The phone repeats a message until it gets an answer.
  if (await database().prepare("SELECT 1 AS saved FROM client_messages WHERE id = ?").get(id)) return { known: true };
  const saved = await saveMessage({ id: "", username: "Client" }, lead, { id, channel: "sms", direction: "in", body: text, status: "received" });
  if (saved) await addEvent({ id: "", username: "Client" }, lead.id, "sms", "Client sent an SMS.");
  return { known: true };
}

// ---- Email ----

const transportFor = mail => nodemailer.createTransport({
  host: mail.smtpHost, port: mail.smtpPort, secure: mail.secure, auth: { user: mail.address, pass: mail.password },
  connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000,
});

// Alerts to Ovira itself (lib/notify.mjs), never to a client.
export async function sendOfficeMail(to, subject, text) {
  const { mail } = await readMessageSettings();
  if (!mail.address || !mail.password) throw new Error("The mailbox is not connected.");
  const transport = transportFor(mail);
  try {
    await transport.sendMail({ from: { name: "OVIRA Admin", address: mail.address }, to: to.length ? to : mail.address, subject: subject.replace(/[\r\n]+/g, " "), text,
      disableFileAccess: true, disableUrlAccess: true });
  } finally { transport.close(); }
}

async function deliverMail(person, lead, { subject, text }, sender) {
  const mail = await mailboxFor(person.id);
  if (!mailReady(mail)) throw new InputError("Email is not set up yet. The owner adds this person's mailbox under Staff.");
  if (!emailValid(lead.email)) throw new InputError("This client has no email address.");
  const last = await database().prepare(`SELECT providerId FROM client_messages WHERE leadId = ? AND channel = 'email' AND direction = 'in'
    AND providerId <> '' ORDER BY at DESC LIMIT 1`).get(lead.id);
  const transport = transportFor(mail);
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
  await addEvent(user, lead.id, "email", "Email sent.");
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
  const saved = await saveMessage({ id: "", username: "Client" }, lead, { id: providerId ? idFrom("email:" + providerId) : undefined, channel: "email", direction: "in", subject: String(parsed.subject || "").slice(0, 200),
    body: body || "[empty message]", providerId, status: "received", at: sentAt });
  if (saved) await addEvent({ id: "", username: "Client" }, lead.id, "email", "Client replied by email.");
  return saved;
}

// Reads mail that arrived since the last check, from every mailbox. Called while staff work, at most
// once every two minutes for each mailbox. Messages stay unread, so the person sees them in Titan too.
export async function fetchMail() {
  const due = [];
  for (const mail of await allMailboxes()) {
    const row = await database().prepare("SELECT value FROM settings WHERE key = ?").get("mail_state:" + mail.address);
    let state = {};
    try { state = JSON.parse(row?.value || "{}"); } catch {}
    const checked = state.checkedAt ? Date.parse(state.checkedAt) : 0;
    if (Date.now() - checked >= 120000) due.push({ mail, row, state, checked });
  }
  // The ones that waited longest first, a few at a time, so one visit never takes long.
  due.sort((a, b) => a.checked - b.checked);
  const stored = await Promise.all(due.slice(0, 5).map(readMailbox));
  return stored.reduce((sum, count) => sum + count, 0);
}

async function readMailbox({ mail, row, state }) {
  const key = "mail_state:" + mail.address;
  const claimed = JSON.stringify({ ...state, checkedAt: now() });
  // Two people asking at the same moment: only the one whose change lands does the work.
  const { changes } = row ? await database().prepare("UPDATE settings SET value = ? WHERE key = ? AND value = ?").run(claimed, key, row.value)
    : await database().prepare("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)").run(key, claimed);
  if (!changes) return 0;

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
      await writeSetting(key, JSON.stringify({ validity, uid: last, checkedAt: now() }));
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
  const person = lead?.assignedTo && await database().prepare("SELECT id, username, name, workPhone FROM users WHERE id = ? AND active = 1 AND role = 'care_executive'").get(lead.assignedTo);
  if (!person) return [];
  const system = { id: "", username: "Ovira (automatic)" };
  const values = await valuesFor(person, lead);
  const sent = [];
  const attempt = async (label, send) => {
    try { await send(); sent.push(label); } catch (error) { console.error("Assignment " + label + " failed: " + error.message); }
  };
  const { whatsappTemplate, smsText, emailSubject, emailBody } = settings.assignment;
  // Everything comes from the executive's own number and mailbox, so the client can answer them directly.
  const config = await whatsappFor(person.id, await telephonyConfig());
  if (whatsappTemplate && whatsappReady(config)) await attempt("WhatsApp", async () => {
    const to = toE164(lead.phone).slice(1);
    if (!to || !values.number) throw new Error("a number is missing");
    const waMessageId = await sendToMeta(config, { to, type: "template", template: {
      name: whatsappTemplate, language: { code: config.whatsapp.templateLanguage },
      components: [{ type: "body", parameters: [values.client, values.executive, values.number].map(text => ({ type: "text", text })) }],
    } });
    await database().prepare(`INSERT INTO whatsapp_messages (id, leadId, userId, username, direction, templateName, body, waMessageId, numberId, status, at)
      VALUES (?, ?, '', ?, 'out', ?, ?, ?, ?, 'sent', ?)`).run(randomUUID(), lead.id, system.username, whatsappTemplate, "Template: " + whatsappTemplate, waMessageId, config.whatsapp.phoneNumberId, now());
  });
  // Needs a locked company phone to send it.
  const phone = smsText && await database().prepare("SELECT 1 AS found FROM staff_devices WHERE userId = ? AND status = 'approved' AND reportedLock = 'full'").get(person.id);
  if (phone) await attempt("SMS", () => queueSms(person, lead, fill(smsText, values), system));
  if (lead.email && emailSubject && emailBody && await mailboxReady(person.id)) {
    await attempt("email", () => deliverMail(person, lead, { subject: fill(emailSubject, values), text: fill(emailBody, values) }, system));
  }
  if (sent.length) await addEvent(system, lead.id, "note", "Client told that " + values.executive + " will look after them (" + sent.join(", ") + ").");
  return sent;
}
