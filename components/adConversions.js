// Tells Google Ads that an ad led to an enquiry, a call or a WhatsApp chat (see lib/ads.mjs).
// Rules kept here on purpose, because this is a health website:
// - only visitors who clicked a Google ad and accepted cookies after being told about this;
// - this tag sends the ad click reference and the kind of contact, never the form contents, a name
//   or a phone number (Google already receives page addresses through googleTags.js);
// - no advertising audiences or remarketing.
import { leadSource } from "./leadSource";

const consentKey = "ovira_consent_ads";
let active = null;

function gtag() { window.dataLayer.push(arguments); }

const allowed = () => { try { return localStorage.getItem(consentKey) === "granted"; } catch { return false; } };

export function startAds(config) {
  if (active || !config || !allowed()) return;
  const { adClickType, adClickId } = leadSource();
  if (!adClickId) return;
  active = config;
  window.dataLayer = window.dataLayer || [];
  // googleTags.js may already have set the defaults for this page (Analytics on, advertising off).
  // ad_user_data then stays denied: granting it lets the Tag Manager container look for names, phone
  // numbers and emails on the page and send them to Google Ads in scrambled form.
  const analytics = window.dataLayer.some(item => item[0] === "consent" && item[1] === "default");
  if (analytics) gtag("consent", "update", { ad_storage: "granted" });
  else gtag("consent", "default", { ad_storage: "granted", ad_user_data: "granted", ad_personalization: "denied", analytics_storage: "denied" });
  gtag("set", "allow_ad_personalization_signals", false);
  gtag("js", new Date());
  gtag("config", config.id, {
    send_page_view: false, allow_enhanced_conversions: false,
    page_location: window.location.origin + "/?" + adClickType + "=" + encodeURIComponent(adClickId),
    page_title: "OVIRA", page_referrer: "",
  });
  const script = document.createElement("script");
  script.async = true;
  script.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(config.id);
  document.head.append(script);
}

// kind: "lead", "Call" or "WhatsApp". Counted once per visit, so repeat taps do not inflate results.
export function countConversion(kind) {
  const label = active?.labels[kind];
  if (!label) return;
  const key = "ovira_counted_" + kind;
  try {
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");
  } catch {}
  gtag("event", "conversion", { send_to: active.id + "/" + label });
}

export function chooseAds(granted, config) {
  try { if (config) localStorage.setItem(consentKey, granted ? "granted" : "denied"); } catch {}
  if (granted) { startAds(config); return; }
  if (active) gtag("consent", "update", { ad_storage: "denied", ad_user_data: "denied" });
  active = null;
  // Remove the click cookies the Google tag may have stored.
  const domain = window.location.hostname.replace(/^www\./, "");
  for (const name of document.cookie.split(";").map(item => item.split("=")[0].trim()).filter(item => item.startsWith("_gcl"))) {
    for (const scope of ["", "; domain=." + domain]) document.cookie = name + "=; max-age=0; path=/" + scope;
  }
}
