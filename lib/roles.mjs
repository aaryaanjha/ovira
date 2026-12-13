// Who may do what in the admin panel. The server checks every request against this table;
// the menu only hides what a role cannot use.
export const roles = ["owner", "manager", "employee", "data_entry", "partner"];
export const roleLabels = {
  owner: "Owner", manager: "Manager", employee: "Employee", data_entry: "Data entry", partner: "Partner",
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
  "partner.portal": ["partner"],
};

export function can(user, permission) {
  return Boolean(user && user.active !== false && matrix[permission]?.includes(user.role));
}

export function canViewLeads(user) {
  return can(user, "leads.viewAll") || can(user, "leads.viewAssigned");
}
