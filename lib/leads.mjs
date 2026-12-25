// Enquiries ("leads"): one record per person, with the appointment details on the same record.
// Every function that returns lead details takes the signed-in user and only returns what that
// user's role may see (see lib/roles.mjs).
import { randomUUID } from "node:crypto";
import { database, hasPersistentDatabase, newReferralId, phoneKey } from "./database.mjs";
import {
  appointmentStatuses, closedLeadStatuses, contactKinds, istDay, istDayStart, istInputToIso, leadStatuses,
  lostReasons, manualSources, notInterestedReasons, partnerHiddenStatuses, partnerStatuses,
} from "./content.mjs";
import { can, handlesEnquiries, leadStaffRoles, phoneFor } from "./roles.mjs";
import { hideContactsFor } from "./privacy.mjs";
import { audit } from "./audit.mjs";
import { alertLater, later } from "./notify.mjs";
import { pushNewEnquiry } from "./push.mjs";
import { ForbiddenError, InputError, optionalText, requiredText } from "./validation.mjs";

export { ForbiddenError };

const now = () => new Date().toISOString();
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const emailValid = text => !text || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text);
export const phoneValid = text => /^\+?[\d ().-]+$/.test(text) && /^\d{10,15}$/.test(text.replace(/\D/g, ""));
const isConverted = lead => lead.status === "Appointment Booked" || ["Confirmed", "Completed"].includes(lead.appointmentStatus);

export function hasAppointmentStorage() {
  return hasPersistentDatabase();
}

async function getSetting(key, fallback = "") {
  const row = await database().prepare("SELECT value FROM settings WHERE key = ?").get(key);
  return row ? row.value : fallback;
}

export async function adminSettings() {
  return { autoAssign: (await getSetting("auto_assign", "0")) === "1" };
}

export async function saveAdminSettings(user, data) {
  const value = data.autoAssign === true || data.autoAssign === "true" || data.autoAssign === "on" ? "1" : "0";
  await database().prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('auto_assign', ?)").run(value);
  await database().prepare("UPDATE settings SET value = ? WHERE key = 'auto_assign'").run(value);
  await audit(user, "settings.update", "auto_assign", value);
  return adminSettings();
}

// Picks the active employee with the fewest open enquiries ("in turn"). Never a care executive: the
// office calls the client and confirms first.
async function autoAssignee() {
  if ((await getSetting("auto_assign", "0")) !== "1") return "";
  const [row] = await database().prepare(`SELECT users.id, (SELECT COUNT(*) FROM leads WHERE leads.assignedTo = users.id
    AND leads.status NOT IN ('Closed', 'Not Interested')) AS count FROM users WHERE users.role = 'employee' AND users.active = 1
    ORDER BY count, users.lastLoginAt DESC LIMIT 1`).all();
  return row?.id || "";
}

export async function addEvent(user, leadId, kind, text) {
  await database().prepare("INSERT INTO lead_events (id, leadId, at, userId, username, kind, text) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(randomUUID(), leadId, now(), user?.id || "", user?.username || "Website", kind, String(text).slice(0, 2000));
}

async function duplicateOf(phone) {
  const row = await database().prepare("SELECT referralId FROM leads WHERE phoneKey = ? AND anonymized = 0 ORDER BY createdAt LIMIT 1")
    .get(phoneKey(phone));
  return row?.referralId || "";
}

async function uniqueReferralId() {
  for (;;) {
    const id = newReferralId();
    if (!await database().prepare("SELECT 1 AS taken FROM leads WHERE referralId = ?").get(id)) return id;
  }
}

function contactDetails(data) {
  const name = requiredText(data, "name", 120);
  const phone = requiredText(data, "phone", 40);
  const email = optionalText(data, "email", 254);
  const contact = optionalText(data, "contact", 10) || "Phone";
  if (!phoneValid(phone)) throw new InputError("Please enter a valid phone number.");
  if (!emailValid(email) || (contact === "Email" && !email)) throw new InputError("Please enter a valid email address.");
  if (!["Phone", "WhatsApp", "Email"].includes(contact)) throw new InputError("Please choose a valid contact method.");
  const address = optionalText(data, "address", 250);
  const message = optionalText(data, "message", 1000);
  const preferredDate = optionalText(data, "preferredDate", 10);
  const preferredTime = optionalText(data, "preferredTime", 40);
  if (preferredDate) {
    const parsedDate = Date.parse(preferredDate + "T00:00:00Z");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(preferredDate) || Number.isNaN(parsedDate) ||
      new Date(parsedDate).toISOString().slice(0, 10) !== preferredDate) throw new InputError("Choose a valid preferred date.");
  }
  if (preferredTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(preferredTime)) throw new InputError("Choose a valid preferred time.");
  return { name, phone, email, contact, address, message, preferredDate, preferredTime };
}

