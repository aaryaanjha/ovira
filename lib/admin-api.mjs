// Every admin API action, with the permission it needs. app/api/admin/[resource]/route.js signs
// the person in, checks the request origin and rate limit, then calls the matching handler here.
import { can, canViewLeads } from "./roles.mjs";
import { audit, auditEntries } from "./audit.mjs";
import { database } from "./database.mjs";
import { activeSessions, signOutEverywhere } from "./auth.mjs";
import {
  addLead, addLeadNote, adminSettings, anonymizeLead, anonymizeOldLeads, dashboard, desk, deskResult, enquiryAlerts, exportAdConversions, exportLeads, importLeads, leadDetail,
  listLeads, partnerLeads, partnerUpdate, quickAction, reassignLeads, reports, saveAdminSettings, today, updateLead,
} from "./leads.mjs";
import {
  contactOptions, saveTelephonySettings, sendWhatsApp, setCallOutcome, telephonySettings, unreadWhatsApp,
} from "./telephony.mjs";
import {
  adminContact, adminMedia, adminMyths, adminPosts, adminSlides, adminSocials, adminTestimonials, deleteMyth, deletePost,
  deleteSlide, deleteSocial, deleteTestimonial, reorder, saveContact, saveMyth, savePost, saveSlide, saveSocial, saveTestimonial,
} from "./store.mjs";
import {
  changeOwnPassword, confirmTotp, createUser, disableTotp, listUsers, removeUser, resetUserPassword, rolePermissions, saveRolePermissions,
  saveUserOverrides, staffOptions, startTotp, updateUser, workHistory,
} from "./users.mjs";
import { setupStatus } from "./setup.mjs";
import { fetchMail, messageSettings, saveMessageSettings, sendMail } from "./client-messages.mjs";
import { changeMySpace, mySpace, openMyFile } from "./my-space.mjs";
import { changeStaffPhone, policyVersion, staffPhones } from "./staff-app.mjs";
import { addFile, listFiles, removeFile } from "./field-files.mjs";
import { stopViewing, viewScreen } from "./screen-view.mjs";
import { saveLocationSettings, staffLocations } from "./staff-locations.mjs";
import { deleteRecording, recordingSettings, saveRecordingSettings, shiftAudio } from "./recordings.mjs";
import { deskCheck, visits } from "./bookings.mjs";
import { browseHistory } from "./browse-history.mjs";
import { pushKey, removePush, savePush } from "./push.mjs";
import { ForbiddenError, InputError } from "./validation.mjs";
import { alertsConfigured, later } from "./notify.mjs";
import { exportSessions, forgetVisitor, heatmap, journey, overview, storageSummary, visitList } from "./analytics.mjs";

const need = (user, permission) => { if (!can(user, permission)) throw new ForbiddenError(); };

