"use client";

// First-party visitor analytics and the cookie choice banner. Events go only to our own
// /api/track endpoint (lib/analytics.mjs). Third-party scripts load only for visitors who accept:
// Google Tag Manager and Analytics (googleTags.js), and the optional Google Ads conversion tag for
// those who came from an ad (adConversions.js).
// Never collected by our own tracker: anything typed into a form, names, phone numbers, emails or query strings.
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { chooseAds, countConversion, startAds } from "./adConversions";
import { chooseGoogleTags, needsGoogleChoice, startGoogleTags } from "./googleTags";
import { leadSource } from "./leadSource";

const endpoint = "/api/track";
const consentKey = "ovira_consent";
const sessionKey = "ovira_sid";
const sessionTimeout = 30 * 60 * 1000;
const idleAfter = 60 * 1000;

const randomId = () => {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

function readConsent() {
  try { return localStorage.getItem(consentKey) || ""; } catch { return ""; }
}

// Not counted: the page shown inside the analytics heatmap, and devices the owner excluded.
function disabled() {
  try {
    if (window.top !== window.self) return true;
    return localStorage.getItem("ovira_analytics_ignore") === "1";
  } catch { return true; }
}

function sessionStore(consented) {
  try { return consented ? localStorage : sessionStorage; } catch { return null; }
}

// One session lasts until 30 minutes without activity.
function sessionId(consented) {
  const store = sessionStore(consented);
  const now = Date.now();
  try {
    const saved = JSON.parse(store?.getItem(sessionKey) || "null");
    if (saved && typeof saved.id === "string" && now - saved.last < sessionTimeout) {
      store.setItem(sessionKey, JSON.stringify({ id: saved.id, last: now }));
      return { id: saved.id, fresh: false };
    }
  } catch {}
  const id = randomId();
  try { store?.setItem(sessionKey, JSON.stringify({ id, last: now })); } catch {}
  return { id, fresh: true };
}

function campaignMeta() {
  const params = new URLSearchParams(window.location.search);
  const read = name => (params.get(name) || "").slice(0, 150);
  let ad = "";
  if (params.get("gclid") || params.get("gbraid") || params.get("wbraid")) ad = "google";
  else if (params.get("fbclid")) ad = "meta";
  else if (params.get("msclkid")) ad = "microsoft";
  let ref = "";
  try { if (document.referrer && new URL(document.referrer).host !== window.location.host) ref = document.referrer.split("?")[0].slice(0, 300); } catch {}
  return {
    ref, ad, us: read("utm_source"), um: read("utm_medium"), uc: read("utm_campaign"), ut: read("utm_term"), ux: read("utm_content"),
    sc: window.screen ? window.screen.width + "x" + window.screen.height : "",
    lang: (navigator.language || "").slice(0, 20),
    tz: (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch { return ""; } })(),
  };
}

// The text a person would read on a button or link. Form fields are never read.
function labelFor(element) {
  if (!element) return "";
  const own = element.getAttribute("data-track") || element.getAttribute("aria-label") || element.getAttribute("title");
  if (own) return own.trim().slice(0, 80);
  if (element.matches("img")) return (element.getAttribute("alt") || "image").slice(0, 80);
  return (element.innerText || element.textContent || "").replace(/\s+/g, " ").trim().slice(0, 80);
}

function contactKind(href) {
  if (/^tel:/i.test(href)) return "Call";
  if (/wa\.me|whatsapp/i.test(href)) return "WhatsApp";
  if (/^mailto:/i.test(href)) return "Email";
  if (/maps\.google|goo\.gl\/maps|maps\.app|google\.[a-z.]+\/maps/i.test(href)) return "Directions";
  return "";
}

