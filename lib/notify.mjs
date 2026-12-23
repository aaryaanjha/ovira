// Email alerts to the owner through Resend (https://resend.com). Optional: without
// RESEND_API_KEY and ALERT_EMAIL_TO nothing is sent. Alerts never contain a lead's name, phone,
// email or message, only a reference and a link to the admin panel, so a forwarded or leaked
// alert gives nothing away.
import { after } from "next/server.js"; // .js so plain Node (npm test) can load it too
import { liveEnv } from "./environment.mjs";
import { siteOrigin } from "./seo.mjs";

const env = liveEnv;

export function alertsConfigured() {
  return Boolean(env("RESEND_API_KEY") && env("ALERT_EMAIL_TO"));
}

// Sends an alert once the visitor has their answer. Vercel can pause a function as soon as it has
// responded; after() keeps it running until the email has gone. Outside a request (tests, scripts)
// the alert is simply sent.
export function alertLater(subject, lines) {
  const send = async () => await sendAlert(subject, lines) || (alertsConfigured() && sendAlert(subject, lines));
  try { after(send); } catch { void send(); }
}

// Runs a follow-up job once the person has their answer; a failure is logged and never shown.
export function later(job, label) {
  const run = () => Promise.resolve().then(job).catch(error => console.error(label + " failed: " + error.message));
  try { after(run); } catch { void run(); }
}

export async function sendAlert(subject, lines) {
  if (!alertsConfigured()) return false;
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + env("RESEND_API_KEY"), "Content-Type": "application/json" },
      body: JSON.stringify({
        from: env("ALERT_EMAIL_FROM") || "OVIRA Admin <onboarding@resend.dev>",
        to: env("ALERT_EMAIL_TO").split(",").map(value => value.trim()).filter(Boolean),
        subject: "[OVIRA] " + subject,
        text: [...lines, "", "Open the admin panel: " + new URL("/admin", siteOrigin).href].join("\n"),
      }),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) console.error("Alert email failed (" + response.status + ").");
    return response.ok;
  } catch (error) {
    console.error("Alert email failed: " + error.message);
    return false;
  }
}
