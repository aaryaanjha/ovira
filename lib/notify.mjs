// Email alerts to the owner, sent from Ovira's own Titan mailbox (WhatsApp & email in the admin
// portal). No other email service is involved. Alerts never contain a lead's name, phone, email or
// message, only a reference and a link to the admin portal, so a forwarded or leaked alert gives
// nothing away. They go to ALERT_EMAIL_TO, or to the mailbox itself when that is not set.
import { after } from "next/server.js"; // .js so plain Node (npm test) can load it too
import { liveEnv } from "./environment.mjs";
import { siteOrigin } from "./seo.mjs";

// Loaded when needed: client-messages.mjs depends on files that use this one.
const mailbox = () => import("./client-messages.mjs");

export const alertsConfigured = async () => (await mailbox()).mailboxReady();

// Sends an alert once the visitor has their answer. Vercel can pause a function as soon as it has
// responded; after() keeps it running until the email has gone. Outside a request (tests, scripts)
// the alert is simply sent.
export function alertLater(subject, lines) {
  later(async () => { if (await alertsConfigured() && !await sendAlert(subject, lines)) await sendAlert(subject, lines); }, "Alert email");
}

// Runs a follow-up job once the person has their answer; a failure is logged and never shown.
export function later(job, label) {
  const run = () => Promise.resolve().then(job).catch(error => console.error(label + " failed: " + error.message));
  try { after(run); } catch { void run(); }
}

export async function sendAlert(subject, lines) {
  const to = liveEnv("ALERT_EMAIL_TO").split(",").map(value => value.trim()).filter(Boolean);
  try {
    await (await mailbox()).sendOfficeMail(to, "[OVIRA] " + subject, [...lines, "", "Open the admin portal: " + new URL("/admin", siteOrigin).href].join("\n"));
    return true;
  } catch (error) {
    console.error("Alert email failed: " + (error.code || "unknown"));
    return false;
  }
}