function createTracker() {
  const state = {
    consented: readConsent() === "granted", sid: "", fresh: false, queue: [], pv: "", path: "",
    engaged: 0, activeSince: 0, lastInput: Date.now(), maxScroll: 0, metaSent: false, clicks: [], errors: 0,
    lcp: 0, cls: 0, inp: 0, timer: 0, ping: 0, forms: new Set(),
  };

  const begin = () => {
    const session = sessionId(state.consented);
    if (session.id !== state.sid) { state.sid = session.id; state.metaSent = false; }
    state.fresh = session.fresh;
  };

  const flush = (useBeacon = false) => {
    if (!state.queue.length || !state.sid) return;
    const events = state.queue.splice(0, 50);
    const body = { sid: state.sid, c: state.consented ? 1 : 0, now: Date.now(), e: events };
    if (!state.metaSent) { body.m = state.meta || campaignMeta(); state.metaSent = true; }
    const json = JSON.stringify(body);
    let sent = false;
    if (useBeacon && navigator.sendBeacon) {
      try { sent = navigator.sendBeacon(endpoint, new Blob([json], { type: "application/json" })); } catch {}
    }
    if (!sent) {
      fetch(endpoint, { method: "POST", body: json, keepalive: json.length < 60000, credentials: "same-origin",
        headers: { "Content-Type": "application/json" } }).catch(() => {});
    }
    if (state.queue.length) flush(useBeacon);
  };

  const push = event => {
    begin();
    state.queue.push({ ...event, ts: Date.now() });
    clearTimeout(state.timer);
    if (state.queue.length >= 20) flush();
    else state.timer = setTimeout(() => flush(), 4000);
  };

  const engagedNow = () => state.engaged + (state.activeSince ? Math.min(Date.now() - state.activeSince, idleAfter) : 0);
  const pause = () => {
    if (state.activeSince) state.engaged += Math.min(Date.now() - state.activeSince, Math.max(0, state.lastInput + idleAfter - state.activeSince));
    state.activeSince = 0;
  };
  const resume = () => {
    state.lastInput = Date.now();
    if (!state.activeSince && document.visibilityState === "visible") state.activeSince = Date.now();
  };

  const scrollDepth = () => {
    const doc = document.documentElement;
    const height = Math.max(doc.scrollHeight, document.body?.scrollHeight || 0);
    if (!height) return 0;
    return Math.min(100, Math.round(((window.scrollY || doc.scrollTop) + window.innerHeight) / height * 100));
  };

  const endPage = (useBeacon = false) => {
    if (!state.pv) return;
    pause();
    push({ t: "leave", pv: state.pv, p: state.path, ms: state.engaged, sc: state.maxScroll });
    if (state.lcp) push({ t: "vital", pv: state.pv, p: state.path, l: "LCP", v: Math.round(state.lcp) });
    if (state.cls) push({ t: "vital", pv: state.pv, p: state.path, l: "CLS", v: Math.round(state.cls * 1000) });
    if (state.inp) push({ t: "vital", pv: state.pv, p: state.path, l: "INP", v: Math.round(state.inp) });
    state.lcp = state.cls = state.inp = 0;
    flush(useBeacon);
  };

  const pageview = path => {
    if (state.pv) endPage();
    state.meta = campaignMeta();
    begin();
    state.pv = randomId();
    state.path = path;
    state.engaged = 0;
    state.maxScroll = scrollDepth();
    state.errors = 0;
    state.forms = new Set();
    resume();
    push({ t: "pageview", pv: state.pv, p: path, title: document.title.slice(0, 160) });
  };

  const onClick = event => {
    const raw = event.target instanceof Element ? event.target : null;
    if (!raw || raw.closest("input, textarea, select, [contenteditable], .cookie-banner")) return;
    resume();
    const element = raw.closest("a, button, [role=button], summary, label, [data-track], img") || raw;
    const doc = document.documentElement;
    const width = Math.max(doc.scrollWidth, 1);
    const point = {
      pv: state.pv, p: state.path, l: element === raw && !raw.closest("a, button") ? "" : labelFor(element),
      x: Math.round(event.pageX / width * 1000), y: Math.round(event.pageY), w: window.innerWidth, ph: doc.scrollHeight,
    };
    const link = raw.closest("a[href]");
    const href = link ? link.getAttribute("href") || "" : "";
    if (href) {
      const kind = contactKind(href);
      if (kind) { point.h = kind; push({ t: "contact", p: state.path, pv: state.pv, l: kind }); }
      else {
        try {
          const url = new URL(href, window.location.href);
          if (url.host !== window.location.host) { point.h = url.host; push({ t: "outbound", p: state.path, pv: state.pv, l: url.host, h: url.host }); }
          else point.h = url.pathname.slice(0, 120);
        } catch {}
      }
    }
    push({ t: "click", ...point });
    // Three quick clicks in the same spot: the visitor is frustrated.
    const now = Date.now();
    state.clicks = state.clicks.filter(click => now - click.at < 1000 && Math.abs(click.x - event.clientX) < 30 && Math.abs(click.y - event.clientY) < 30);
    state.clicks.push({ at: now, x: event.clientX, y: event.clientY });
    if (state.clicks.length >= 3) {
      push({ t: "rage", ...point });
      state.clicks = [];
    }
  };

  const onFocus = event => {
    const field = event.target instanceof Element ? event.target.closest("input, textarea, select") : null;
    const form = field?.closest("form");
    if (!form) return;
    const name = (form.getAttribute("aria-label") || form.getAttribute("name") || form.id || form.className || "form").toString().slice(0, 60);
    if (state.forms.has(name)) return;
    state.forms.add(name);
    push({ t: "form_start", p: state.path, pv: state.pv, l: name });
  };

  let scrollFrame = 0;
  const onScroll = () => {
    if (scrollFrame) return;
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = 0;
      state.maxScroll = Math.max(state.maxScroll, scrollDepth());
      resume();
    });
  };

  const onVisibility = () => {
    if (document.visibilityState === "hidden") endPageSoft();
    else resume();
  };
  // Hidden tab: send what we have, but keep the page view open in case the visitor returns.
  const endPageSoft = () => {
    pause();
    if (state.pv) push({ t: "leave", pv: state.pv, p: state.path, ms: state.engaged, sc: state.maxScroll });
    flush(true);
  };

  const onError = event => {
    if (state.errors++ >= 5) return;
    push({ t: "error", p: state.path, pv: state.pv, l: String(event.message || "Script error").slice(0, 80) });
  };
  const onLead = event => push({ t: "lead", p: state.path, pv: state.pv, l: String(event.detail?.form || "enquiry").slice(0, 60) });

  const observers = [];
  const observe = (type, callback, options = {}) => {
    try {
      const observer = new PerformanceObserver(list => list.getEntries().forEach(callback));
      observer.observe({ type, buffered: true, ...options });
      observers.push(observer);
    } catch {}
  };

  const start = initialPath => {
    document.addEventListener("click", onClick, { capture: true, passive: true });
    document.addEventListener("focusin", onFocus, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    ["keydown", "pointermove", "touchstart"].forEach(name => window.addEventListener(name, resume, { passive: true }));
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", () => endPage(true));
    window.addEventListener("error", onError);
    window.addEventListener("ovira:lead", onLead);
    observe("largest-contentful-paint", entry => { state.lcp = entry.startTime; });
    observe("layout-shift", entry => { if (!entry.hadRecentInput) state.cls += entry.value; });
    observe("event", entry => { state.inp = Math.max(state.inp, entry.duration); }, { durationThreshold: 40 });
    state.ping = setInterval(() => {
      if (document.visibilityState !== "visible" || !state.pv) return;
      if (Date.now() - state.lastInput > idleAfter) pause();
      push({ t: "ping", pv: state.pv, p: state.path, ms: engagedNow(), sc: state.maxScroll });
    }, 20000);
    pageview(initialPath);
  };

  const setConsent = granted => {
    state.consented = granted;
    if (granted && state.sid) {
      // Keep the current visit going; it is linked to the visitor from now on.
      try { localStorage.setItem(sessionKey, JSON.stringify({ id: state.sid, last: Date.now() })); } catch {}
    } else {
      state.sid = "";
      begin();
    }
    state.metaSent = false;
    push({ t: "consent", p: state.path, v: granted ? 1 : 0 });
    flush();
  };

  return { start, pageview, setConsent, path: () => state.path };
}

