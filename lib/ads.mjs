// Optional Google Ads conversion counting. Nothing is loaded until GOOGLE_ADS_ID and at least one
// conversion label are set in Vercel, and then only for visitors who came from a Google ad and
// accepted cookies (components/adConversions.js).
import { isPreview } from "./environment.mjs";

const label = name => {
  const value = (process.env[name] || "").trim();
  return /^[A-Za-z0-9_-]{5,60}$/.test(value) ? value : "";
};

export function adsConfig() {
  const id = (process.env.GOOGLE_ADS_ID || "").trim().toUpperCase();
  if (isPreview() || !/^AW-\d{6,15}$/.test(id)) return null;
  const labels = {
    lead: label("GOOGLE_ADS_LEAD_LABEL"), Call: label("GOOGLE_ADS_CALL_LABEL"), WhatsApp: label("GOOGLE_ADS_WHATSAPP_LABEL"),
  };
  return Object.values(labels).some(Boolean) ? { id, labels } : null;
}

// Hosts Google lists for Ads conversion tags (developers.google.com/tag-platform/security/guides/csp).
export const adsHosts = {
  script: ["https://www.googletagmanager.com", "https://www.googleadservices.com", "https://googleads.g.doubleclick.net", "https://www.google.com"],
  connect: ["https://www.googletagmanager.com", "https://www.googleadservices.com", "https://googleads.g.doubleclick.net",
    "https://pagead2.googlesyndication.com", "https://ad.doubleclick.net", "https://www.google.com", "https://www.google.co.in"],
  frame: ["https://www.googletagmanager.com"],
};
