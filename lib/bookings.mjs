// What happens after a care executive takes a client: visits are booked, the client's messages are
// lined up, the executive's report goes to the backend, and the backend checks it with the client.
import { randomUUID } from "node:crypto";
import { database } from "./database.mjs";
import { audit } from "./audit.mjs";
import { dateTimeLabel, istDay } from "./content.mjs";
import { addEvent, contactLead, updateLead } from "./leads.mjs";
import { handlesEnquiries } from "./roles.mjs";
import { hideContacts, hideContactsFor, refuseContacts } from "./privacy.mjs";
import { ForbiddenError, InputError, optionalText, requiredText } from "./validation.mjs";

const now = () => new Date().toISOString();

// "2027-01-04T11:30" as typed in India, as the moment it means.
export function visitMoment(value) {
  const time = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) ? Date.parse(value + ":00+05:30") : NaN;
  if (Number.isNaN(time) || time < Date.now() - 86400000 || time > Date.now() + 366 * 86400000) {
    throw new InputError("Choose the visit date and time, from today and within a year.");
  }
  return new Date(time).toISOString();
}

// The booking goes to the client by SMS, email and WhatsApp, and a WhatsApp reminder the day before at
// 10 in the morning. They are only listed: no service that sends them is set up yet.
async function lineUpMessages(lead, visitAt, place) {
  const first = String(lead.name || "").trim().split(/\s+/)[0] || "there";
  const when = dateTimeLabel(visitAt), where = place ? " at " + place : "";
  const insert = database().prepare("INSERT INTO lead_messages (id, leadId, createdAt, kind, channel, sendAt, body) VALUES (?, ?, ?, ?, ?, ?, ?)");
  await database().prepare("DELETE FROM lead_messages WHERE leadId = ?").run(lead.id);
  const booking = "Hello " + first + ", your Ovira visit is booked for " + when + where + ".";
  for (const channel of ["SMS", ...(lead.email ? ["Email"] : []), "WhatsApp"]) {
    await insert.run(randomUUID(), lead.id, now(), "Booking", channel, now(), booking);
  }
  const dayBefore = istDay(Date.parse(visitAt) - 86400000) + "T10:00:00+05:30";
  if (Date.parse(dayBefore) > Date.now()) {
    await insert.run(randomUUID(), lead.id, now(), "Reminder", "WhatsApp", new Date(dayBefore).toISOString(),
      "Hello " + first + ", a reminder of your Ovira visit tomorrow, " + when + where + ".");
  }
}

// Books a visit, or moves it to a new time.
export async function bookVisit(user, leadId, { at, place = "" }) {
  const lead = await contactLead(user, leadId);
  const visitAt = visitMoment(at), where = String(place || lead.address || "").trim().slice(0, 300);
  await updateLead(user, { id: lead.id, updatedAt: lead.updatedAt, status: "Appointment Booked", appointmentStatus: "Confirmed", followUpAt: at, lostReason: "" });
  await database().prepare("UPDATE leads SET visitAt = ?, visitPlace = ? WHERE id = ?").run(visitAt, where, lead.id);
  await lineUpMessages(lead, visitAt, where);
  await addEvent(user, lead.id, "change", (lead.visitAt ? "Visit moved to " : "Visit booked for ") + dateTimeLabel(visitAt) + (where ? ", " + where : ""));
}

// A care executive's update goes to the backend, to be checked with the client.
export async function reportToBackend(user, leadId) {
  if (user.role !== "care_executive") return;
  await database().prepare("UPDATE leads SET reportedAt = ?, checkedAt = '', checkedBy = '', updatedAt = ? WHERE id = ? AND assignedTo = ?").run(now(), now(), leadId, user.id);
}

