// Who may do what in the admin panel. Works like Discord roles: each role is a set of on/off
// switches the owner flips in Settings → Roles & permissions, and any single person can be given
// an "allow" or "deny" on top of their role. The server checks every request against the result;
// the menu only hides what a person cannot use.
//
// How one permission is decided, in order:
//   1. The owner always has everything (so nobody can lock the owner out).
//   2. A per-person "deny" wins.
//   3. A per-person "allow" wins.
//   4. Otherwise the role's switch decides (the owner's saved switches, or the defaults below).
export const roles = ["owner", "manager", "employee", "care_executive", "data_entry", "partner"];
// People who can be given enquiries, and people who use the Ovira Work app (the owner to test it).
export const leadStaffRoles = ["owner", "manager", "employee", "care_executive"];
export const phoneAppRoles = ["owner", "care_executive"];
// Roles the owner can give from the admin panel. "partner" still exists for older accounts, but the
// panel no longer offers or mentions it.
export const assignableRoles = ["manager", "employee", "care_executive", "data_entry"];
export const roleLabels = {
  owner: "Owner", manager: "Manager", employee: "Employee", care_executive: "Care executive", data_entry: "Data entry", partner: "Partner",
};

// Plain-language summary of each role's starting point. The owner can change any switch.
export const roleAccess = {
  owner: "Everything, always, including website analytics. The owner's access cannot be switched off.",
  manager: "By default: Today, Dashboard, Reports, all enquiries (accept, assign, import), masked Call and WhatsApp, and all website content. No full phone numbers, exports, staff accounts or settings.",
  employee: "By default: Today, Dashboard and only the enquiries assigned to them, with masked Call and WhatsApp buttons. Phone numbers stay hidden. Can add enquiries.",
  care_executive: "Works in Ovira Work, on a company phone or at ovirascience.com/work on any approved phone or tablet, not in this panel. By default: only the clients assigned to them, by name, with Call, WhatsApp, SMS and Mail. Phone numbers and email addresses stay hidden.",
  data_entry: "By default: add enquiries (cannot see the list) and write blogs, myths and testimonials as drafts for review.",
  partner: "By default: only the referrals sent to their clinic, with masked Call and WhatsApp after they accept one.",
};

// Every switch, grouped the way the Settings page shows them.
export const permissionGroups = [
  { title: "Pages", items: [
    ["dashboard.view", "Dashboard", "The charts and totals page."],
    ["reports.view", "Reports", "Conversion by staff, source and campaign."],
    ["webanalytics.view", "Website analytics", "Visitors, pages and sources at /analytics."],
  ] },
  { title: "Enquiries (leads)", items: [
    ["leads.viewAll", "See all enquiries", "Every enquiry, whoever it is assigned to."],
    ["leads.viewAssigned", "See enquiries assigned to them", "Only enquiries given to this person."],
    ["leads.add", "Add enquiries", "Type in phone calls, walk-ins and event leads."],
    ["leads.assign", "Accept and assign enquiries", "Give enquiries to staff."],
    ["leads.import", "Import enquiries (CSV)", ""],
    ["leads.export", "Export enquiries (CSV)", "Downloads are logged and the owner is alerted."],
    ["leads.delete", "Delete personal details", "For privacy requests and clean-up."],
  ] },
  { title: "Phone numbers and contact", items: [
    ["leads.seePhone", "See full phone number", "Off: the number shows as +91 98XXX XX321 and never reaches their device. On: they can reveal it, and every reveal is logged."],
    ["leads.seeEmail", "See full email address", "Off: the email address never reaches their device. They can still send mail from the staff app."],
    ["calls.make", "Masked Call button", "Rings their work phone, then the patient. Both see only the Ovira virtual number."],
    ["whatsapp.send", "Masked WhatsApp button", "Chat from the Ovira WhatsApp Business number inside the panel."],
    ["sms.send", "SMS from the Ovira sender name", "Approved SMS templates only, from the staff app."],
    ["mail.send", "Email from the Ovira mailbox", "Write and read client email in the staff app without seeing the address."],
    ["calls.recordingsOwn", "Listen to their own call recordings", ""],
    ["calls.recordingsAll", "Listen to everyone's call recordings", ""],
    ["calls.recordingsDelete", "Delete call recordings", "Off for everyone except the owner."],
    ["whatsapp.readAll", "Read other staff's WhatsApp chats", "Without this, they only see chats on enquiries assigned to them."],
  ] },
  { title: "Website content", items: [
    ["content.edit", "Write and edit content", "Blogs, myths, testimonials and media, as drafts."],
    ["content.publish", "Publish content", "Make drafts live, banners and social links."],
    ["content.delete", "Delete content", ""],
    ["contact.edit", "Change public contact details", "The phone, WhatsApp and address shown on the website."],
  ] },
  { title: "Administration", items: [
    ["users.manage", "Staff accounts and passwords", "Create people, set passwords, disable accounts. Only the owner can change permissions."],
    ["audit.view", "Activity log", ""],
    ["app.only", "Ovira Work app only", "On: this person cannot sign in to this website panel, only to Ovira Work on an approved phone or tablet."],
    ["settings.manage", "Settings", "Auto-assign, calling, WhatsApp, virtual numbers and privacy clean-up."],
  ] },
];
// "partner.portal" is kept for older partner accounts but is not shown in the admin panel.
export const permissions = [...permissionGroups.flatMap(group => group.items.map(([key]) => key)), "partner.portal"];
export const permissionLabels = Object.fromEntries(permissionGroups.flatMap(group => group.items.map(([key, label]) => [key, label])));