async function insertLead(lead) {
  await database().prepare(`INSERT OR IGNORE INTO leads (id, createdAt, name, phone, email, address, contact, message, consent,
    status, notes, updatedAt, source, preferredDate, preferredTime, appointmentStatus, assignedTo, referralId, referrer,
    utmSource, utmMedium, utmCampaign, phoneKey, duplicateOf, adClickId, adClickType, assignedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 'New', '', ?, ?, ?, ?,
    'New Request', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(lead.id, lead.createdAt, lead.name, lead.phone, lead.email, lead.address,
    lead.contact, lead.message, lead.createdAt, lead.source, lead.preferredDate, lead.preferredTime, lead.assignedTo,
    lead.referralId, lead.referrer, lead.utmSource, lead.utmMedium, lead.utmCampaign, phoneKey(lead.phone), lead.duplicateOf,
    lead.adClickId || "", lead.adClickType || "", lead.assignedTo ? now() : "");
}

// Tells the client which care executive will look after them (WhatsApp, SMS and email).
// Runs after the answer has gone out and never blocks an assignment.
function announceAssignment(leadId) {
  later(async () => (await import("./client-messages.mjs")).announceAssignment(leadId), "Assignment message");
}

// Google Ads click IDs are URL-safe base64-like strings; anything else is dropped.
const adClickTypes = ["gclid", "gbraid", "wbraid"];
export function cleanAdClick(data) {
  const type = typeof data.adClickType === "string" && adClickTypes.includes(data.adClickType) ? data.adClickType : "";
  const id = typeof data.adClickId === "string" && /^[A-Za-z0-9_-]{10,200}$/.test(data.adClickId) ? data.adClickId : "";
  return type && id ? { adClickType: type, adClickId: id } : { adClickType: "", adClickId: "" };
}

const cleanTag = (data, name) => optionalText({ [name]: typeof data[name] === "string" ? data[name].slice(0, 100) : "" }, name, 100)
  .replace(/[^\w .:/+-]/g, "");

// A request from the public appointment or question form.
export async function newLead(data) {
  const id = requiredText(data, "id", 36);
  if (!uuidPattern.test(id)) throw new InputError("Invalid request ID. Reload the form and try again.");
  if (typeof data.contact !== "string" || !data.contact.trim()) throw new InputError("Please choose how we should contact you.");
  const details = contactDetails(data);
  if (details.preferredDate) {
    // Visitors pick a day from today on, within a year. Yesterday (IST) is allowed for slow clocks and
    // time zones. Staff entry and imports keep accepting past dates for older enquiries.
    const day = Date.parse(details.preferredDate + "T00:00:00Z"), today = Date.parse(istDay(Date.now()) + "T00:00:00Z");
    if (day < today - 86400000 || day > today + 366 * 86400000) {
      throw new InputError("Choose a preferred date from today onwards, within the next year.");
    }
  }
  if (data.consent !== true) throw new InputError("Please agree to the Terms and Privacy Policy.");
  // Honeypot: hidden from people, so only bots fill it. Not called "website", which browsers autofill.
  if (data.hp_nickname) return;
  if (await database().prepare("SELECT 1 AS present FROM leads WHERE id = ?").get(id)) return;
  const page = typeof data.page === "string" && /^\/[\w\-/.]{0,199}$/.test(data.page) ? data.page : "/contact";
  let referrer = "";
  try { if (data.referrer) referrer = new URL(String(data.referrer).slice(0, 500)).hostname; } catch {}
  const lead = {
    id, createdAt: now(), ...details, source: page, referrer,
    utmSource: cleanTag(data, "utmSource"), utmMedium: cleanTag(data, "utmMedium"), utmCampaign: cleanTag(data, "utmCampaign"),
    ...cleanAdClick(data),
    referralId: await uniqueReferralId(), duplicateOf: await duplicateOf(details.phone), assignedTo: await autoAssignee(),
  };
  await insertLead(lead);
  // Never tell a visitor "received" unless the enquiry can be read back. Sending again is safe: the
  // form repeats the same ID.
  const saved = await database().prepare("SELECT id FROM leads WHERE id = ?").get(id);
  if (saved?.id !== id) throw new Error("Enquiry could not be confirmed after saving.");
  later(pushNewEnquiry, "Enquiry alert");
  alertLater("New enquiry " + lead.referralId, [
    "A new enquiry arrived from " + page + (lead.utmCampaign ? " (campaign " + lead.utmCampaign + ")" : "") + ".",
    lead.duplicateOf ? "The same phone number enquired before as " + lead.duplicateOf + "." : "",
    lead.assignedTo ? "It was assigned automatically." : "It is not assigned yet.",
  ].filter(Boolean));
}

// An enquiry typed in by staff (phone call, walk-in, event).
export async function addLead(user, data) {
  if (!can(user, "leads.add")) throw new ForbiddenError();
  const details = contactDetails(data);
  const source = requiredText(data, "source", 40);
  if (!manualSources.includes(source)) throw new InputError("Choose where this enquiry came from.");
  if (data.consent !== true && data.consent !== "on" && data.consent !== "true") {
    throw new InputError("Confirm that the person agreed to be contacted.");
  }
  const duplicate = await duplicateOf(details.phone);
  if (duplicate && data.allowDuplicate !== true && data.allowDuplicate !== "true") {
    throw new InputError("This phone number already has an enquiry (" + duplicate + "). Tick \"Save anyway\" if this is a new enquiry.");
  }
  const assignedTo = ["employee", "care_executive"].includes(user.role) ? user.id : await autoAssignee();
  const lead = {
    id: randomUUID(), createdAt: now(), ...details, source, referrer: "", utmSource: "", utmMedium: "", utmCampaign: "",
    referralId: await uniqueReferralId(), duplicateOf: duplicate, assignedTo,
  };
  await insertLead(lead);
  if (!handlesEnquiries(user)) later(pushNewEnquiry, "Enquiry alert");
  await addEvent(user, lead.id, "note", "Added by hand (" + source + ").");
  await audit(user, "lead.add", lead.referralId, source);
  return { referralId: lead.referralId };
}

function scope(user) {
  if (can(user, "leads.viewAll")) return { sql: "anonymized = 0", params: [] };
  if (can(user, "leads.viewAssigned")) return { sql: "anonymized = 0 AND assignedTo = ?", params: [user.id] };
  throw new ForbiddenError();
}

function filters(user, query) {
  const { sql, params } = scope(user);
  const where = [sql];
  const values = [...params];
  const text = String(query.q || "").trim().toLowerCase().slice(0, 100);
  if (text) {
    const digits = text.replace(/\D/g, "");
    // Searching by part of a hidden number or email would let someone work it out piece by piece, so
    // without those permissions only a complete number or address finds its enquiry.
    const byEmail = can(user, "leads.seeEmail"), byPhone = can(user, "leads.viewAll") || can(user, "leads.seePhone");
    // A client may have typed a number into the name field; it is hidden there too.
    const byName = can(user, "leads.seePhone") || !/[@\p{Nd}]/u.test(text);
    where.push("(" + (byName ? "LOWER(name) LIKE ? OR " : "") + "LOWER(referralId) LIKE ? OR LOWER(email) " + (byEmail ? "LIKE" : "=") + " ?" +
      (digits.length >= (byPhone ? 3 : 10) ? " OR phoneKey LIKE ?" : "") + ")");
    values.push(...(byName ? ["%" + text + "%"] : []), "%" + text + "%", byEmail ? "%" + text + "%" : text,
      ...(digits.length >= (byPhone ? 3 : 10) ? [byPhone ? "%" + digits + "%" : digits.slice(-10)] : []));
  }
  if (leadStatuses.includes(query.status)) { where.push("status = ?"); values.push(query.status); }
  if (appointmentStatuses.includes(query.appointmentStatus)) { where.push("appointmentStatus = ?"); values.push(query.appointmentStatus); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(query.from || "")) { where.push("createdAt >= ?"); values.push(istDayStart(query.from)); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(query.to || "")) {
    where.push("createdAt < ?");
    values.push(new Date(Date.parse(istDayStart(query.to)) + 86400000).toISOString());
  }
  if (can(user, "leads.viewAll") && query.assigned) {
    if (query.assigned === "none") where.push("assignedTo = ''");
    else { where.push("assignedTo = ?"); values.push(query.assigned === "me" ? user.id : String(query.assigned).slice(0, 36)); }
  }
  if (can(user, "leads.viewAll") && query.partner) { where.push("partnerId = ?"); values.push(String(query.partner).slice(0, 36)); }
  if (query.followUp === "due") {
    where.push("followUpAt <> '' AND followUpAt <= ? AND status NOT IN ('Closed', 'Not Interested')");
    values.push(new Date(Date.parse(istDayStart(istDay(Date.now()))) + 86400000).toISOString());
  }
  if (query.duplicates === "1") where.push("duplicateOf <> ''");
  return { clause: " WHERE " + where.join(" AND "), values };
}

const orderBy = sort => sort === "oldest" ? " ORDER BY createdAt ASC" :
  sort === "followup" ? " ORDER BY CASE WHEN followUpAt = '' THEN 1 ELSE 0 END, followUpAt ASC, createdAt DESC" : " ORDER BY createdAt DESC";

const listColumns = `id, referralId, createdAt, updatedAt, name, phone, email, address, contact, source, utmCampaign,
  preferredDate, preferredTime, status, appointmentStatus, assignedTo, partnerId, partnerStatus, followUpAt, lostReason, duplicateOf`;

export async function listLeads(user, query = {}, ip = "") {
  const { clause, values } = filters(user, query);
  const pageSize = 25;
  const page = Math.max(0, Math.min(10000, Number.parseInt(query.page, 10) || 0));
  const total = Number((await database().prepare("SELECT COUNT(*) AS count FROM leads" + clause).get(...values)).count);
  const items = await database().prepare("SELECT " + listColumns + " FROM leads" + clause + orderBy(query.sort) + " LIMIT ? OFFSET ?")
    .all(...values, pageSize, page * pageSize);
  const counts = await database().prepare("SELECT status, COUNT(*) AS count FROM leads WHERE " + scope(user).sql + " GROUP BY status")
    .all(...scope(user).params);
  await audit(user, "leads.list", "page " + (page + 1), items.length + " of " + total + " shown" + (query.q ? ", with a search" : "") + (query.status ? ", status " + query.status : ""), ip);
  for (const item of items) {
    item.phone = phoneFor(user, item.phone);
    item.name = hideContactsFor(user, item.name);
    item.address = hideContactsFor(user, item.address);
    if (!can(user, "leads.seeEmail")) item.email = "";
  }
  return { items, total, page, pageSize, counts: Object.fromEntries(counts.map(row => [row.status, Number(row.count)])) };
}

async function leadFor(user, id) {
  const lead = await database().prepare("SELECT * FROM leads WHERE id = ? AND anonymized = 0").get(requiredText({ id }, "id", 36));
  if (!lead) throw new InputError("This enquiry no longer exists.");
  if (!can(user, "leads.viewAll") && !(can(user, "leads.viewAssigned") && lead.assignedTo === user.id)) throw new ForbiddenError();
  return lead;
}

// A lead this person may contact: one they can open, or a referral their clinic has accepted.
export async function contactLead(user, id) {
  const lead = await database().prepare("SELECT * FROM leads WHERE id = ? AND anonymized = 0").get(requiredText({ id }, "id", 36));
  if (!lead) throw new InputError("This enquiry no longer exists.");
  const staff = can(user, "leads.viewAll") || (can(user, "leads.viewAssigned") && lead.assignedTo === user.id);
  const partner = can(user, "partner.portal") && lead.partnerId === user.id && !partnerHiddenStatuses.includes(lead.partnerStatus);
  if (!staff && !partner) throw new ForbiddenError();
  return lead;
}

export async function leadDetail(user, id, ip = "") {
  const lead = await leadFor(user, id);
  const events = await database().prepare("SELECT id, at, username, kind, text FROM lead_events WHERE leadId = ? ORDER BY at DESC").all(lead.id);
  // Booking messages and reminders. No messaging service is set up for them, so they are only listed.
  const messages = await database().prepare("SELECT id, kind, channel, sendAt, body FROM lead_messages WHERE leadId = ? ORDER BY sendAt, channel").all(lead.id);
  for (const message of messages) message.body = hideContactsFor(user, message.body);
  await audit(user, "lead.view", lead.referralId, "", ip);
  const { notes, phoneKey: _key, ...rest } = lead;
  for (const event of events) event.text = hideContactsFor(user, event.text);
  return { ...rest, name: hideContactsFor(user, lead.name), address: hideContactsFor(user, lead.address), message: hideContactsFor(user, lead.message),
    phone: phoneFor(user, lead.phone), email: can(user, "leads.seeEmail") ? lead.email : "", events, messages,
    visitPlace: hideContactsFor(user, lead.visitPlace) };
}

async function validAssignee(id, rolesAllowed) {
  if (!id) return true;
  const row = await database().prepare("SELECT role, active FROM users WHERE id = ?").get(id);
  return Boolean(row && Number(row.active) && rolesAllowed.includes(row.role));
}

const isExecutive = id => validAssignee(id, ["care_executive"]).then(valid => valid && id !== "");

// A lead given to a care executive stays theirs until it is closed. Only an admin can move it.
export const isAdmin = user => ["owner", "manager"].includes(user.role);
async function keepWithExecutive(user, currentOwner) {
  if (!currentOwner || isAdmin(user)) return;
  const row = await database().prepare("SELECT role, active FROM users WHERE id = ?").get(currentOwner);
  if (row?.role === "care_executive" && Number(row.active)) throw new InputError("This client stays with their care executive. Only an admin can move them.");
}

async function personName(id) {
  const row = await database().prepare("SELECT username, name, organization FROM users WHERE id = ?").get(id);
  return row ? row.organization || row.name || row.username : "someone";
}

export async function updateLead(user, data) {
  const lead = await leadFor(user, data.id);
  if (requiredText(data, "updatedAt", 40) !== lead.updatedAt) {
    throw new InputError("Someone else changed this enquiry. Refresh before editing.");
  }
  const next = { ...lead };
  const changes = [];
  if (data.status !== undefined && data.status !== lead.status) {
    if (!leadStatuses.includes(data.status)) throw new InputError("Choose a valid lead status.");
    next.status = data.status;
    changes.push("Status: " + lead.status + " → " + data.status);
  }
  if (closedLeadStatuses.includes(next.status)) {
    const reason = data.lostReason !== undefined ? String(data.lostReason) : lead.lostReason;
    if (!(next.status === "Closed" ? lostReasons : notInterestedReasons).includes(reason)) throw new InputError("Choose a reason before marking this enquiry " + next.status + ".");
    if (reason !== lead.lostReason) changes.push("Reason: " + reason);
    next.lostReason = reason;
  } else next.lostReason = "";
  if (data.appointmentStatus !== undefined && data.appointmentStatus !== lead.appointmentStatus) {
    if (!appointmentStatuses.includes(data.appointmentStatus)) throw new InputError("Choose a valid appointment status.");
    next.appointmentStatus = data.appointmentStatus;
    changes.push("Appointment: " + lead.appointmentStatus + " → " + data.appointmentStatus);
  }
  if (data.followUpAt !== undefined) {
    const followUpAt = istInputToIso(String(data.followUpAt));
    if (followUpAt === null) throw new InputError("Choose a valid follow-up date and time.");
    if (followUpAt !== lead.followUpAt) changes.push(followUpAt ? "Follow-up set" : "Follow-up cleared");
    next.followUpAt = followUpAt;
  }
  if (data.confirm === true && !lead.confirmedAt) {
    if (!handlesEnquiries(user)) throw new ForbiddenError();
    next.confirmedAt = now();
    next.confirmedBy = user.id;
    changes.push("Confirmed with the client by phone");
  }
  if (data.assignedTo !== undefined && data.assignedTo !== lead.assignedTo) {
    if (!can(user, "leads.assign")) throw new ForbiddenError();
    if (!await validAssignee(data.assignedTo, leadStaffRoles)) throw new InputError("Choose an active staff member.");
    // The office talks to the client before anyone from the field team does.
    if (!next.confirmedAt && await isExecutive(data.assignedTo) && !await isExecutive(lead.assignedTo)) {
      throw new InputError("Call the client and confirm the enquiry before giving it to a care executive.");
    }
    await keepWithExecutive(user, lead.assignedTo);
    next.assignedTo = data.assignedTo;
    changes.push(data.assignedTo ? "Assigned to " + await personName(data.assignedTo) : "Unassigned");
  }
  if (data.partnerId !== undefined && data.partnerId !== lead.partnerId) {
    if (!can(user, "leads.assign")) throw new ForbiddenError();
    if (!await validAssignee(data.partnerId, ["partner"])) throw new InputError("Choose an active partner.");
    next.partnerId = data.partnerId;
    next.partnerStatus = data.partnerId ? "Sent" : "";
    changes.push(data.partnerId ? "Referred to " + await personName(data.partnerId) : "Partner referral removed");
  }
  if (!changes.length) return leadDetail(user, lead.id);
  if (next.status !== "New" && !lead.firstContactAt) next.firstContactAt = now();
  const reassigned = next.assignedTo !== lead.assignedTo;
  // Always later than the version being replaced, even within the same millisecond, so an old page is noticed.
  const savedAt = new Date(Math.max(Date.now(), Date.parse(lead.updatedAt) + 1)).toISOString();
  const result = await database().prepare(`UPDATE leads SET status = ?, lostReason = ?, appointmentStatus = ?, followUpAt = ?,
    assignedTo = ?, partnerId = ?, partnerStatus = ?, firstContactAt = ?, updatedAt = ?, assignedAt = ?, assignSeenAt = ?,
    confirmedAt = ?, confirmedBy = ? WHERE id = ? AND updatedAt = ?`)
    .run(next.status, next.lostReason, next.appointmentStatus, next.followUpAt, next.assignedTo, next.partnerId,
      next.partnerStatus, next.firstContactAt || "", savedAt, reassigned ? now() : lead.assignedAt, reassigned ? "" : lead.assignSeenAt,
      next.confirmedAt, next.confirmedBy, lead.id, lead.updatedAt);
  if (!result.changes) throw new InputError("Someone else changed this enquiry. Refresh before editing.");
  // A visit that will not happen needs no reminder.
  if (closedLeadStatuses.includes(next.status) || next.appointmentStatus === "Cancelled") {
    await database().prepare("DELETE FROM lead_messages WHERE leadId = ? AND sendAt > ?").run(lead.id, now());
    await database().prepare("UPDATE leads SET visitAt = '', visitPlace = '' WHERE id = ? AND visitAt > ?").run(lead.id, now());
  }
  await addEvent(user, lead.id, "change", changes.join(". "));
  await audit(user, "lead.update", lead.referralId, changes.join("; "));
  if (reassigned && next.assignedTo) announceAssignment(lead.id);
  return leadDetail(user, lead.id);
}

export async function addLeadNote(user, data) {
  const lead = await leadFor(user, data.leadId);
  const kind = Object.hasOwn(contactKinds, data.kind) ? data.kind : "note";
  const text = requiredText(data, "text", 2000);
  await addEvent(user, lead.id, kind, text);
  if (kind !== "note" && !lead.firstContactAt) {
    await database().prepare("UPDATE leads SET firstContactAt = ? WHERE id = ?").run(now(), lead.id);
  }
  return leadDetail(user, lead.id);
}

const csvCell = value => {
  const text = String(value ?? "");
  // A leading = + - @ (or tab / carriage return) would make Excel or Sheets run the cell as a formula.
  return '"' + (/^[=+\-@\t\r]/.test(text) ? "'" + text : text).replace(/"/g, '""') + '"';
};

export async function exportLeads(user, query = {}, ip = "") {
  if (!can(user, "leads.export")) throw new ForbiddenError();
  const { clause, values } = filters(user, query);
  const limit = 5000;
  const rows = await database().prepare("SELECT * FROM leads" + clause + orderBy(query.sort) + " LIMIT ?").all(...values, limit);
  const people = new Map((await database().prepare("SELECT id, username, organization FROM users").all())
    .map(row => [row.id, row.organization || row.username]));
  const columns = [
    ["Reference", "referralId"], ["Received (IST)", row => new Date(Date.parse(row.createdAt) + 330 * 60000).toISOString().slice(0, 16).replace("T", " ")],
    ["Name", row => hideContactsFor(user, row.name)], ["Phone", row => phoneFor(user, row.phone)], ["Email", row => can(user, "leads.seeEmail") ? row.email : ""], ["City or area", row => hideContactsFor(user, row.address)], ["Preferred contact", "contact"],
    ["Preferred date", "preferredDate"], ["Preferred time", "preferredTime"], ["Message", row => hideContactsFor(user, row.message)], ["Source", "source"],
    ["Campaign", "utmCampaign"], ["Lead status", "status"], ["Appointment status", "appointmentStatus"],
    ["Reason", "lostReason"], ["Assigned to", row => people.get(row.assignedTo) || ""], ["Partner", row => people.get(row.partnerId) || ""],
    ["Partner status", "partnerStatus"], ["Possible duplicate of", "duplicateOf"],
  ];
  const csv = [columns.map(([title]) => title), ...rows.map(row => columns.map(([, key]) => typeof key === "function" ? key(row) : row[key]))]
    .map(row => row.map(csvCell).join(",")).join("\r\n");
  await audit(user, "leads.export", rows.length + " rows", ["status " + (query.status || "any"), query.from && "from " + query.from, query.to && "to " + query.to].filter(Boolean).join(", "), ip);
  alertLater("Leads exported by " + user.username, [
    user.username + " downloaded " + rows.length + " enquiries as a CSV file.", "Time: " + now(),
    "If you did not expect this, disable the account in Staff & partners.",
  ]);
  return "﻿" + csv;
}

// Google Ads offline conversion file: one row per enquiry that came from a Google Ads click
// (gclid). Upload it in Google Ads > Goals > Conversions > Uploads. It holds only the click ID and
// the time, never a name, phone number or message. App clicks (gbraid/wbraid) cannot go in this
// file format and are left out.
export async function exportAdConversions(user, query = {}, ip = "") {
  if (!can(user, "leads.export")) throw new ForbiddenError();
  const { clause, values } = filters(user, query);
  const conversionName = String(query.conversion || "Enquiry").replace(/[^\w .:()-]/g, "").trim().slice(0, 100) || "Enquiry";
  const rows = await database().prepare("SELECT adClickId, createdAt FROM leads" + clause +
    " AND adClickType = 'gclid' AND adClickId <> '' AND anonymized = 0 ORDER BY createdAt ASC LIMIT ?").all(...values, 5000);
  const ist = iso => new Date(Date.parse(iso) + 330 * 60000).toISOString().slice(0, 19).replace("T", " ");
  const csv = [["Parameters:TimeZone=+0530"], ["Google Click ID", "Conversion Name", "Conversion Time", "Conversion Value", "Conversion Currency"],
    ...rows.map(row => [row.adClickId, conversionName, ist(row.createdAt), "", ""])]
    .map(row => row.map(csvCell).join(",")).join("\r\n");
  await audit(user, "leads.export", rows.length + " ad clicks", "Google Ads conversions", ip);
  return csv;
}

// Minimal CSV reader: quoted fields, doubled quotes, commas and line breaks inside quotes.
export function parseCsv(text) {
  const rows = [];
  let row = [], field = "", quoted = false;
  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') { field += '"'; index++; }
      else if (character === '"') quoted = false;
      else field += character;
    } else if (character === '"') quoted = true;
    else if (character === ",") { row.push(field); field = ""; }
    else if (character === "\n" || character === "\r") {
      if (character === "\r" && text[index + 1] === "\n") index++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += character;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows.filter(cells => cells.some(cell => cell.trim()));
}

export async function importLeads(user, data) {
  if (!can(user, "leads.import")) throw new ForbiddenError();
  const text = requiredText(data, "csv", 2_000_000).replace(/^﻿/, "");
  const source = manualSources.includes(data.source) ? data.source : "Other";
  const [header = [], ...rows] = parseCsv(text);
  if (rows.length > 1000) throw new InputError("Import up to 1,000 rows at a time.");
  const names = header.map(cell => cell.trim().toLowerCase());
  const column = (...options) => names.findIndex(name => options.includes(name));
  const at = {
    name: column("name", "full name"), phone: column("phone", "phone number", "mobile"), email: column("email", "email address"),
    address: column("city", "address", "city or area", "area"), message: column("message", "notes", "note"),
  };
  if (at.name < 0 || at.phone < 0) throw new InputError("The first row must name the columns, including Name and Phone.");
  const result = { added: 0, duplicates: 0, invalid: 0 };
  const seen = new Set();
  for (const cells of rows) {
    const value = key => at[key] < 0 ? "" : String(cells[at[key]] || "").trim();
    let details;
    try {
      details = contactDetails({ name: value("name"), phone: value("phone"), email: value("email"), address: value("address"),
        message: value("message"), contact: "Phone" });
    } catch {
      result.invalid++;
      continue;
    }
    const key = phoneKey(details.phone);
    if (seen.has(key) || await duplicateOf(details.phone)) { result.duplicates++; continue; }
    seen.add(key);
    const lead = {
      id: randomUUID(), createdAt: now(), ...details, source, referrer: "", utmSource: "", utmMedium: "", utmCampaign: "import",
      referralId: await uniqueReferralId(), duplicateOf: "", assignedTo: await autoAssignee(),
    };
    await insertLead(lead);
    await addEvent(user, lead.id, "note", "Imported from a CSV file.");
    result.added++;
  }
  await audit(user, "leads.import", result.added + " added", result.duplicates + " already present, " + result.invalid + " invalid");
  return result;
}

export async function reassignLeads(user, data) {
  if (!can(user, "leads.assign")) throw new ForbiddenError();
  const from = requiredText(data, "from", 36);
  const to = optionalText(data, "to", 36);
  if (!await validAssignee(to, leadStaffRoles)) throw new InputError("Choose an active staff member.");
  await keepWithExecutive(user, from);
  const needsConfirming = await isExecutive(to) && !await isExecutive(from);
  const open = " AND status NOT IN ('Closed', 'Not Interested') AND anonymized = 0" + (needsConfirming ? " AND confirmedAt <> ''" : "");
  const moving = await database().prepare("SELECT id FROM leads WHERE assignedTo = ?" + open).all(from);
  const result = await database().prepare("UPDATE leads SET assignedTo = ?, updatedAt = ?, assignedAt = ?, assignSeenAt = '' WHERE assignedTo = ?" + open)
    .run(to, now(), to ? now() : "", from);
  if (to) for (const { id } of moving) announceAssignment(id);
  await audit(user, "leads.reassign", from + " → " + (to || "nobody"), result.changes + " enquiries");
  return { moved: result.changes };
}

const anonymizeSql = `UPDATE leads SET name = 'Removed', phone = '', email = '', address = '', message = '', notes = '',
  phoneKey = '', referrer = '', adClickId = '', visitPlace = '', reportedAt = '', anonymized = 1, updatedAt = ?`;

async function deleteConversation(leadId) {
  await (await import("./recordings.mjs")).deleteLeadRecordings(leadId);
  for (const table of ["lead_events", "whatsapp_messages", "client_messages", "lead_messages"]) {
    await database().prepare("DELETE FROM " + table + " WHERE leadId = ?").run(leadId);
  }
}

export async function anonymizeLead(user, data) {
  if (!can(user, "leads.delete")) throw new ForbiddenError();
  const lead = await leadFor(user, data.id);
  // The conversation goes first: if that fails, the enquiry is still there to try again.
  await deleteConversation(lead.id);
  await database().prepare(anonymizeSql + " WHERE id = ?").run(now(), lead.id);
  await audit(user, "lead.delete", lead.referralId, "personal details removed");
  return true;
}

export async function anonymizeOldLeads(user, data) {
  if (!can(user, "leads.delete")) throw new ForbiddenError();
  const months = Number.parseInt(data.months, 10);
  if (!Number.isInteger(months) || months < 6 || months > 120) throw new InputError("Choose between 6 and 120 months.");
  const cutoff = new Date(Date.now() - months * 30.44 * 86400000).toISOString();
  const ids = await database().prepare(`SELECT id FROM leads WHERE anonymized = 0 AND status IN ('Closed', 'Not Interested')
    AND updatedAt < ?`).all(cutoff);
  for (const { id } of ids) {
    await deleteConversation(id);
    await database().prepare(anonymizeSql + " WHERE id = ?").run(now(), id);
  }
  await audit(user, "leads.retention", months + " months", ids.length + " enquiries cleared");
  return { cleared: ids.length };
}

// ---- The office team's desk: call, confirm, assign ----

const executives = "SELECT id FROM users WHERE role = 'care_executive'";
const deskStages = {
  call: "confirmedAt = '' AND assignedTo NOT IN (" + executives + ") AND (followUpAt = '' OR followUpAt <= ?)",
  later: "confirmedAt = '' AND assignedTo NOT IN (" + executives + ") AND followUpAt > ?",
  assign: "confirmedAt <> '' AND assignedTo NOT IN (" + executives + ")",
  field: "assignedTo IN (" + executives + ")",
  // What an executive has reported and the backend has not yet checked with the client.
  check: "reportedAt <> ''",
};
// A closed deal is still checked, so that stage also lists closed enquiries.
const deskWhere = stage => "anonymized = 0 AND " + (stage === "check" ? "" : "status NOT IN ('Closed', 'Not Interested') AND ") + deskStages[stage];
const deskValues = stage => deskStages[stage].includes("?") ? [now()] : [];

export async function desk(user, query = {}, ip = "") {
  if (!handlesEnquiries(user)) throw new ForbiddenError();
  if (query.id) {
    const lead = await leadDetail(user, query.id, ip);
    // The office calls from an ordinary phone, so it needs the number.
    return { ...lead, number: can(user, "leads.seePhone") ? lead.phone : "" };
  }
  const stage = Object.hasOwn(deskStages, query.stage) ? query.stage : "call";
  const counts = {};
  for (const key of Object.keys(deskStages)) {
    counts[key] = Number((await database().prepare("SELECT COUNT(*) AS count FROM leads WHERE " + deskWhere(key)).get(...deskValues(key))).count);
  }
  const items = await database().prepare(`SELECT id, referralId, name, phone, address, contact, source, status, createdAt, followUpAt, assignedTo, assignedAt, assignSeenAt, duplicateOf, reportedAt
    FROM leads WHERE ${deskWhere(stage)} ORDER BY ${stage === "field" ? "assignedAt DESC" : stage === "later" ? "followUpAt" : stage === "check" ? "reportedAt" : "createdAt"} LIMIT 100`).all(...deskValues(stage));
  const load = await database().prepare(`SELECT users.id, users.name, users.username, users.workPhone,
      (SELECT COUNT(*) FROM leads WHERE leads.assignedTo = users.id AND leads.anonymized = 0 AND leads.status NOT IN ('Closed', 'Not Interested')) AS open,
      (SELECT COUNT(*) FROM shifts WHERE shifts.userId = users.id AND shifts.endedAt = '') AS working
    FROM users WHERE users.role = 'care_executive' AND users.active = 1 ORDER BY users.name, users.username`).all();
  const names = new Map(load.map(row => [row.id, row.name || row.username]));
  await audit(user, "leads.list", "desk: " + stage, items.length + " shown", ip);
  return {
    stage, counts, lostReasons: notInterestedReasons,
    items: items.map(item => ({ ...item, phone: phoneFor(user, item.phone), executive: names.get(item.assignedTo) || "" })),
    executives: load.map(row => ({ id: row.id, name: row.name || row.username, open: Number(row.open), onShift: Number(row.working) > 0, hasSim: Boolean(row.workPhone) })),
  };
}

// What came out of the office's call, saved in one step.
export async function deskResult(user, data) {
  if (!handlesEnquiries(user)) throw new ForbiddenError();
  const lead = await leadFor(user, data.id);
  const note = optionalText(data, "note", 1000);
  const inHours = hours => new Date(Date.now() + (330 + hours * 60) * 60000).toISOString().slice(0, 16);
  let change;
  if (data.result === "no-answer") change = { status: lead.status === "New" ? "Follow-up Required" : lead.status, followUpAt: data.followUpAt || inHours(2) };
  else if (data.result === "later") {
    if (!data.followUpAt) throw new InputError("Choose when to call again.");
    change = { status: "Follow-up Required", followUpAt: data.followUpAt };
  } else if (data.result === "not-interested") change = { status: "Not Interested", lostReason: data.lostReason || "" };
  else if (data.result === "confirmed") {
    if (data.assignedTo && !await isExecutive(data.assignedTo)) throw new InputError("Choose an active care executive.");
    change = { confirm: true, status: ["New", "Follow-up Required"].includes(lead.status) ? "Contacted" : lead.status, followUpAt: data.followUpAt || "",
      ...(data.assignedTo ? { assignedTo: data.assignedTo } : {}) };
  } else throw new InputError("Choose what happened on the call.");
  const saved = await updateLead(user, { id: lead.id, updatedAt: data.updatedAt, ...change });
  const words = { "no-answer": "No answer", later: "Asked to call later", "not-interested": "Not interested", confirmed: "Confirmed" }[data.result];
  // Already confirmed and only being handed over: that is not another call.
  if (!lead.confirmedAt || data.result !== "confirmed") await addEvent(user, lead.id, "call", "Office called: " + words + "." + (note ? " " + note : ""));
  else if (note) await addEvent(user, lead.id, "note", note);
  return { referralId: saved.referralId, assigned: Boolean(change.assignedTo) };
}

// For the badge and sound while a portal is open. Counts only.
export async function enquiryAlerts(user) {
  if (!handlesEnquiries(user)) return { waiting: 0, newest: "" };
  const row = await database().prepare("SELECT COUNT(*) AS count, MAX(createdAt) AS newest FROM leads WHERE " + deskWhere("call")).get(...deskValues("call"));
  return { waiting: Number(row.count), newest: row.newest || "" };
}

// ---- Partner portal ----

function partnerView(lead, user) {
  const hidden = partnerHiddenStatuses.includes(lead.partnerStatus);
  return {
    id: lead.id, referralId: lead.referralId, sentAt: lead.updatedAt, updatedAt: lead.updatedAt,
    name: hidden ? lead.name.split(/\s+/)[0] : lead.name, city: lead.address,
    preferredDate: lead.preferredDate, preferredTime: lead.preferredTime, contact: lead.contact,
    phone: hidden ? "" : phoneFor(user, lead.phone),
    canWhatsApp: !hidden && can(user, "whatsapp.send"), email: hidden || !can(user, "leads.seeEmail") ? "" : lead.email,
    message: hidden ? "" : lead.message,
    partnerStatus: lead.partnerStatus,
  };
}

export async function partnerLeads(user, ip = "") {
  if (!can(user, "partner.portal")) throw new ForbiddenError();
  const rows = await database().prepare("SELECT * FROM leads WHERE partnerId = ? AND anonymized = 0 ORDER BY createdAt DESC LIMIT 500").all(user.id);
  await audit(user, "partner.list", rows.length + " referrals", "", ip);
  return rows.map(row => partnerView(row, user));
}

export async function partnerUpdate(user, data) {
  if (!can(user, "partner.portal")) throw new ForbiddenError();
  const lead = await database().prepare("SELECT * FROM leads WHERE id = ? AND partnerId = ? AND anonymized = 0")
    .get(requiredText(data, "id", 36), user.id);
  if (!lead) throw new InputError("This referral is no longer available.");
  const status = requiredText(data, "partnerStatus", 30);
  if (!partnerStatuses.includes(status) || status === "Sent") throw new InputError("Choose a valid update.");
  if (lead.partnerStatus === "Declined") throw new InputError("This referral was declined.");
  const note = optionalText(data, "note", 1000);
  await database().prepare("UPDATE leads SET partnerStatus = ?, updatedAt = ? WHERE id = ?").run(status, now(), lead.id);
  await addEvent(user, lead.id, "partner", "Partner update: " + status + (note ? ". " + note : ""));
  await audit(user, "partner.update", lead.referralId, status);
  return partnerView({ ...lead, partnerStatus: status, updatedAt: now() }, user);
}

// ---- Dashboard and reports ----

export async function dashboard(user) {
  if (!can(user, "dashboard.view")) throw new ForbiddenError();
  const { sql, params } = scope(user);
  const start = istDayStart(istDay(Date.now() - 13 * 86400000));
  const recent = await database().prepare("SELECT createdAt FROM leads WHERE " + sql + " AND createdAt >= ?").all(...params, start);
  const byDay = new Map();
  for (const row of recent) byDay.set(istDay(row.createdAt), (byDay.get(istDay(row.createdAt)) || 0) + 1);
  const count = async (extra, ...values) => Number((await database().prepare("SELECT COUNT(*) AS count FROM leads WHERE " + sql + extra)
    .get(...params, ...values)).count);
  const endOfToday = new Date(Date.parse(istDayStart(istDay(Date.now()))) + 86400000).toISOString();
  const statuses = await database().prepare("SELECT status, COUNT(*) AS count FROM leads WHERE " + sql + " GROUP BY status ORDER BY status").all(...params);
  return {
    summary: {
      totalLeads: await count(""),
      newLeads: await count(" AND status = 'New'"),
      followUpsDue: await count(" AND followUpAt <> '' AND followUpAt < ? AND status NOT IN ('Closed', 'Not Interested')", endOfToday),
      appointmentsPending: await count(" AND appointmentStatus IN ('New Request', 'Contacted') AND status NOT IN ('Closed', 'Not Interested')"),
    },
    leadStatuses: statuses.map(row => ({ status: row.status, count: Number(row.count) })),
    leadsByDay: [...byDay].map(([day, value]) => ({ day, count: value })),
    recentLeads: (await database().prepare("SELECT id, referralId, name, createdAt, status FROM leads WHERE " + sql + " ORDER BY createdAt DESC LIMIT 5").all(...params))
      .map(row => ({ ...row, name: hideContactsFor(user, row.name) })),
    recentBlogs: can(user, "content.publish")
      ? await database().prepare("SELECT id, slug, title, updatedAt FROM posts WHERE status = 'Published' ORDER BY updatedAt DESC LIMIT 5").all() : [],
    awaitingReview: can(user, "content.publish")
      ? Number((await database().prepare("SELECT (SELECT COUNT(*) FROM posts WHERE status = 'Needs Review') + (SELECT COUNT(*) FROM myths WHERE status = 'Needs Review') + (SELECT COUNT(*) FROM testimonials WHERE status = 'Needs Review') AS count").get()).count) : 0,
  };
}

export async function reports(user, query = {}) {
  if (!can(user, "reports.view")) throw new ForbiddenError();
  const days = [30, 90, 365].includes(Number(query.days)) ? Number(query.days) : 0;
  const since = days ? new Date(Date.now() - days * 86400000).toISOString() : "";
  const rows = await database().prepare(`SELECT createdAt, firstContactAt, status, appointmentStatus, source, utmSource, utmCampaign,
    assignedTo, partnerId, partnerStatus, lostReason FROM leads WHERE anonymized = 0` + (since ? " AND createdAt >= ?" : "") + " LIMIT 50000")
    .all(...(since ? [since] : []));
  const people = new Map((await database().prepare("SELECT id, username, name, organization FROM users").all())
    .map(row => [row.id, row.organization || row.name || row.username]));
  const group = keyOf => {
    const groups = new Map();
    for (const row of rows) {
      const key = keyOf(row);
      if (key === null) continue;
      const entry = groups.get(key) || { name: key, leads: 0, converted: 0, contacted: 0, hours: 0 };
      entry.leads++;
      if (isConverted(row)) entry.converted++;
      if (row.firstContactAt) {
        entry.contacted++;
        entry.hours += Math.max(0, Date.parse(row.firstContactAt) - Date.parse(row.createdAt)) / 3600000;
      }
      groups.set(key, entry);
    }
    return [...groups.values()].map(entry => ({
      name: entry.name, leads: entry.leads, converted: entry.converted,
      rate: entry.leads ? Math.round(entry.converted / entry.leads * 100) : 0,
      avgHoursToContact: entry.contacted ? Math.round(entry.hours / entry.contacted * 10) / 10 : null,
    })).sort((a, b) => b.leads - a.leads);
  };
  const partners = new Map();
  for (const row of rows.filter(item => item.partnerId)) {
    const name = people.get(row.partnerId) || "Removed partner";
    const entry = partners.get(name) || { name, sent: 0, accepted: 0, consulted: 0, started: 0, declined: 0 };
    entry.sent++;
    if (!["Sent", "Declined"].includes(row.partnerStatus)) entry.accepted++;
    if (["Consulted", "Treatment started"].includes(row.partnerStatus)) entry.consulted++;
    if (row.partnerStatus === "Treatment started") entry.started++;
    if (row.partnerStatus === "Declined") entry.declined++;
    partners.set(name, entry);
  }
  const overall = group(() => "All enquiries")[0] || { leads: 0, converted: 0, rate: 0, avgHoursToContact: null };
  const reasons = new Map();
  for (const row of rows) if (row.lostReason) reasons.set(row.lostReason, (reasons.get(row.lostReason) || 0) + 1);
  return {
    days, overall,
    bySource: group(row => row.source || "Website"),
    byCampaign: group(row => row.utmCampaign || row.utmSource || null),
    byStaff: group(row => people.get(row.assignedTo) || "Not assigned"),
    byPartner: [...partners.values()].sort((a, b) => b.sent - a.sent),
    lostReasons: [...reasons].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
  };
}

// ---- "Today": each profile's own home screen ----

const openLead = "status NOT IN ('Closed', 'Not Interested')";

// What this person should do next. Only returns what their role may already see elsewhere.
export async function today(user, ip = "") {
  const startToday = istDayStart(istDay(Date.now()));
  const endOfToday = new Date(Date.parse(startToday) + 86400000).toISOString();
  const result = { role: user.role, generatedAt: now() };

  if (can(user, "leads.viewAll") || can(user, "leads.viewAssigned")) {
    // Employees see their own leads; owners and managers see the leads nobody has picked up yet.
    const mine = can(user, "leads.viewAssigned") && !can(user, "leads.viewAll");
    const who = mine ? "assignedTo = ?" : "(assignedTo = ? OR assignedTo = '')";
    const rows = await database().prepare(`SELECT id, referralId, name, phone, contact, status, appointmentStatus, followUpAt,
        preferredDate, preferredTime, createdAt, updatedAt, assignedTo FROM leads
      WHERE anonymized = 0 AND ${who} AND ${openLead} AND (status = 'New' OR (followUpAt <> '' AND followUpAt < ?))
      ORDER BY CASE WHEN followUpAt <> '' AND followUpAt < ? THEN 0 ELSE 1 END, followUpAt ASC, createdAt ASC LIMIT 30`)
      .all(user.id, endOfToday, startToday);
    result.tasks = rows.map(row => ({
      ...row, phone: phoneFor(user, row.phone), name: hideContactsFor(user, row.name),
      reason: row.followUpAt && row.followUpAt < startToday ? "Overdue follow-up"
        : row.followUpAt && row.followUpAt < endOfToday ? "Follow-up today" : "New, not contacted yet",
    }));
    const done = await database().prepare(`SELECT COUNT(DISTINCT leadId) AS count FROM lead_events
      WHERE userId = ? AND at >= ? AND kind IN ('call', 'whatsapp', 'sms', 'email', 'change')`).get(user.id, startToday);
    result.doneToday = Number(done.count);
    if (rows.length) await audit(user, "leads.today", rows.length + " to do", "", ip);
  }

  if (can(user, "leads.assign")) {
    // Workload per person, so a manager can spot who is overloaded or falling behind.
    const staff = await database().prepare(`SELECT id, name, username, role FROM users
      WHERE active = 1 AND role IN ('owner', 'manager', 'backend', 'employee', 'care_executive') ORDER BY name, username`).all();
    const load = await database().prepare(`SELECT assignedTo,
        SUM(CASE WHEN ${openLead} THEN 1 ELSE 0 END) AS open,
        SUM(CASE WHEN status = 'New' THEN 1 ELSE 0 END) AS untouched,
        SUM(CASE WHEN ${openLead} AND followUpAt <> '' AND followUpAt < ? THEN 1 ELSE 0 END) AS overdue
      FROM leads WHERE anonymized = 0 GROUP BY assignedTo`).all(startToday);
    const byId = new Map(load.map(row => [row.assignedTo, row]));
    const numbers = row => ({ open: Number(row?.open || 0), untouched: Number(row?.untouched || 0), overdue: Number(row?.overdue || 0) });
    result.team = staff.map(person => ({ id: person.id, name: person.name || person.username, role: person.role, ...numbers(byId.get(person.id)) }));
    result.unassigned = numbers(byId.get(""));
    const partners = await database().prepare(`SELECT partnerStatus, COUNT(*) AS count FROM leads
      WHERE anonymized = 0 AND partnerId <> '' GROUP BY partnerStatus`).all();
    result.partnerReferrals = Object.fromEntries(partners.map(row => [row.partnerStatus, Number(row.count)]));
  }

  if (can(user, "content.edit")) {
    const items = await database().prepare(`
      SELECT 'blogs' AS type, id, title AS label, status, updatedAt FROM posts WHERE status IN ('Draft', 'Needs Review')
      UNION ALL SELECT 'myths', id, myth, status, updatedAt FROM myths WHERE status IN ('Draft', 'Needs Review')
      UNION ALL SELECT 'testimonials', id, name, status, updatedAt FROM testimonials WHERE status IN ('Draft', 'Needs Review')
      ORDER BY updatedAt DESC LIMIT 30`).all();
    result.content = items.map(item => ({ ...item, label: String(item.label).slice(0, 120) }));
    if (can(user, "content.publish")) {
      result.scheduled = await database().prepare(`SELECT id, title, publishedAt FROM posts
        WHERE status = 'Published' AND publishedAt > ? ORDER BY publishedAt ASC LIMIT 10`).all(now());
    }
  }

  if (user.role === "data_entry") {
    // Data entry can add enquiries but not read them, so they only get a count of their own work.
    const added = await database().prepare(`SELECT COUNT(*) AS count FROM lead_events
      WHERE userId = ? AND at >= ? AND text LIKE 'Added by hand%'`).get(user.id, startToday);
    result.addedToday = Number(added.count);
  }

  if (can(user, "partner.portal")) {
    const counts = await database().prepare(`SELECT partnerStatus, COUNT(*) AS count FROM leads
      WHERE partnerId = ? AND anonymized = 0 GROUP BY partnerStatus`).all(user.id);
    result.referrals = Object.fromEntries(counts.map(row => [row.partnerStatus, Number(row.count)]));
  }
  return result;
}

// One-tap actions from the Today list, for anyone who can work the lead.
export async function quickAction(user, data) {
  const lead = await leadFor(user, data.id);
  const action = String(data.action || "");
  if (action === "called" || action === "whatsapp") {
    await addEvent(user, lead.id, action === "called" ? "call" : "whatsapp", action === "called" ? "Called." : "Messaged on WhatsApp.");
    if (!lead.firstContactAt) await database().prepare("UPDATE leads SET firstContactAt = ? WHERE id = ?").run(now(), lead.id);
    if (lead.status === "New") return updateLead(user, { id: lead.id, updatedAt: lead.updatedAt, status: "Contacted" });
    return leadDetail(user, lead.id);
  }
  if (action === "tomorrow" || action === "next-week") {
    const days = action === "tomorrow" ? 1 : 7;
    const day = istDay(Date.now() + days * 86400000);
    return updateLead(user, { id: lead.id, updatedAt: lead.updatedAt, followUpAt: day + "T10:00", status: lead.status === "New" ? "Follow-up Required" : undefined });
  }
  if (action === "take" && can(user, "leads.assign") && !lead.assignedTo) {
    return updateLead(user, { id: lead.id, updatedAt: lead.updatedAt, assignedTo: user.id });
  }
  throw new InputError("Unknown action.");
}
