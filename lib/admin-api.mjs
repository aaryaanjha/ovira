// Every admin API action, with the permission it needs. app/api/admin/[resource]/route.js signs
// the person in, checks the request origin and rate limit, then calls the matching handler here.
import { can, canViewLeads } from "./roles.mjs";
import { auditEntries } from "./audit.mjs";
import { activeSessions, signOutEverywhere } from "./auth.mjs";
import {
  addLead, addLeadNote, adminSettings, anonymizeLead, anonymizeOldLeads, dashboard, exportLeads, importLeads, leadDetail,
  listLeads, partnerLeads, partnerUpdate, quickAction, reassignLeads, reports, revealPhone, saveAdminSettings, today, updateLead,
} from "./leads.mjs";
import {
  contactOptions, deleteVirtualNumber, saveTelephonySettings, saveVirtualNumber, sendWhatsApp, setCallOutcome, startCall,
  telephonySettings, unreadWhatsApp,
} from "./telephony.mjs";
import {
  adminContact, adminMedia, adminMyths, adminPosts, adminSlides, adminSocials, adminTestimonials, deleteMyth, deletePost,
  deleteSlide, deleteSocial, deleteTestimonial, reorder, saveContact, saveMyth, savePost, saveSlide, saveSocial, saveTestimonial,
} from "./store.mjs";
import {
  changeOwnPassword, confirmTotp, createUser, disableTotp, listUsers, resetUserPassword, rolePermissions, saveRolePermissions,
  saveUserOverrides, staffOptions, startTotp, updateUser, workHistory,
} from "./users.mjs";
import { setupStatus } from "./setup.mjs";
import { ForbiddenError, InputError } from "./validation.mjs";
import { alertsConfigured } from "./notify.mjs";

const need = (user, permission) => { if (!can(user, permission)) throw new ForbiddenError(); };

