export const leadStatuses = ["New", "Contacted", "Follow-up Required", "Appointment Booked", "Closed", "Not Interested"];
export const closedLeadStatuses = ["Closed", "Not Interested"];
export const appointmentStatuses = ["New Request", "Contacted", "Confirmed", "Completed", "Cancelled"];
export const lostReasons = ["Not reachable", "Cost", "Chose another clinic", "Not ready yet", "Wrong number or spam", "Outside our area", "Treatment completed", "Deal closed", "Other"];
// A closed enquiry with one of these is a success. The rest say why a client was lost.
export const wonReasons = ["Deal closed", "Treatment completed"];
export const notInterestedReasons = lostReasons.filter(reason => reason !== "Deal closed");
export const partnerStatuses = ["Sent", "Accepted", "Declined", "Contacted", "Consulted", "Treatment started", "Not proceeding"];
// Until a partner accepts a referral they see only the first name, city and preferred time.
export const partnerHiddenStatuses = ["Sent", "Declined"];
export const manualSources = ["Phone call", "Walk-in", "WhatsApp", "Event or camp", "Referral", "Other"];
export const contactKinds = { note: "Note", call: "Call", whatsapp: "WhatsApp", sms: "SMS", email: "Email" };
export const postStatuses = ["Draft", "Needs Review", "Published", "Archived"];
export const defaultContact = {
  companyName: "Shree Shyam Srijan Services Private Limited",
  address: "Plot No. 11, Office No. 319, Third Floor, Tower-3, Golden-i, Tech Zone-4, Greater Noida West, Gautam Buddha Nagar, Uttar Pradesh – 201318",
  phone: "+91 97180 02755", whatsapp: "919718002755", email: "info@ovirascience.com", mapsUrl: "",
};

// A WhatsApp chat opens with a short first message already typed, so the visitor only has to
// press send. It names no health details; pages can pass their own wording.
export const whatsappGreeting = "Hello OVIRA, I would like to talk to your care team about a fertility or IVF consultation.";

export function contactLinks(contact, message = whatsappGreeting) {
  return {
    phone: "tel:" + String(contact?.phone || defaultContact.phone).replace(/[^\d+]/g, ""),
    whatsapp: "https://wa.me/" + String(contact?.whatsapp || defaultContact.whatsapp).replace(/\D/g, "") + (message ? "?text=" + encodeURIComponent(message) : ""),
    email: "mailto:" + (contact?.email || defaultContact.email),
  };
}

// All staff-facing dates are shown in India time.
export const timeZone = "Asia/Kolkata";
const istOffset = 330 * 60000;

// The India calendar day (YYYY-MM-DD) of an ISO timestamp.
export function istDay(value) {
  const time = typeof value === "number" ? value : Date.parse(value);
  return Number.isNaN(time) ? "" : new Date(time + istOffset).toISOString().slice(0, 10);
}

// The UTC instant at which an India calendar day starts.
export function istDayStart(day) {
  return new Date(Date.parse(day + "T00:00:00+05:30")).toISOString();
}

// "YYYY-MM-DDTHH:mm" typed in India time (a datetime-local field) to an ISO timestamp, and back.
export function istInputToIso(value) {
  if (!value) return "";
  const time = Date.parse(value + ":00+05:30");
  // 30 February would silently become 2 March, so the day has to come back as it was typed.
  return Number.isNaN(time) || isoToIstInput(new Date(time).toISOString()) !== value ? null : new Date(time).toISOString();
}
export function isoToIstInput(value) {
  const time = Date.parse(value);
  return Number.isNaN(time) ? "" : new Date(time + istOffset).toISOString().slice(0, 16);
}

export function dateLabel(date) {
  const parsed = new Date(date);
  return Number.isNaN(parsed.valueOf()) ? "" : new Intl.DateTimeFormat("en-GB", {
    day: "numeric", month: "short", year: "numeric", timeZone,
  }).format(parsed);
}

export function dateTimeLabel(date) {
  const parsed = new Date(date);
  return Number.isNaN(parsed.valueOf()) ? "" : new Intl.DateTimeFormat("en-GB", {
    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone,
  }).format(parsed);
}

// A short plain-text summary for cards and search descriptions. The admin summary field is
// optional, so fall back to the start of the article text rather than showing nothing.
export function articleSummary(article, max = 160) {
  const text = String(article.description || article.intro || article.sections?.[0]?.[1] || "")
    .replace(/(^|\s)\d+\.\s+/g, "$1").replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > max / 2 ? cut.slice(0, lastSpace) : cut).replace(/[\s,.:;–—-]+$/, "") + "…";
}