// The starting switches. Saved switches in the database replace these per role.
export const defaultMatrix = {
  "dashboard.view": ["manager", "employee"],
  "reports.view": ["manager"],
  "webanalytics.view": [],
  "partner.portal": ["partner"],
  "leads.viewAll": ["manager"],
  "leads.viewAssigned": ["employee", "care_executive"],
  "leads.add": ["manager", "employee", "data_entry"],
  "leads.assign": ["manager"],
  "leads.import": ["manager"],
  "leads.export": [],
  "leads.delete": [],
  "leads.seePhone": [],
  "leads.seeEmail": ["manager", "partner"],
  "calls.make": ["manager", "employee", "care_executive", "partner"],
  "whatsapp.send": ["manager", "employee", "care_executive", "partner"],
  "sms.send": ["care_executive"],
  "mail.send": ["care_executive"],
  "calls.recordingsDelete": [],
  "app.only": ["care_executive"],
  "calls.recordingsOwn": ["employee"],
  "calls.recordingsAll": ["manager"],
  "whatsapp.readAll": ["manager"],
  "content.edit": ["manager", "data_entry"],
  "content.publish": ["manager"],
  "content.delete": ["manager"],
  "contact.edit": [],
  "users.manage": [],
  "audit.view": [],
  "settings.manage": [],
};

// What the owner has: everything except the pages meant for other kinds of account.
const ownerSkips = ["partner.portal", "leads.viewAssigned", "app.only"];
export const ownerPermissions = permissions.filter(key => !ownerSkips.includes(key));

export function defaultRolePermissions(role) {
  return permissions.filter(key => defaultMatrix[key]?.includes(role));
}

// Switches added after owners could already have saved their own. A saved set without the `known`
// list is older than these, so their defaults apply until the owner saves again.
const addedLater = ["leads.seeEmail", "sms.send", "mail.send", "calls.recordingsDelete", "app.only"];
export function rolePermissionsFrom(role, saved = {}) {
  if (!Array.isArray(saved?.[role])) return defaultRolePermissions(role);
  const known = Array.isArray(saved.known) ? saved.known : permissions.filter(key => !addedLater.includes(key));
  return permissions.filter(key => known.includes(key) ? saved[role].includes(key) : defaultMatrix[key]?.includes(role));
}

// The permissions one person ends up with. `saved` is the owner's saved switches ({ role: [keys] }),
// `overrides` this person's exceptions ({ key: "allow" | "deny" }).
export function resolvePermissions(role, saved = {}, overrides = {}) {
  if (role === "owner") return [...ownerPermissions];
  const base = new Set(rolePermissionsFrom(role, saved));
  for (const [key, effect] of Object.entries(overrides || {})) {
    if (!permissions.includes(key)) continue;
    if (effect === "allow") base.add(key);
    if (effect === "deny") base.delete(key);
  }
  return permissions.filter(key => base.has(key));
}

// Roles the owner may give website analytics access to (also the per-person analyticsAccess flag).
export const analyticsGrantableRoles = ["manager", "employee", "data_entry"];

export function can(user, permission) {
  if (!user || user.active === false) return false;
  if (permission === "webanalytics.view" && user.analyticsAccess === true && analyticsGrantableRoles.includes(user.role)) return true;
  if (user.role === "owner") return ownerPermissions.includes(permission);
  if (Array.isArray(user.permissions)) return user.permissions.includes(permission);
  return Boolean(defaultMatrix[permission]?.includes(user.role));
}

export function canViewLeads(user) {
  return can(user, "leads.viewAll") || can(user, "leads.viewAssigned");
}

// Only the owner edits roles and per-person permissions, even if someone else manages accounts.
export const isOwner = user => Boolean(user && user.role === "owner" && user.active !== false);

// +91 98XXX XX321: enough to recognise a number, never enough to dial it.
export function maskPhone(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  if (digits.length < 6) return digits ? "XXXXX" : "";
  const local = digits.slice(-10);
  const country = digits.length > 10 ? digits.slice(0, -10) : local.length === 10 ? "91" : "";
  return (country ? "+" + country + " " : "") + local.slice(0, 2) + "XXX XX" + local.slice(-3);
}