// `public: true` marks resources a person who must change their password can still use.
export const handlers = {
  me: { public: true, GET: user => user },

  account: {
    public: true,
    GET: async user => ({ sessions: (await activeSessions(user.id)).map(({ id, ...session }) => ({ ...session, current: id === user.sessionId })) }),
    POST: async (user, { body }) => {
      const data = await body();
      if (data.action === "password") return changeOwnPassword(user, data);
      if (data.action === "totp-start") return startTotp(user);
      if (data.action === "totp-confirm") return confirmTotp(user, data);
      if (data.action === "totp-disable") return disableTotp(user, data);
      if (data.action === "sign-out-everywhere") { await signOutEverywhere(user.id); return true; }
      throw new InputError("Unknown account action.");
    },
  },

  today: {
    GET: async (user, { ip }) => ({ ...await today(user, ip), whatsappUnread: await unreadWhatsApp(user) }),
    POST: async (user, { body }) => quickAction(user, await body()),
  },
  analytics: { GET: user => dashboard(user) },
  reports: { GET: (user, { query }) => reports(user, query) },

  leads: {
    GET: (user, { query, ip }) => query.id ? leadDetail(user, query.id, ip) : listLeads(user, query, ip),
    POST: async (user, { body }) => addLead(user, await body()),
    PATCH: async (user, { body }) => updateLead(user, await body()),
    DELETE: async (user, { body }) => anonymizeLead(user, await body()),
  },
  "lead-notes": { POST: async (user, { body }) => addLeadNote(user, await body()) },
  // Step 4 to 7 of the lead flow: masked number, masked call, WhatsApp from the Ovira number, outcome.
  "reveal-phone": { POST: async (user, { body, ip }) => revealPhone(user, await body(), ip) },
  "lead-contact": { GET: (user, { query }) => contactOptions(user, String(query.id || "")) },
  calls: {
    POST: async (user, { body, ip }) => startCall(user, await body(), ip),
    PATCH: async (user, { body }) => setCallOutcome(user, await body()),
  },
  whatsapp: { POST: async (user, { body, ip }) => sendWhatsApp(user, await body(), ip) },
  // Returns CSV text; the route sends it as a file download.
  "leads-export": { download: true, GET: (user, { query, ip }) => exportLeads(user, query, ip) },
  "leads-import": { POST: async (user, { body }) => importLeads(user, await body(2_200_000)) },
  "leads-reassign": { POST: async (user, { body }) => reassignLeads(user, await body()) },
  "leads-retention": { POST: async (user, { body }) => anonymizeOldLeads(user, await body()) },

  staff: { GET: user => staffOptions(user) },
  users: {
    GET: user => listUsers(user),
    POST: async (user, { body }) => {
      const data = await body();
      if (data.action === "reset-password") return resetUserPassword(user, data);
      if (data.action === "permissions") return saveUserOverrides(user, data);
      return createUser(user, data);
    },
    PATCH: async (user, { body }) => updateUser(user, await body()),
  },
  // Discord-style switches per role. Only the owner reads or changes them.
  roles: {
    GET: user => rolePermissions(user),
    PUT: async (user, { body }) => saveRolePermissions(user, await body()),
  },
  telephony: {
    GET: user => telephonySettings(user),
    PATCH: async (user, { body }) => saveTelephonySettings(user, await body()),
  },
  "virtual-numbers": {
    POST: async (user, { body }) => saveVirtualNumber(user, await body()),
    DELETE: async (user, { body }) => deleteVirtualNumber(user, await body()),
  },
  "work-history": { GET: (user, { query }) => workHistory(user, query) },
  audit: {
    GET: (user, { query }) => {
      need(user, "audit.view");
      return auditEntries({ page: Math.max(0, Number.parseInt(query.page, 10) || 0), user: String(query.user || "").slice(0, 64), action: String(query.action || "").slice(0, 40) });
    },
  },
  settings: {
    GET: async (user, { host }) => {
      need(user, "settings.manage");
      return { ...await adminSettings(), alerts: alertsConfigured(), setup: await setupStatus(host) };
    },
    PATCH: async (user, { body }) => { need(user, "settings.manage"); return saveAdminSettings(user, await body()); },
  },

  partner: {
    GET: (user, { ip }) => partnerLeads(user, ip),
    PATCH: async (user, { body }) => partnerUpdate(user, await body()),
  },

  blogs: {
    content: true,
    GET: user => adminPosts(user),
    POST: async (user, { body }) => savePost(user, await body(8 * 1024 * 1024)),
    PATCH: async (user, { body }) => savePost(user, await body(8 * 1024 * 1024)),
    DELETE: async (user, { body }) => deletePost(user, (await body()).id),
  },
  myths: {
    content: true,
    GET: user => adminMyths(user),
    POST: async (user, { body }) => saveMyth(user, await body(200000)),
    PATCH: async (user, { body }) => saveMyth(user, await body(200000)),
    DELETE: async (user, { body }) => deleteMyth(user, (await body()).id),
  },
  testimonials: {
    content: true,
    GET: user => adminTestimonials(user),
    POST: async (user, { body }) => saveTestimonial(user, await body(200000)),
    PATCH: async (user, { body }) => saveTestimonial(user, await body(200000)),
    DELETE: async (user, { body }) => deleteTestimonial(user, (await body()).id),
  },
  banners: {
    content: true,
    GET: user => adminSlides(user),
    POST: async (user, { body }) => saveSlide(user, await body()),
    PATCH: async (user, { body }) => saveSlide(user, await body()),
    DELETE: async (user, { body }) => deleteSlide(user, (await body()).id),
  },
  socials: {
    content: true,
    GET: user => adminSocials(user),
    POST: async (user, { body }) => saveSocial(user, await body()),
    PATCH: async (user, { body }) => saveSocial(user, await body()),
    DELETE: async (user, { body }) => deleteSocial(user, (await body()).id),
  },
  reorder: { content: true, POST: async (user, { body }) => reorder(user, await body()) },
  contact: {
    content: true,
    GET: user => adminContact(user),
    PATCH: async (user, { body }) => saveContact(user, await body()),
  },
  media: { GET: user => adminMedia(user) },
};

export { canViewLeads };
