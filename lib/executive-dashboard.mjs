// A care executive's own dashboard in Ovira Work: clients received, deals closed, remarks and attendance.
import { database } from "./database.mjs";
import { dateTimeLabel, istDay, istDayStart, wonReasons } from "./content.mjs";
import { hideContacts } from "./privacy.mjs";

const day = 86400000, timeZone = "Asia/Kolkata";
const label = (options, value) => new Intl.DateTimeFormat("en-GB", { ...options, timeZone }).format(new Date(value));
const clock = value => value ? label({ hour: "2-digit", minute: "2-digit" }, value) : "";
const hours = minutes => Math.floor(minutes / 60) + " h " + String(minutes % 60).padStart(2, "0") + " min";

export async function executiveDashboard(user) {
  const monthStart = istDayStart(istDay(Date.now()).slice(0, 8) + "01"), since = istDayStart(istDay(Date.now() - 30 * day));
  const leads = await database().prepare(`SELECT id, name, status, lostReason, assignedAt, createdAt, updatedAt,
      (SELECT MAX(at) FROM lead_events WHERE lead_events.leadId = leads.id AND kind = 'change' AND text LIKE '%→ Closed%') AS closedAt
    FROM leads WHERE assignedTo = ? AND anonymized = 0`).all(user.id);
  const deals = leads.filter(lead => lead.status === "Closed" && wonReasons.includes(lead.lostReason))
    .map(lead => ({ id: lead.id, name: hideContacts(lead.name), at: lead.closedAt || lead.updatedAt })).sort((a, b) => a.at < b.at ? 1 : -1);
  const notes = await database().prepare(`SELECT lead_events.id, lead_events.leadId, lead_events.at, lead_events.text, leads.name FROM lead_events
    JOIN leads ON leads.id = lead_events.leadId WHERE lead_events.userId = ? AND leads.assignedTo = ? AND leads.anonymized = 0
    AND (lead_events.kind = 'note' OR lead_events.text LIKE 'Call result:%') ORDER BY lead_events.at DESC LIMIT 50`).all(user.id, user.id);
  const shifts = await database().prepare("SELECT startedAt, endedAt FROM shifts WHERE userId = ? AND startedAt >= ? ORDER BY startedAt").all(user.id, since < monthStart ? since : monthStart);
  // A shift belongs to the day it started on, also when it ends after midnight.
  const days = new Map();
  for (const shift of shifts) {
    const key = istDay(shift.startedAt), entry = days.get(key) || { first: shift.startedAt, last: "", open: false, minutes: 0, shifts: 0 };
    entry.shifts++;
    entry.minutes += Math.max(0, Math.round(((shift.endedAt ? Date.parse(shift.endedAt) : Date.now()) - Date.parse(shift.startedAt)) / 60000));
    if (shift.endedAt) entry.last = shift.endedAt; else entry.open = true;
    days.set(key, entry);
  }
  const thisMonth = istDay(monthStart);
  // The last six calendar months (oldest first), for a small trend chart like the admin portal.
  const monthKey = value => istDay(value).slice(0, 7);
  const series = [];
  let year = Number(istDay(Date.now()).slice(0, 4)), month = Number(istDay(Date.now()).slice(5, 7));
  for (let back = 0; back < 6; back++) {
    const key = String(year) + "-" + String(month).padStart(2, "0");
    series.unshift({ key, name: label({ month: "short" }, istDayStart(key + "-01")) });
    if (--month === 0) { month = 12; year--; }
  }
  const trend = series.map(({ key, name }) => ({
    name,
    received: leads.filter(lead => monthKey(lead.assignedAt || lead.createdAt) === key).length,
    closed: deals.filter(deal => monthKey(deal.at) === key).length,
  }));
  const closeRate = leads.length ? Math.round((deals.length / leads.length) * 100) : 0;
  return {
    user: user.name || "there",
    month: label({ month: "long", year: "numeric" }, Date.now()),
    received: { month: leads.filter(lead => (lead.assignedAt || lead.createdAt) >= monthStart).length, total: leads.length },
    closed: { month: deals.filter(deal => deal.at >= monthStart).length, total: deals.length },
    trend, closeRate,
    active: leads.filter(lead => !["Closed", "Not Interested"].includes(lead.status)).length,
    notInterested: leads.filter(lead => lead.status === "Not Interested").length,
    daysPresent: [...days.keys()].filter(key => key >= thisMonth).length,
    deals: deals.slice(0, 50).map(({ at, ...deal }) => ({ ...deal, when: dateTimeLabel(at) })),
    remarks: notes.map(note => ({ id: note.leadId, name: hideContacts(note.name), text: hideContacts(note.text), when: dateTimeLabel(note.at) })),
    attendance: [...days].reverse().map(([key, entry]) => ({ day: label({ weekday: "short", day: "numeric", month: "short" }, istDayStart(key)),
      start: clock(entry.first), end: entry.open ? "" : clock(entry.last), worked: hours(entry.minutes), shifts: entry.shifts })),
  };
}
