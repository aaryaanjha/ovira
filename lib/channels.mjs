// Which WhatsApp number and mailbox a person writes to clients from: their own, set on their account
// under Staff, or the office's (WhatsApp & email) when they have none.
import { database } from "./database.mjs";

const blankSettings = {
  mail: { address: "", password: "", imapHost: "imap.titan.email", imapPort: 993, smtpHost: "smtp.titan.email", smtpPort: 465, secure: true },
  assignment: {
    enabled: true, whatsappTemplate: "",
    smsText: "Hello {client}, this is {executive} from Ovira. I will help you from here and will call you soon. You can call me on this number at any time.",
    emailSubject: "Your contact person at Ovira",
    emailBody: "Hello {client},\n\n{executive} from Ovira will help you from here and will call you soon from {number}. You can call the same number if you need anything.\n\nTeam Ovira",
  },
};

export async function readMessageSettings() {
  const row = await database().prepare("SELECT value FROM settings WHERE key = 'client_messages'").get();
  let saved = {};
  try { saved = row ? JSON.parse(row.value) : {}; } catch { saved = {}; }
  return {
    mail: { ...blankSettings.mail, ...(saved.mail || {}) },
    assignment: { ...blankSettings.assignment, ...(saved.assignment || {}) },
  };
}

const channelsOf = async userId => userId
  ? await database().prepare("SELECT waNumber, waNumberId, mailAddress, mailPassword FROM users WHERE id = ?").get(userId) : null;

// The WhatsApp settings with this person's own number in them. All numbers belong to one Meta business
// account, so the access token, app secret and templates are shared.
export async function whatsappFor(userId, config) {
  const person = await channelsOf(userId);
  return person?.waNumberId
    ? { ...config, whatsapp: { ...config.whatsapp, phoneNumberId: person.waNumberId, displayNumber: person.waNumber } } : config;
}

export async function mailboxFor(userId) {
  const { mail } = await readMessageSettings();
  const person = await channelsOf(userId);
  return person?.mailAddress ? { ...mail, address: person.mailAddress, password: person.mailPassword } : mail;
}

export const mailReady = mail => Boolean(mail.address && mail.password);

// Every mailbox client replies can arrive in.
export async function allMailboxes() {
  const { mail } = await readMessageSettings();
  const people = await database().prepare("SELECT mailAddress, mailPassword FROM users WHERE active = 1 AND mailAddress <> '' AND mailPassword <> ''").all();
  const boxes = [mail, ...people.map(person => ({ ...mail, address: person.mailAddress, password: person.mailPassword }))].filter(mailReady);
  return [...new Map(boxes.map(box => [box.address, box])).values()];
}