// Ovira Remarks: a remark about a call, or a visit that was booked. The person picks one of their own
// clients; everything about the client is already saved.
export async function saveRemark(user, data) {
  const lead = await contactLead(user, data.leadId);
  if (lead.assignedTo !== user.id) throw new ForbiddenError();
  const kind = data.kind === "appointment" ? "appointment" : "call";
  const note = requiredText(data, "note", 1000), place = optionalText(data, "place", 300);
  refuseContacts(user, note);
  refuseContacts(user, place);
  if (lead.status === "Closed" || lead.status === "Not Interested") throw new InputError("This client is already closed.");
  if (kind === "appointment") await bookVisit(user, lead.id, { at: requiredText(data, "at", 16), place });
  await addEvent(user, lead.id, kind === "appointment" ? "note" : "call", (kind === "appointment" ? "Appointment remark: " : "Call remark: ") + note);
  await reportToBackend(user, lead.id);
}

// The backend's feedback call or message, after an executive's report.
export async function deskCheck(user, data) {
  if (!handlesEnquiries(user)) throw new ForbiddenError();
  const lead = await contactLead(user, data.id);
  if (!lead.reportedAt) throw new InputError("This update has already been checked.");
  if (requiredText(data, "updatedAt", 40) !== lead.updatedAt) throw new InputError("Someone else changed this enquiry. Refresh before editing.");
  if (!["yes", "no"].includes(data.verified)) throw new InputError("Say whether the client confirmed it.");
  if (!["call", "message"].includes(data.method)) throw new InputError("Say how you checked: by call or by message.");
  const note = optionalText(data, "note", 1000), how = data.method === "call" ? "Feedback call" : "Feedback message";
  const yes = data.verified === "yes";
  if (!yes && !note) throw new InputError("Write what the client said, for the care executive.");
  // Claimed in one step, so that two people saving at the same moment cannot both check it.
  const { changes } = await database().prepare("UPDATE leads SET reportedAt = '' WHERE id = ? AND reportedAt = ? AND updatedAt = ?").run(lead.id, lead.reportedAt, lead.updatedAt);
  if (!changes) throw new InputError("Someone else changed this enquiry. Refresh before editing.");
  if (!yes) try {
    // It goes back to the executive, due today. A closed client is opened again.
    const reopen = lead.status === "Closed" || lead.status === "Not Interested";
    await updateLead(user, { id: lead.id, updatedAt: lead.updatedAt, ...(reopen ? { status: "Follow-up Required" } : {}),
      followUpAt: new Date(Date.now() + 330 * 60000).toISOString().slice(0, 16) });
  } catch (error) {
    await database().prepare("UPDATE leads SET reportedAt = ? WHERE id = ?").run(lead.reportedAt, lead.id);
    throw error;
  }
  const at = now();
  await database().prepare("UPDATE leads SET checkedAt = ?, checkedBy = ?, updatedAt = ? WHERE id = ?").run(yes ? at : "", yes ? user.id : "", at, lead.id);
  await addEvent(user, lead.id, "note", how + (data.verified === "yes" ? ": verified." : ": not confirmed.") + (note ? " " + note : ""));
  await audit(user, "lead.check", lead.referralId, data.verified === "yes" ? "verified" : "not confirmed");
  return { referralId: lead.referralId, verified: data.verified === "yes" };
}

// Booked visits, for the calendars. A care executive sees their own; the office sees everyone's.
export async function visits(user) {
  const own = user.role === "care_executive";
  if (!own && !handlesEnquiries(user)) throw new ForbiddenError();
  const since = new Date(Date.now() - 62 * 86400000).toISOString();
  const rows = await database().prepare(`SELECT leads.id, leads.referralId, leads.name, leads.visitAt, leads.visitPlace, users.name AS executive, users.username
    FROM leads LEFT JOIN users ON users.id = leads.assignedTo WHERE leads.anonymized = 0 AND leads.visitAt > ?` + (own ? " AND leads.assignedTo = ?" : "") + `
    ORDER BY leads.visitAt LIMIT 500`).all(since, ...(own ? [user.id] : []));
  const clean = own ? hideContacts : text => hideContactsFor(user, text);
  return rows.map(row => ({ id: row.id, ref: row.referralId, name: clean(row.name), at: row.visitAt, day: istDay(row.visitAt),
    when: dateTimeLabel(row.visitAt), place: clean(row.visitPlace), executive: row.executive || row.username || "" }));
}