// `public: true` marks resources a person who must change their password can still use.
export const handlers = {
  me: { public: true, GET: user => user },

  // A person's own page at /staff/name. The only resource open to app-only people.
  "my-space": {
    GET: (user, { query }) => query.file ? openMyFile(user, query.file) : mySpace(user, query.person),
    POST: async (user, { body }) => changeMySpace(user, await body(3 * 1024 * 1024)),
  },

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
  // The office team's working list: call a new enquiry, confirm it, give it to a care executive.
  desk: {
    GET: (user, { query, ip }) => desk(user, query, ip),
    // A first call saves its result; an executive's report is checked with the client.
    POST: async (user, { body }) => {
      const data = await body();
      return data.verified === undefined ? deskResult(user, data) : deskCheck(user, data);
    },
  },
  appointments: { GET: user => visits(user) },
  "browse-history": { GET: (user, { query, ip }) => browseHistory(user, query.person, ip) },
  // Asked by the open page every half minute; does not keep the sign-in alive (see route.js).
  alerts: {
    GET: user => {
      if (can(user, "mail.send")) later(fetchMail, "Client mail");
      return enquiryAlerts(user);
    },
  },
  push: {
    GET: user => pushKey(user),
    POST: async (user, { body }) => savePush(user, await body(3000)),
    DELETE: async (user, { body }) => removePush(user, await body(3000)),
  },
  "lead-contact": { GET: (user, { query }) => contactOptions(user, String(query.id || "")) },
  calls: { PATCH: async (user, { body }) => setCallOutcome(user, await body()) },
  whatsapp: { POST: async (user, { body, ip }) => sendWhatsApp(user, await body(), ip) },
  mail: {
    POST: async (user, { body, ip }) => {
      const data = await body(20000);
      await sendMail(user, data, ip);
      return contactOptions(user, data.leadId);
    },
  },
  // Returns CSV text; the route sends it as a file download.
  "leads-export": { download: true, GET: (user, { query, ip }) => exportLeads(user, query, ip) },
  "leads-ads-export": {
    download: true,
    filename: () => "ovira-google-ads-conversions-" + new Date().toISOString().slice(0, 10) + ".csv",
    GET: (user, { query, ip }) => exportAdConversions(user, query, ip),
  },
  "leads-import": { POST: async (user, { body }) => importLeads(user, await body(2_200_000)) },
  "leads-reassign": { POST: async (user, { body }) => reassignLeads(user, await body()) },
  "leads-retention": { POST: async (user, { body }) => anonymizeOldLeads(user, await body()) },

  staff: { GET: user => staffOptions(user) },
  users: {
    GET: user => listUsers(user),
    POST: async (user, { body }) => {
      const data = await body();
      if (data.action === "reset-password") return resetUserPassword(user, data);
      if (data.action === "remove") return removeUser(user, data);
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
  // Company phones running the staff app, shifts, and the SMS and email settings they use.
  "staff-phones": {
    GET: user => staffPhones(user),
    POST: async (user, { body, ip }) => changeStaffPhone(user, await body(), ip),
  },
  "staff-files": {
    GET: user => (need(user, "users.manage"), listFiles()),
    POST: async (user, { body, ip }) => addFile(user, await body(3 * 1024 * 1024), ip),
    DELETE: async (user, { body, ip }) => removeFile(user, await body(), ip),
  },
  screen: {
    GET: (user, { query, ip }) => viewScreen(user, String(query.id || ""), policyVersion, ip),
    DELETE: async (user, { body }) => stopViewing(user, (await body()).id),
  },
  "client-messages": {
    GET: user => messageSettings(user),
    PATCH: async (user, { body }) => saveMessageSettings(user, await body()),
  },
  recordings: {
    GET: async (user, { query }) => query.shiftId ? shiftAudio(user, query.shiftId) : (need(user, "users.manage"), recordingSettings()),
    PATCH: async (user, { body }) => saveRecordingSettings(user, await body()),
    DELETE: async (user, { body, ip }) => deleteRecording(user, await body(), ip),
  },
  locations: {
    GET: (user, { query }) => staffLocations(user, query),
    PATCH: async (user, { body }) => saveLocationSettings(user, await body()),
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
      return { ...await adminSettings(), alerts: await alertsConfigured(), setup: await setupStatus(host) };
    },
    PATCH: async (user, { body }) => { need(user, "settings.manage"); return saveAdminSettings(user, await body()); },
  },

  // Website visitor analytics, owner only. Views are recorded in the activity log (not every refresh).
  "web-analytics": {
    GET: async (user, { query, ip }) => {
      need(user, "webanalytics.view");
      const view = String(query.view || "overview");
      if (view === "overview") {
        // One activity-log entry per person per half hour, not one per refresh.
        const since = new Date(Date.now() - 30 * 60000).toISOString();
        const recent = await database().prepare("SELECT 1 AS seen FROM audit_log WHERE userId = ? AND action = 'webanalytics.view' AND at > ?").get(user.id, since);
        if (!recent) await audit(user, "webanalytics.view", String(query.range || query.from || ""), "", ip);
        return overview(query);
      }
      if (view === "visits") return visitList(query);
      if (view === "journey") {
        await audit(user, "webanalytics.visitor", String(query.visitor || query.session || "").slice(0, 60), "", ip);
        return journey(query);
      }
      if (view === "heatmap") return heatmap(query);
      if (view === "storage") return storageSummary();
      throw new InputError("Unknown analytics view.");
    },
    POST: async (user, { body, ip }) => {
      need(user, "webanalytics.view");
      const data = await body(2000);
      if (data.action === "forget-visitor") {
        const removed = await forgetVisitor(String(data.visitorId || ""));
        await audit(user, "webanalytics.forget", String(data.visitorId || "").slice(0, 60), { sessions: removed }, ip);
        return { removed };
      }
      throw new InputError("Unknown analytics action.");
    },
  },
  "web-analytics-export": {
    download: true, filename: () => "ovira-visits-" + new Date().toISOString().slice(0, 10) + ".csv",
    GET: async (user, { query, ip }) => {
      need(user, "webanalytics.view");
      await audit(user, "webanalytics.export", String(query.range || query.from || ""), "", ip);
      return exportSessions(query);
    },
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
