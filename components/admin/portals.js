// The two office applications. Each has its own address, sign-in page and installable app; the menu
// inside comes from the person's role. Care executives use Ovira Work (app/work) instead.
export const portals = {
  admin: { name: "Admin portal", path: "/admin", app: "OVIRA Admin", hint: "For the owner and managers.",
    other: { text: "Backend team? Open the staff portal", path: "/staff" } },
  staff: { name: "Staff portal", path: "/staff", app: "OVIRA Staff", hint: "For the backend team: call new enquiries, confirm them and assign a care executive.",
    other: { text: "Care executive? Open Ovira Work", path: "/work" } },
};
