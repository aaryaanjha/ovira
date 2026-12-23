// Google Tag Manager and Google Analytics 4 for the public site. These IDs are public: they appear
// in the page source of every site that uses them. The tags load only after a visitor accepts
// cookies (components/googleTags.js), and never on Vercel previews, so test visits are not counted.
import { isPreview } from "./environment.mjs";

// The container also runs the Google Ads tag linked to it (AW-18584256544).
const tagIds = { container: "GTM-WF5SMZXR", analytics: "G-ZZKCW4NYL9" };

export function googleTagsConfig() {
  return isPreview() ? null : tagIds;
}

// Hosts Google lists for Tag Manager and Analytics 4 (developers.google.com/tag-platform/security/guides/csp).
// pagead2.googlesyndication.com is where the Ads tag reports while advertising consent is off. The
// other Ads hosts in that list are left out on purpose: they are used only for advertising cookies and
// for sending visitors' contact details, which googleTags.js keeps off (lib/ads.mjs adds its own).
// A tag added later inside Tag Manager that loads from another company also needs its host here.
export const googleTagsHosts = {
  script: ["https://www.googletagmanager.com"],
  connect: ["https://*.google-analytics.com", "https://*.analytics.google.com", "https://www.googletagmanager.com",
    "https://pagead2.googlesyndication.com"],
  frame: ["https://www.googletagmanager.com"],
};
