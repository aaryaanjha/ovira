// Who may do what in the admin panel. The server checks every request against this table;
// the menu only hides what a role cannot use.
export const roles = ["owner", "manager", "employee", "data_entry", "partner"];
export const roleLabels = {
  owner: "Owner", manager: "Manager", employee: "Employee", data_entry: "Data entry", partner: "Partner",
};

// Plain-language summary of each role, shown when the owner creates or edits an account.
export const roleAccess = {
  owner: "Everything, including staff accounts, exports, settings, website analytics and the activity log.",
  manager: "Today, Dashboard, Reports, all enquiries (assign, import, refer to partners), and all website content including publishing. No exports, staff accounts or settings.",
  employee: "Today, Dashboard and only the enquiries assigned to them: call, WhatsApp, notes and follow-ups. Can add enquiries. No content, exports or other people's leads.",
  data_entry: "Add enquiries (cannot see the list) and write blogs, myths and testimonials as drafts for a manager to review and publish.",
  partner: "Only the referrals sent to their clinic. Phone and message appear after they accept a referral.",
};

const matrix = {
  "dashboard.view": ["owner", "manager", "employee"],
  "reports.view": ["owner", "manager"],
  "leads.viewAll": ["owner", "manager"],
  "leads.viewAssigned": ["employee"],
  "leads.add": ["owner", "manager", "employee", "data_entry"],
  "leads.assign": ["owner", "manager"],
  "leads.import": ["owner", "manager"],
  "leads.export": ["owner"],
  "leads.delete": ["owner"],
  "content.edit": ["owner", "manager", "data_entry"],
  "content.publish": ["owner", "manager"],
  "content.delete": ["owner", "manager"],
  "contact.edit": ["owner"],
  "users.manage": ["owner"],
  "audit.view": ["owner"],
  "settings.manage": ["owner"],
  // Website visitor analytics (/analytics): the owner, plus staff the owner switches it on for
  // (users.analyticsAccess, see can() below). Partners never get it. Our data is never shared.
  "webanalytics.view": ["owner"],
  "partner.portal": ["partner"],
};

// Roles the owner may give website analytics access to.
export const analyticsGrantableRoles = ["manager", "employee", "data_entry"];

export function can(user, permission) {
  if (permission === "webanalytics.view" && user && user.active !== false && user.analyticsAccess === true &&
    analyticsGrantableRoles.includes(user.role)) return true;
  return Boolean(user && user.active !== false && matrix[permission]?.includes(user.role));
}

export function canViewLeads(user) {
  return can(user, "leads.viewAll") || can(user, "leads.viewAssigned");
}
