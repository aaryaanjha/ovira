// Loads Google Tag Manager and Google Analytics 4 (IDs in lib/google-tags.mjs).
// Rules kept here on purpose, because this is a health website:
// - only for visitors who accepted cookies after being told about Google Analytics and Google Ads;
// - no advertising cookies, audiences or personalisation;
// - nothing from the forms is passed to Google by this code.
const consentKey = "ovira_consent_google_2";
let active = null;

function gtag() { window.dataLayer.push(arguments); }

const choice = () => { try { return localStorage.getItem(consentKey) || ""; } catch { return ""; } };

export function startGoogleTags(config) {
  if (!config || choice() !== "granted") return;
  if (active) {
    // Accepted again after withdrawing on the same page: the script is already there.
    window["ga-disable-" + config.analytics] = false;
    gtag("consent", "update", { analytics_storage: "granted" });
    return;
  }
  active = config;
  window.dataLayer = window.dataLayer || [];
  // Consent has to be set before anything else is queued.
  gtag("consent", "default", { analytics_storage: "granted", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" });
  gtag("js", new Date());
  gtag("config", config.analytics, { allow_google_signals: false, allow_ad_personalization_signals: false });
  // Tag Manager's "page view" triggers wait for this event.
  window.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
  // One script serves both: this container already includes the Analytics property, so loading
  // gtag/js as well would only download the same code twice.
  const script = document.createElement("script");
  script.async = true;
  script.src = "https://www.googletagmanager.com/gtm.js?id=" + encodeURIComponent(config.container);
  document.head.append(script);
}

// Visitors who accepted before Google Analytics and Google Ads were both named are asked again.
// If what Google receives changes, change the number in consentKey so everyone is asked again.
export const needsGoogleChoice = config => Boolean(config) && !choice();

export function chooseGoogleTags(granted, config) {
  if (!config) return;
  try { localStorage.setItem(consentKey, granted ? "granted" : "denied"); } catch {}
  if (granted) { startGoogleTags(config); return; }
  window["ga-disable-" + config.analytics] = true;
  if (active) gtag("consent", "update", { analytics_storage: "denied" });
  // Remove the visitor cookies Google Analytics stored (_ga and _ga_<property>).
  const domain = window.location.hostname.replace(/^www\./, "");
  for (const name of document.cookie.split(";").map(item => item.split("=")[0].trim()).filter(item => /^_ga(_|$)/.test(item))) {
    for (const scope of ["", "; domain=." + domain]) document.cookie = name + "=; max-age=0; path=/" + scope;
  }
}
