// Health check shown to signed-in staff on the admin dashboard. Reports what is wrong and how
// to fix it, without exposing any secret values.
import { checkDatabase, checkRegion, database } from "./database.mjs";
import { checkRecordingsStorage, checkStorage } from "./storage.mjs";
import { siteOrigin } from "./seo.mjs";
import { alertsConfigured } from "./notify.mjs";

// The production site is often opened through its *.vercel.app address while the real domain is
// connected too. Treat that as fine when the configured domain actually serves the site.
async function siteReachable() {
  try {
    const response = await fetch(new URL("/robots.txt", siteOrigin), { cache: "no-store", redirect: "follow", signal: AbortSignal.timeout(5000) });
    return response.ok && (await response.text()).includes("Sitemap:");
  } catch {
    return false;
  }
}

// The owner account can change every setting and export every enquiry, so it should not rely on
// a password alone.
async function ownerTwoStep() {
  try {
    const row = await database().prepare("SELECT totpEnabled FROM users WHERE id = 'owner'").get();
    return Number(row?.totpEnabled)
      ? { ok: true, title: "Owner uses two-step login", fix: "", detail: "" }
      : { ok: false, title: "Owner sign-in uses only a password", fix: "Sign in as the owner, open My account and turn on two-step login with an authenticator app.", detail: "" };
  } catch {
    return { ok: true, title: "Owner two-step login could not be checked", fix: "", detail: "" };
  }
}

export async function setupStatus(requestHost = "") {
  const [databaseState, storage, recordings, reachable, twoStep] = await Promise.all([checkDatabase(), checkStorage(), checkRecordingsStorage(), siteReachable(), ownerTwoStep()]);
  const region = checkRegion();
  const siteHost = new URL(siteOrigin).host;
  const appOriginSet = Boolean((process.env.APP_ORIGIN || "").trim());
  const site = !appOriginSet && process.env.VERCEL === "1"
    ? { ok: false, title: "APP_ORIGIN is not set", fix: "Set APP_ORIGIN to your live address (for example https://www.ovirascience.com) so search engines index the right domain.", detail: "Using " + siteOrigin }
    : reachable || !requestHost || requestHost === siteHost
      ? { ok: true, title: "Live at " + siteHost, fix: "", detail: requestHost && requestHost !== siteHost ? "You are on " + requestHost + "; search engines are pointed at " + siteHost + "." : "" }
      : { ok: false, title: siteHost + " is not serving this site", fix: "Connect " + siteHost + " under Vercel > Settings > Domains, or set APP_ORIGIN to the address you actually use.", detail: "You are viewing " + requestHost + "." };
  return [
    { key: "database", label: "Database", ...databaseState },
    { key: "storage", label: "Image uploads", ...storage },
    { key: "recordings", label: "Recordings storage", ...recordings },
    { key: "site", label: "Site address (SEO)", ...site },
    ...(region ? [{ key: "region", label: "Speed", ...region }] : []),
    { key: "alerts", label: "Enquiry alerts", ...(await alertsConfigured()
      ? { ok: true, title: "New enquiries are emailed to you", fix: "", detail: "" }
      : { ok: false, title: "Nobody is emailed when an enquiry arrives", fix: "Connect the Titan mailbox under WhatsApp & email. Alerts go to that mailbox, or to ALERT_EMAIL_TO if it is set in Vercel.", detail: "" }) },
    { key: "owner-2fa", label: "Owner account", ...twoStep },
  ];
}