export function CookieSettingsLink() {
  return <button type="button" className="footer-cookie-link" onClick={() => window.dispatchEvent(new Event("ovira:cookie-settings"))}>Cookie settings</button>;
}

export default function Tracker({ ads = null, google = null }) {
  const pathname = usePathname();
  const tracker = useRef(null);
  const [banner, setBanner] = useState(false);

  useEffect(() => {
    // Remember the landing page's campaign tags and ad click ID for this tab, so an enquiry sent
    // from a later page is still credited to the ad. Nothing is sent until the form is submitted.
    leadSource();
    if (disabled()) return;
    // "Only essential" stays as chosen; an older "Accept" did not cover Google, so ask again.
    if (!readConsent() || (readConsent() === "granted" && needsGoogleChoice(google))) setBanner(true);
    // Before the ads tag below, so the consent defaults are set first.
    startGoogleTags(google);
    const instance = createTracker();
    tracker.current = instance;
    instance.start(window.location.pathname);
    const open = () => setBanner(true);
    window.addEventListener("ovira:cookie-settings", open);
    return () => window.removeEventListener("ovira:cookie-settings", open);
  }, [google]);

  useEffect(() => {
    const instance = tracker.current;
    if (instance && pathname && instance.path() !== pathname) instance.pageview(pathname);
  }, [pathname]);

  useEffect(() => {
    if (!ads || disabled()) return;
    startAds(ads);
    const onClick = event => {
      const href = event.target instanceof Element && event.target.closest("a[href]")?.getAttribute("href");
      if (href) countConversion(contactKind(href));
    };
    const onLead = () => countConversion("lead");
    document.addEventListener("click", onClick, { capture: true, passive: true });
    window.addEventListener("ovira:lead", onLead);
    return () => {
      document.removeEventListener("click", onClick, { capture: true });
      window.removeEventListener("ovira:lead", onLead);
    };
  }, [ads]);

  function choose(granted) {
    try { localStorage.setItem(consentKey, granted ? "granted" : "denied"); } catch {}
    tracker.current?.setConsent(granted);
    chooseGoogleTags(granted, google);
    chooseAds(granted, ads);
    setBanner(false);
  }

  if (!banner) return null;
  return <section className="cookie-banner" role="region" aria-label="Cookie choice">
    <p><strong>Your privacy matters.</strong> We use cookies to understand how this site is used and to improve it.{" "}
      {google ? "If you accept, Google Analytics and Google Ads also receive the pages you visit, never your name, number or what you type." : "Nothing is shared with or sold to anyone."}
      {ads ? " If a Google ad brought you here, we also tell Google that the ad led to an enquiry." : ""}{" "}
      <a href="/privacy#cookies">How we use cookies</a></p>
    <div className="cookie-banner-actions">
      <button type="button" className="cookie-button quiet" onClick={() => choose(false)}>Only essential</button>
      <button type="button" className="cookie-button" onClick={() => choose(true)}>Accept</button>
    </div>
  </section>;
}
