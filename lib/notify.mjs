// Email alerts to the owner through Resend (https://resend.com). Optional: without
// RESEND_API_KEY and ALERT_EMAIL_TO nothing is sent. Alerts never contain a lead's name, phone,
// email or message, only a reference and a link to the admin panel, so a forwarded or leaked
// alert gives nothing away.
import { siteOrigin } from "./seo.mjs";

const env = name => (process.env[name] || "").trim();

export function alertsConfigured() {
  return Boolean(env("RESEND_API_KEY") && env("ALERT_EMAIL_TO"));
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
