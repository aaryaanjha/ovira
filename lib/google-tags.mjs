// Google Tag Manager and Google Analytics 4 for the public site. These IDs are public: they appear
// in the page source of every site that uses them. The tags load only after a visitor accepts
// cookies (components/googleTags.js), and never on Vercel previews, so test visits are not counted.
import { isPreview } from "./environment.mjs";

const tagIds = { container: "GTM-WF5SMZXR", analytics: "G-ZZKCW4NYL9" };

export function googleTagsConfig() {
  return isPreview() ? null : tagIds;
}

// Hosts Google lists for Tag Manager and Analytics 4 (developers.google.com/tag-platform/security/guides/csp).
// A tag added later inside Tag Manager that loads from another company also needs its host here.
export const googleTagsHosts = {
  script: ["https://*.googletagmanager.com"],
  connect: ["https://*.google-analytics.com", "https://*.analytics.google.com", "https://*.googletagmanager.com"],
  frame: ["https://www.googletagmanager.com"],
};
