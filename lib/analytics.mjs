// First-party website analytics. Everything is stored in the site's own database and is only
// readable by the owner (see roles "webanalytics.view"). Nothing is sent to any third party.
//
// Privacy rules (India DPDP Act):
// - A visitor is only given a lasting ID (the ovira_vid cookie) after accepting cookies.
// - Without consent we count anonymous page views and clicks only: no visitor ID, no IP, no city.
// - Full IP addresses are never stored: we keep a masked IP (last part removed) and a keyed hash
//   that lets us count unique networks without being able to recover the address.
// - Form contents, names, phone numbers and emails are never collected by the tracker.
// - Raw data older than the retention period is deleted automatically.
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { database } from "./database.mjs";
import { InputError } from "./validation.mjs";

export const visitorCookie = "ovira_vid";
export const visitorCookieLifetime = 365 * 24 * 60 * 60;
export const retentionDays = 400;
const istOffset = 330 * 60 * 1000;

const env = name => (process.env[name] || "").trim().replace(/^(["'])(.*)\1$/s, "$2").trim();
let fallbackSecret;
function hashSecret() {
  const secret = env("ANALYTICS_SECRET") || env("ADMIN_SESSION_SECRET");
  if (secret) return secret;
  fallbackSecret ||= randomBytes(32).toString("hex");
  return fallbackSecret;
}

// ---------- Small helpers ----------

const text = (value, max) => typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) : "";
const int = (value, min, max) => {
  const number = Math.round(Number(value));
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : 0;
};
const num = value => Number(value) || 0;

export const validId = value => typeof value === "string" && /^[A-Za-z0-9_-]{16,48}$/.test(value);

// Year-month-day, hour and weekday in India time, stored with each row so reports never need
// database-specific date functions.
export function istParts(ms) {
  const date = new Date(ms + istOffset);
  return { day: date.toISOString().slice(0, 10), hour: date.getUTCHours(), weekday: date.getUTCDay() };
}

export function istDay(ms = Date.now()) {
  return istParts(ms).day;
}

// Path only, never the query string (which could carry anything), lower-cased and trimmed.
export function cleanPath(value) {
  let path = text(value, 300) || "/";
  try { path = new URL(path, "https://x.invalid").pathname; } catch { path = "/"; }
  path = path.replace(/\/{2,}/g, "/");
  if (path.length > 1) path = path.replace(/\/$/, "");
  return path.slice(0, 200) || "/";
}

export function maskIp(ip) {
  const value = text(ip, 64);
  if (!value) return "";
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(value)) return value.split(".").slice(0, 3).join(".") + ".0";
  if (value.includes(":")) {
    const groups = value.split("::")[0].split(":").filter(Boolean);
    return groups.slice(0, 3).join(":") + "::";
  }
  return "";
}

export function hashIp(ip) {
  const value = text(ip, 64);
  return value ? createHmac("sha256", hashSecret()).update("ip:" + value).digest("hex").slice(0, 16) : "";
}

const botPattern = /bot|crawl|spider|slurp|headless|lighthouse|pagespeed|preview|facebookexternalhit|embedly|quora link|bingpreview|phantom|puppeteer|playwright|python|curl|wget|httpclient|java\/|go-http|axios|node-fetch|monitor|uptime|scan/i;
export const isBot = userAgent => !userAgent || botPattern.test(userAgent);

export function parseUserAgent(userAgent = "") {
  const ua = String(userAgent);
  const tablet = /iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(ua);
  const mobile = !tablet && /Mobi|iPhone|iPod|Android|Windows Phone|Opera Mini/i.test(ua);
  const device = tablet ? "Tablet" : mobile ? "Mobile" : "Desktop";
  const os = /Windows NT/i.test(ua) ? "Windows"
    : /iPhone|iPad|iPod/i.test(ua) ? "iOS"
      : /Android/i.test(ua) ? "Android"
        : /CrOS/i.test(ua) ? "ChromeOS"
          : /Mac OS X|Macintosh/i.test(ua) ? "macOS"
            : /Linux/i.test(ua) ? "Linux" : "Other";
  const browser = /Edg\//i.test(ua) ? "Edge"
    : /SamsungBrowser/i.test(ua) ? "Samsung Internet"
      : /OPR\/|Opera/i.test(ua) ? "Opera"
        : /UCBrowser/i.test(ua) ? "UC Browser"
          : /FBAN|FBAV|Instagram/i.test(ua) ? "Facebook / Instagram app"
            : /Firefox|FxiOS/i.test(ua) ? "Firefox"
              : /CriOS|Chrome/i.test(ua) ? "Chrome"
                : /Safari/i.test(ua) ? "Safari" : "Other";
  return { device, os, browser };
}

const searchHosts = /(^|\.)(google|bing|yahoo|duckduckgo|ecosia|yandex|baidu|startpage|brave|qwant)\./i;
const socialHosts = /(^|\.)(facebook|fb|instagram|t\.co|twitter|x\.com|linkedin|lnkd|youtube|youtu\.be|whatsapp|wa\.me|pinterest|reddit|quora|threads|snapchat|telegram|sharechat|moj)\b/i;

// Marketing channel for a session, from campaign tags, ad click IDs and the referring site.
export function classifyChannel({ referrerHost = "", utmSource = "", utmMedium = "", adClick = "" }) {
  const source = utmSource.toLowerCase();
  const medium = utmMedium.toLowerCase();
  const paid = /cpc|ppc|paid|display|cpm|ads?$/.test(medium);
  if (adClick === "google" || (paid && /google|youtube/.test(source))) return "Paid search";
  if (adClick === "meta" || (paid && /facebook|instagram|meta|fb|ig/.test(source))) return "Paid social";
  if (paid) return "Paid other";
  if (/e-?mail|newsletter/.test(medium) || /e-?mail|newsletter/.test(source)) return "Email";
  if (/whatsapp|sms/.test(medium) || /whatsapp/.test(source)) return "WhatsApp / SMS";
  if (/social/.test(medium) || socialHosts.test(source) || socialHosts.test(referrerHost)) return "Organic social";
  if (/organic/.test(medium) || searchHosts.test(referrerHost) || /google|bing/.test(source)) return "Organic search";
  if (referrerHost || source) return "Referral";
  return "Direct";
}

// What a page is about, so the owner can see which services people are interested in.
const topicRules = [
  [/egg[-_ ]?freez|fertility[-_ ]?preserv/, "Egg freezing"],
  [/iui|insemination/, "IUI"],
  [/amh|egg[-_ ]?quality|ovarian[-_ ]?reserve|low[-_ ]?egg/, "Egg quality & AMH"],
  [/tube|hsg|fallopian/, "Fallopian tubes"],
  [/test|diagnos|scan|hormone/, "Fertility tests"],
  [/retriev|stimulat|injection|trigger/, "IVF procedure steps"],
  [/icsi/, "ICSI"],
  [/pcos|pcod/, "PCOS / PCOD"],
  [/endometrios/, "Endometriosis"],
  [/sperm|male|semen/, "Male fertility"],
  [/ovulat|cycle|period/, "Ovulation & cycles"],
  [/cost|price|fees|emi|afford/, "Cost of treatment"],
  [/success|chance|age/, "Success & age"],
  [/donor|surroga/, "Donor & surrogacy"],
  [/embryo|transfer|blastocyst/, "Embryo transfer"],
  [/miscarr|pregnancy[-_ ]?loss/, "Pregnancy loss"],
  [/stress|emotion|mental|wellbeing/, "Emotional wellbeing"],
  [/diet|food|lifestyle|weight|yoga/, "Lifestyle & diet"],
  [/ivf/, "IVF"],
];
export function pageTopic(path) {
  const value = path.toLowerCase();
  if (value === "/") return "Home page";
  if (value.startsWith("/contact")) return "Contact / appointment";
  if (value.startsWith("/myths")) return "Myths & facts";
  if (value.startsWith("/about")) return "About OVIRA";
  if (value.startsWith("/ivf-blog")) return "Blog list";
  if (value.startsWith("/privacy") || value.startsWith("/terms")) return "Legal pages";
  for (const [pattern, topic] of topicRules) if (pattern.test(value)) return topic;
  return value.startsWith("/article") ? "Other articles" : "Other pages";
}

const eventTypes = new Set(["pageview", "ping", "leave", "click", "rage", "contact", "outbound", "form_start", "lead", "error", "vital", "consent"]);

// ---------- Collecting ----------

// Stores one batch from the tracker. `context` comes from the server (never trusted from the page).
export async function ingest(payload, context) {
  if (!payload || typeof payload !== "object") throw new InputError("Invalid payload.");
  const sessionId = payload.sid;
  if (!validId(sessionId)) throw new InputError("Invalid session.");
  const events = Array.isArray(payload.e) ? payload.e.slice(0, 60) : [];
  if (!events.length) return;
  const consent = Boolean(context.visitorId);
  const now = context.now || Date.now();
  const clientNow = num(payload.now) || now;
  const db = database();

  const meta = payload.m && typeof payload.m === "object" ? payload.m : {};
  const { device, os, browser } = parseUserAgent(context.userAgent);
  let referrerHost = "";
  const referrer = text(meta.ref, 300);
  try { if (referrer) referrerHost = new URL(referrer).hostname.replace(/^www\./, "").toLowerCase().slice(0, 100); } catch {}
  if (referrerHost && context.host && referrerHost === context.host.replace(/^www\./, "").split(":")[0]) referrerHost = "";
  const utm = {
    utmSource: text(meta.us, 100).toLowerCase(), utmMedium: text(meta.um, 100).toLowerCase(),
    utmCampaign: text(meta.uc, 150), utmTerm: text(meta.ut, 150), utmContent: text(meta.ux, 150),
  };
  const adClick = ["google", "meta", "microsoft"].includes(meta.ad) ? meta.ad : "";
  const channel = classifyChannel({ referrerHost, utmSource: utm.utmSource, utmMedium: utm.utmMedium, adClick });
  const source = utm.utmSource || referrerHost || (adClick ? adClick : "(direct)");
  const ipMasked = consent ? maskIp(context.ip) : "";
  const ipHash = consent ? hashIp(context.ip) : "";
  const country = text(context.country, 8);
  const region = consent ? text(context.region, 60) : "";
  const city = consent ? text(context.city, 80) : "";
  const visitorId = context.visitorId || "";
  const iso = new Date(now).toISOString();
  const parts = istParts(now);

  let isNew = 0;
  if (visitorId) {
    const known = await db.prepare("SELECT id FROM web_visitors WHERE id = ?").get(visitorId);
    if (!known) {
      isNew = 1;
      await db.prepare(`INSERT OR IGNORE INTO web_visitors (id, firstSeen, lastSeen, sessions, pageviews, device, os, browser,
        country, region, city, ipMasked, ipHash, firstSource, firstChannel, firstCampaign, firstLanding, leads, contacts)
        VALUES (?, ?, ?, 0, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0)`).run(visitorId, iso, iso, device, os, browser,
        country, region, city, ipMasked, ipHash, source, channel, utm.utmCampaign, cleanPath(events.find(item => item?.t === "pageview")?.p || "/"));
    }
  }

  const sessionInsert = await db.prepare(`INSERT OR IGNORE INTO web_sessions (id, visitorId, consent, startedAt, lastAt, day, hour, weekday,
    landing, exitPage, pageviews, engagedMs, maxScroll, channel, source, referrer, referrerHost, utmSource, utmMedium, utmCampaign,
    utmTerm, utmContent, adClick, device, os, browser, screen, language, timezone, country, region, city, ipMasked, ipHash, isNew,
    leads, contacts, formStarts, clicks)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', '', 0, 0, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0)`)
    .run(sessionId, visitorId, consent ? 1 : 0, iso, iso, parts.day, parts.hour, parts.weekday, channel, source,
      consent ? referrer.split("?")[0] : "", referrerHost, utm.utmSource, utm.utmMedium, utm.utmCampaign, utm.utmTerm, utm.utmContent,
      adClick, device, os, browser, consent ? text(meta.sc, 20) : "", text(meta.lang, 20), consent ? text(meta.tz, 50) : "",
      country, region, city, ipMasked, ipHash, isNew);
  const newSession = Number(sessionInsert?.changes) > 0;
  if (!newSession) {
    // A session that began before consent picks up the visitor ID once it is given.
    if (visitorId) {
      await db.prepare(`UPDATE web_sessions SET visitorId = ?, consent = 1, region = ?, city = ?, ipMasked = ?, ipHash = ?,
        screen = CASE WHEN screen = '' THEN ? ELSE screen END WHERE id = ? AND visitorId = ''`)
        .run(visitorId, region, city, ipMasked, ipHash, text(meta.sc, 20), sessionId);
    }
  } else if (visitorId) {
    await db.prepare("UPDATE web_visitors SET sessions = sessions + 1, lastSeen = ?, device = ?, os = ?, browser = ?, country = ?, region = ?, city = ?, ipMasked = ?, ipHash = ? WHERE id = ?")
      .run(iso, device, os, browser, country, region, city, ipMasked, ipHash, visitorId);
  }

  const counters = { pageviews: 0, leads: 0, contacts: 0, formStarts: 0, clicks: 0 };
  let exitPage = "";
  let firstPage = "";
  let maxScroll = 0;
  let engagedDelta = 0;
  for (const event of events) {
    if (!event || typeof event !== "object" || !eventTypes.has(event.t)) continue;
    const at = new Date(Math.min(now, Math.max(now - 10 * 60000, now - (clientNow - (num(event.ts) || clientNow))))).toISOString();
    const path = cleanPath(event.p);
    const pageviewId = validId(event.pv) ? event.pv : "";
    if (event.t === "pageview" && pageviewId) {
      const inserted = await db.prepare(`INSERT OR IGNORE INTO web_pageviews (id, sessionId, visitorId, at, day, path, title, topic,
        engagedMs, scroll, isEntry, isExit, device) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, 1, ?)`)
        .run(pageviewId, sessionId, visitorId, at, parts.day, path, text(event.title, 160), pageTopic(path),
          newSession && counters.pageviews === 0 ? 1 : 0, device);
      if (Number(inserted?.changes) > 0) {
        await db.prepare("UPDATE web_pageviews SET isExit = 0 WHERE sessionId = ? AND id <> ? AND isExit = 1").run(sessionId, pageviewId);
        counters.pageviews++;
        firstPage ||= path;
        exitPage = path;
      }
      continue;
    }
    if ((event.t === "ping" || event.t === "leave") && pageviewId) {
      const engaged = int(event.ms, 0, 4 * 60 * 60 * 1000);
      const scroll = int(event.sc, 0, 100);
      const previous = await db.prepare("SELECT engagedMs, scroll FROM web_pageviews WHERE id = ? AND sessionId = ?").get(pageviewId, sessionId);
      if (previous) {
        const before = num(previous.engagedMs);
        if (engaged > before) engagedDelta += engaged - before;
        await db.prepare("UPDATE web_pageviews SET engagedMs = ?, scroll = ? WHERE id = ?")
          .run(Math.max(before, engaged), Math.max(num(previous.scroll), scroll), pageviewId);
      }
      maxScroll = Math.max(maxScroll, scroll);
      continue;
    }
    if (event.t === "consent") continue;
    const label = text(event.l, 80);
    const target = text(event.h, 120);
    const isClick = event.t === "click" || event.t === "rage";
    await db.prepare(`INSERT INTO web_events (id, sessionId, visitorId, pageviewId, at, day, type, path, label, target, x, y,
      pageHeight, viewport, value, device) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(randomUUID(), sessionId, visitorId, pageviewId, at, parts.day, event.t, path, label, target,
        isClick ? int(event.x, 0, 1000) : 0, isClick ? int(event.y, 0, 100000) : 0, isClick ? int(event.ph, 0, 100000) : 0,
        int(event.w, 0, 10000), event.t === "vital" ? int(event.v, 0, 600000) : 0, device);
    if (event.t === "lead") counters.leads++;
    if (event.t === "contact") counters.contacts++;
    if (event.t === "form_start") counters.formStarts++;
    if (isClick) counters.clicks++;
  }

  await db.prepare(`UPDATE web_sessions SET lastAt = ?, pageviews = pageviews + ?, leads = leads + ?, contacts = contacts + ?,
    formStarts = formStarts + ?, clicks = clicks + ?, engagedMs = engagedMs + ?,
    maxScroll = CASE WHEN maxScroll < ? THEN ? ELSE maxScroll END,
    landing = CASE WHEN landing = '' THEN ? ELSE landing END,
    exitPage = CASE WHEN ? = '' THEN exitPage ELSE ? END WHERE id = ?`)
    .run(iso, counters.pageviews, counters.leads, counters.contacts, counters.formStarts, counters.clicks, engagedDelta,
      maxScroll, maxScroll, firstPage, exitPage, exitPage, sessionId);
  if (visitorId && (counters.pageviews || counters.leads || counters.contacts)) {
    await db.prepare("UPDATE web_visitors SET lastSeen = ?, pageviews = pageviews + ?, leads = leads + ?, contacts = contacts + ? WHERE id = ?")
      .run(iso, counters.pageviews, counters.leads, counters.contacts, visitorId);
  }
  if (Math.random() < 0.01) await pruneOld().catch(() => {});
}

export function newVisitorId() {
  return randomBytes(18).toString("base64url");
}

// Deletes everything stored about one visitor (opt-out, or the owner acting on a request).
export async function forgetVisitor(visitorId) {
  if (!validId(visitorId)) return 0;
  const db = database();
  const sessions = await db.prepare("SELECT id FROM web_sessions WHERE visitorId = ?").all(visitorId);
  await db.transaction([
    { sql: "DELETE FROM web_events WHERE visitorId = ?", params: [visitorId] },
    { sql: "DELETE FROM web_pageviews WHERE visitorId = ?", params: [visitorId] },
    { sql: "DELETE FROM web_sessions WHERE visitorId = ?", params: [visitorId] },
    { sql: "DELETE FROM web_visitors WHERE id = ?", params: [visitorId] },
  ]);
  return sessions.length;
}

export async function pruneOld(days = retentionDays) {
  const cutoff = istDay(Date.now() - days * 86400000);
  const db = database();
  await db.prepare("DELETE FROM web_events WHERE day < ?").run(cutoff);
  await db.prepare("DELETE FROM web_pageviews WHERE day < ?").run(cutoff);
  await db.prepare("DELETE FROM web_sessions WHERE day < ?").run(cutoff);
  await db.prepare("DELETE FROM web_visitors WHERE lastSeen < ?").run(new Date(Date.now() - days * 86400000).toISOString());
}

// ---------- Reporting ----------

const rangeDays = { today: 1, "7d": 7, "30d": 30, "90d": 90, "365d": 365 };

export function resolveRange(query = {}) {
  const today = istDay();
  const validDay = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));
  let from;
  let to = today;
  if (validDay(query.from) && validDay(query.to) && query.from <= query.to) {
    from = query.from;
    to = query.to;
  } else {
    const days = rangeDays[query.range] || 30;
    from = istDay(Date.now() - (days - 1) * 86400000);
  }
  const span = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
  if (span > 800) throw new InputError("Choose a range of at most two years.");
  const previousTo = new Date(Date.parse(from) - 86400000).toISOString().slice(0, 10);
  const previousFrom = new Date(Date.parse(from) - span * 86400000).toISOString().slice(0, 10);
  const days = [];
  for (let index = 0; index < span; index++) days.push(new Date(Date.parse(from) + index * 86400000).toISOString().slice(0, 10));
  return { from, to, span, previousFrom, previousTo, days };
}

const filterColumns = { channel: "channel", device: "device", country: "country", source: "source", campaign: "utmCampaign", landing: "landing" };

// Optional filters (channel, device...) applied to the sessions table as `s`.
function sessionFilter(query) {
  const where = [];
  const params = [];
  for (const [key, column] of Object.entries(filterColumns)) {
    const value = text(query[key], 200);
    if (value) { where.push("s." + column + " = ?"); params.push(value); }
  }
  if (query.converted === "1") where.push("s.leads > 0");
  return { sql: where.length ? " AND " + where.join(" AND ") : "", params };
}

async function kpis(from, to, filter) {
  const row = await database().prepare(`SELECT COUNT(*) AS sessions,
    COUNT(DISTINCT CASE WHEN s.visitorId <> '' THEN s.visitorId ELSE s.id END) AS visitors,
    SUM(s.pageviews) AS pageviews, SUM(s.engagedMs) AS engaged,
    SUM(CASE WHEN s.pageviews <= 1 AND s.engagedMs < 10000 THEN 1 ELSE 0 END) AS bounces,
    SUM(s.leads) AS leads, SUM(CASE WHEN s.leads > 0 THEN 1 ELSE 0 END) AS converted,
    SUM(s.contacts) AS contacts, SUM(CASE WHEN s.contacts > 0 OR s.leads > 0 THEN 1 ELSE 0 END) AS engagedLeads,
    SUM(s.formStarts) AS formStarts, SUM(s.isNew) AS newVisitors, SUM(s.consent) AS consented,
    COUNT(DISTINCT CASE WHEN s.visitorId <> '' AND s.isNew = 0 THEN s.visitorId END) AS returners
    FROM web_sessions s WHERE s.day >= ? AND s.day <= ?` + filter.sql).get(from, to, ...filter.params);
  const sessions = num(row?.sessions);
  return {
    sessions, visitors: num(row?.visitors), pageviews: num(row?.pageviews),
    avgEngagedMs: sessions ? Math.round(num(row?.engaged) / sessions) : 0,
    bounceRate: sessions ? num(row?.bounces) / sessions : 0,
    pagesPerSession: sessions ? num(row?.pageviews) / sessions : 0,
    leads: num(row?.leads), converted: num(row?.converted), conversionRate: sessions ? num(row?.converted) / sessions : 0,
    contacts: num(row?.contacts), actionRate: sessions ? num(row?.engagedLeads) / sessions : 0,
    formStarts: num(row?.formStarts), newVisitors: num(row?.newVisitors), returning: num(row?.returners),
    consentRate: sessions ? num(row?.consented) / sessions : 0,
  };
}

async function grouped(column, from, to, filter, limit = 12) {
  const rows = await database().prepare(`SELECT s.${column} AS name, COUNT(*) AS sessions,
    COUNT(DISTINCT CASE WHEN s.visitorId <> '' THEN s.visitorId ELSE s.id END) AS visitors,
    SUM(s.leads) AS leads, SUM(s.contacts) AS contacts, SUM(s.engagedMs) AS engaged, SUM(s.pageviews) AS pageviews,
    SUM(CASE WHEN s.pageviews <= 1 AND s.engagedMs < 10000 THEN 1 ELSE 0 END) AS bounces
    FROM web_sessions s WHERE s.day >= ? AND s.day <= ?${filter.sql}
    GROUP BY s.${column} ORDER BY COUNT(*) DESC LIMIT ?`).all(from, to, ...filter.params, limit);
  return rows.map(row => {
    const sessions = num(row.sessions);
    return {
      name: row.name || "(unknown)", sessions, visitors: num(row.visitors), leads: num(row.leads), contacts: num(row.contacts),
      avgEngagedMs: sessions ? Math.round(num(row.engaged) / sessions) : 0, pagesPerSession: sessions ? num(row.pageviews) / sessions : 0,
      bounceRate: sessions ? num(row.bounces) / sessions : 0, conversionRate: sessions ? num(row.leads) / sessions : 0,
    };
  });
}

function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}

export async function overview(query = {}) {
  const range = resolveRange(query);
  const { from, to } = range;
  const filter = sessionFilter(query);
  const db = database();
  const joinFilter = filter.sql ? " AND p.sessionId IN (SELECT s.id FROM web_sessions s WHERE s.day >= ? AND s.day <= ?" + filter.sql + ")" : "";
  const joinParams = filter.sql ? [from, to, ...filter.params] : [];
  const eventFilter = filter.sql ? " AND e.sessionId IN (SELECT s.id FROM web_sessions s WHERE s.day >= ? AND s.day <= ?" + filter.sql + ")" : "";

  const [current, previous, dailyRows, channels, sources, campaigns, landings, exits, devices, oses, browsers, countries, regions, cities,
    languages, screens, hourRows, pageRows, topicRows, topicLeadRows, scrollRows, clickRows, contactRows, rageRows, errorRows, vitalRows,
    funnelContact, funnelSecond, liveRows, newReturning] = await Promise.all([
    kpis(from, to, filter),
    kpis(range.previousFrom, range.previousTo, filter),
    db.prepare(`SELECT s.day AS day, COUNT(*) AS sessions, COUNT(DISTINCT CASE WHEN s.visitorId <> '' THEN s.visitorId ELSE s.id END) AS visitors,
      SUM(s.pageviews) AS pageviews, SUM(s.leads) AS leads, SUM(s.contacts) AS contacts
      FROM web_sessions s WHERE s.day >= ? AND s.day <= ?${filter.sql} GROUP BY s.day`).all(from, to, ...filter.params),
    grouped("channel", from, to, filter, 12),
    grouped("source", from, to, filter, 20),
    db.prepare(`SELECT s.utmCampaign AS name, s.utmSource AS source, s.utmMedium AS medium, COUNT(*) AS sessions, SUM(s.leads) AS leads,
      SUM(s.contacts) AS contacts, SUM(s.engagedMs) AS engaged FROM web_sessions s
      WHERE s.day >= ? AND s.day <= ? AND s.utmCampaign <> ''${filter.sql}
      GROUP BY s.utmCampaign, s.utmSource, s.utmMedium ORDER BY COUNT(*) DESC LIMIT 25`).all(from, to, ...filter.params),
    grouped("landing", from, to, filter, 15),
    grouped("exitPage", from, to, filter, 15),
    grouped("device", from, to, filter, 5),
    grouped("os", from, to, filter, 8),
    grouped("browser", from, to, filter, 8),
    grouped("country", from, to, filter, 10),
    grouped("region", from, to, filter, 12),
    grouped("city", from, to, filter, 15),
    grouped("language", from, to, filter, 8),
    grouped("screen", from, to, filter, 10),
    db.prepare(`SELECT s.weekday AS weekday, s.hour AS hour, COUNT(*) AS sessions, SUM(s.leads) AS leads FROM web_sessions s
      WHERE s.day >= ? AND s.day <= ?${filter.sql} GROUP BY s.weekday, s.hour`).all(from, to, ...filter.params),
    db.prepare(`SELECT p.path AS path, MAX(p.title) AS title, COUNT(*) AS views, COUNT(DISTINCT p.sessionId) AS sessions,
      SUM(p.engagedMs) AS engaged, SUM(p.scroll) AS scroll, SUM(p.isExit) AS exits, SUM(p.isEntry) AS entries,
      SUM(CASE WHEN p.scroll >= 90 THEN 1 ELSE 0 END) AS finished
      FROM web_pageviews p WHERE p.day >= ? AND p.day <= ?${joinFilter} GROUP BY p.path ORDER BY COUNT(*) DESC LIMIT 40`).all(from, to, ...joinParams),
    db.prepare(`SELECT p.topic AS topic, COUNT(*) AS views, COUNT(DISTINCT p.sessionId) AS sessions, SUM(p.engagedMs) AS engaged
      FROM web_pageviews p WHERE p.day >= ? AND p.day <= ?${joinFilter} GROUP BY p.topic ORDER BY COUNT(DISTINCT p.sessionId) DESC`).all(from, to, ...joinParams),
    db.prepare(`SELECT p.topic AS topic, COUNT(DISTINCT p.sessionId) AS sessions FROM web_pageviews p
      JOIN web_sessions s ON s.id = p.sessionId WHERE p.day >= ? AND p.day <= ? AND (s.leads > 0 OR s.contacts > 0)${filter.sql}
      GROUP BY p.topic`).all(from, to, ...filter.params),
    db.prepare(`SELECT SUM(CASE WHEN p.scroll >= 25 THEN 1 ELSE 0 END) AS s25, SUM(CASE WHEN p.scroll >= 50 THEN 1 ELSE 0 END) AS s50,
      SUM(CASE WHEN p.scroll >= 75 THEN 1 ELSE 0 END) AS s75, SUM(CASE WHEN p.scroll >= 90 THEN 1 ELSE 0 END) AS s90, COUNT(*) AS total
      FROM web_pageviews p WHERE p.day >= ? AND p.day <= ?${joinFilter}`).get(from, to, ...joinParams),
    db.prepare(`SELECT e.path AS path, e.label AS label, e.target AS target, COUNT(*) AS clicks, COUNT(DISTINCT e.sessionId) AS sessions
      FROM web_events e WHERE e.day >= ? AND e.day <= ? AND e.type = 'click'${eventFilter}
      GROUP BY e.path, e.label, e.target ORDER BY COUNT(*) DESC LIMIT 40`).all(from, to, ...joinParams),
    db.prepare(`SELECT e.label AS label, e.path AS path, COUNT(*) AS clicks, COUNT(DISTINCT e.sessionId) AS sessions FROM web_events e
      WHERE e.day >= ? AND e.day <= ? AND e.type = 'contact'${eventFilter} GROUP BY e.label, e.path ORDER BY COUNT(*) DESC LIMIT 30`).all(from, to, ...joinParams),
    db.prepare(`SELECT e.path AS path, e.label AS label, COUNT(*) AS clicks, COUNT(DISTINCT e.sessionId) AS sessions FROM web_events e
      WHERE e.day >= ? AND e.day <= ? AND e.type = 'rage'${eventFilter} GROUP BY e.path, e.label ORDER BY COUNT(*) DESC LIMIT 20`).all(from, to, ...joinParams),
    db.prepare(`SELECT e.label AS label, e.path AS path, COUNT(*) AS count FROM web_events e
      WHERE e.day >= ? AND e.day <= ? AND e.type = 'error'${eventFilter} GROUP BY e.label, e.path ORDER BY COUNT(*) DESC LIMIT 20`).all(from, to, ...joinParams),
    db.prepare(`SELECT e.path AS path, e.label AS label, e.value AS value, e.device AS device FROM web_events e
      WHERE e.day >= ? AND e.day <= ? AND e.type = 'vital'${eventFilter} ORDER BY e.at DESC LIMIT 6000`).all(from, to, ...joinParams),
    db.prepare(`SELECT COUNT(DISTINCT p.sessionId) AS count FROM web_pageviews p
      WHERE p.day >= ? AND p.day <= ? AND p.path = '/contact'${joinFilter}`).get(from, to, ...joinParams),
    db.prepare(`SELECT SUM(CASE WHEN s.pageviews > 1 OR s.engagedMs >= 10000 THEN 1 ELSE 0 END) AS count FROM web_sessions s
      WHERE s.day >= ? AND s.day <= ?${filter.sql}`).get(from, to, ...filter.params),
    db.prepare(`SELECT s.id AS id, s.visitorId AS visitorId, s.exitPage AS page, s.device AS device, s.city AS city, s.country AS country,
      s.channel AS channel, s.source AS source, s.pageviews AS pageviews, s.startedAt AS startedAt, s.lastAt AS lastAt
      FROM web_sessions s WHERE s.lastAt >= ? ORDER BY s.lastAt DESC LIMIT 50`).all(new Date(Date.now() - 5 * 60000).toISOString()),
    db.prepare(`SELECT SUM(CASE WHEN s.isNew = 1 THEN 1 ELSE 0 END) AS fresh,
      SUM(CASE WHEN s.visitorId <> '' AND s.isNew = 0 THEN 1 ELSE 0 END) AS back,
      SUM(CASE WHEN s.visitorId = '' THEN 1 ELSE 0 END) AS anonymous,
      SUM(CASE WHEN s.isNew = 1 THEN s.leads ELSE 0 END) AS freshLeads,
      SUM(CASE WHEN s.visitorId <> '' AND s.isNew = 0 THEN s.leads ELSE 0 END) AS backLeads
      FROM web_sessions s WHERE s.day >= ? AND s.day <= ?${filter.sql}`).get(from, to, ...filter.params),
  ]);

  const byDay = new Map(dailyRows.map(row => [row.day, row]));
  const daily = range.days.map(day => {
    const row = byDay.get(day) || {};
    return { day, visitors: num(row.visitors), sessions: num(row.sessions), pageviews: num(row.pageviews), leads: num(row.leads), contacts: num(row.contacts) };
  });

  const pages = pageRows.map(row => {
    const views = num(row.views);
    return {
      path: row.path, title: row.title || "", views, sessions: num(row.sessions),
      avgEngagedMs: views ? Math.round(num(row.engaged) / views) : 0, avgScroll: views ? Math.round(num(row.scroll) / views) : 0,
      exits: num(row.exits), exitRate: views ? num(row.exits) / views : 0, entries: num(row.entries),
      finishRate: views ? num(row.finished) / views : 0,
    };
  });
  const topicLeads = new Map(topicLeadRows.map(row => [row.topic, num(row.sessions)]));
  const topics = topicRows.map(row => ({
    topic: row.topic, views: num(row.views), sessions: num(row.sessions),
    avgEngagedMs: num(row.views) ? Math.round(num(row.engaged) / num(row.views)) : 0,
    actionSessions: topicLeads.get(row.topic) || 0,
  }));

  const vitalsByPage = new Map();
  for (const row of vitalRows) {
    const key = row.label + "|" + row.path;
    if (!vitalsByPage.has(key)) vitalsByPage.set(key, { metric: row.label, path: row.path, values: [] });
    vitalsByPage.get(key).values.push(num(row.value));
  }
  const vitals = { overall: {}, pages: [] };
  for (const metric of ["LCP", "CLS", "INP"]) {
    const values = vitalRows.filter(row => row.label === metric).map(row => num(row.value));
    vitals.overall[metric] = { p75: percentile(values, 0.75), samples: values.length };
  }
  vitals.pages = [...vitalsByPage.values()].filter(item => item.metric === "LCP" && item.values.length >= 3)
    .map(item => ({ path: item.path, p75: percentile(item.values, 0.75), samples: item.values.length }))
    .sort((a, b) => b.p75 - a.p75).slice(0, 12);

  const heat = Array.from({ length: 7 }, () => Array(24).fill(0));
  const heatLeads = Array.from({ length: 7 }, () => Array(24).fill(0));
  for (const row of hourRows) {
    heat[int(row.weekday, 0, 6)][int(row.hour, 0, 23)] = num(row.sessions);
    heatLeads[int(row.weekday, 0, 6)][int(row.hour, 0, 23)] = num(row.leads);
  }

  const scrollTotal = num(scrollRows?.total);
  const scroll = { total: scrollTotal, s25: num(scrollRows?.s25), s50: num(scrollRows?.s50), s75: num(scrollRows?.s75), s90: num(scrollRows?.s90) };
  const funnel = [
    { step: "Visited the site", count: current.sessions },
    { step: "Looked around (2+ pages or 10s+)", count: num(funnelSecond?.count) },
    { step: "Opened the contact page", count: num(funnelContact?.count) },
    { step: "Started a form", count: await countSessions("s.formStarts > 0", from, to, filter) },
    { step: "Sent an enquiry", count: current.converted },
  ];

  const result = {
    range, current, previous, daily, channels, sources,
    campaigns: campaigns.map(row => ({ name: row.name, source: row.source, medium: row.medium, sessions: num(row.sessions), leads: num(row.leads), contacts: num(row.contacts), avgEngagedMs: num(row.sessions) ? Math.round(num(row.engaged) / num(row.sessions)) : 0 })),
    landings, exits, devices, oses, browsers, countries, regions, cities, languages, screens, heat, heatLeads, pages, topics, scroll, funnel,
    clicks: clickRows.map(row => ({ path: row.path, label: row.label, target: row.target, clicks: num(row.clicks), sessions: num(row.sessions) })),
    contactActions: contactRows.map(row => ({ label: row.label, path: row.path, clicks: num(row.clicks), sessions: num(row.sessions) })),
    rage: rageRows.map(row => ({ path: row.path, label: row.label, clicks: num(row.clicks), sessions: num(row.sessions) })),
    errors: errorRows.map(row => ({ label: row.label, path: row.path, count: num(row.count) })),
    vitals,
    live: liveRows.map(row => ({ ...row, pageviews: num(row.pageviews) })),
    newReturning: {
      fresh: num(newReturning?.fresh), back: num(newReturning?.back), anonymous: num(newReturning?.anonymous),
      freshLeads: num(newReturning?.freshLeads), backLeads: num(newReturning?.backLeads),
    },
  };
  result.insights = insights(result);
  return result;
}

async function countSessions(condition, from, to, filter) {
  const row = await database().prepare(`SELECT COUNT(*) AS count FROM web_sessions s WHERE s.day >= ? AND s.day <= ? AND ${condition}${filter.sql}`)
    .get(from, to, ...filter.params);
  return num(row?.count);
}

const pct = value => Math.round(value * 100) + "%";
const seconds = ms => Math.round(ms / 1000) + "s";
const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

// Plain-language findings, most important first. Each says what was seen and what to try.
export function insights(data) {
  const items = [];
  const add = (level, title, detail) => items.push({ level, title, detail });
  const { current, previous } = data;
  if (current.sessions < 20) {
    add("info", "Still collecting data", "Insights get reliable after a few hundred visits. Check back in a few days.");
  }
  if (previous.sessions >= 20) {
    const change = (current.sessions - previous.sessions) / previous.sessions;
    if (Math.abs(change) >= 0.2) add(change > 0 ? "good" : "warning", "Traffic " + (change > 0 ? "up " : "down ") + pct(Math.abs(change)) + " on the previous period",
      change > 0 ? "Look at Sources to see which channel is growing and put more behind it." : "Check Sources for the channel that fell. A paused ad campaign or a lost search ranking are the usual causes.");
    if (previous.conversionRate > 0 && current.sessions >= 50) {
      const conversionChange = (current.conversionRate - previous.conversionRate) / previous.conversionRate;
      if (conversionChange <= -0.25) add("warning", "Fewer visitors are sending enquiries", "Enquiry rate fell from " + pct(previous.conversionRate) + " to " + pct(current.conversionRate) + ". Check the contact form and the pages people land on.");
    }
  }
  const worstExit = data.pages.filter(page => page.views >= 30 && page.path !== "/contact").sort((a, b) => b.exitRate - a.exitRate)[0];
  if (worstExit && worstExit.exitRate >= 0.6) {
    add("warning", "Most people leave on " + worstExit.path, pct(worstExit.exitRate) + " of views end the visit here, and people scroll " + worstExit.avgScroll + "% of the page on average. Add a clear next step (call, WhatsApp, related article) higher up the page.");
  }
  const shallow = data.pages.filter(page => page.views >= 30 && page.path.startsWith("/article")).sort((a, b) => a.avgScroll - b.avgScroll)[0];
  if (shallow && shallow.avgScroll < 40) {
    add("warning", "Readers stop early on " + shallow.path, "Average scroll is only " + shallow.avgScroll + "%. Put the answer people searched for in the first screen and the contact button just below it.");
  }
  const mobile = data.devices.find(row => row.name === "Mobile");
  const desktop = data.devices.find(row => row.name === "Desktop");
  if (mobile && desktop && mobile.sessions >= 30 && desktop.sessions >= 30) {
    if (mobile.conversionRate < desktop.conversionRate * 0.6) add("warning", "Mobile visitors enquire less than desktop", "Mobile " + pct(mobile.conversionRate) + " vs desktop " + pct(desktop.conversionRate) + ". Test the form and the call/WhatsApp buttons on a phone.");
  }
  if (mobile && current.sessions >= 30 && mobile.sessions / current.sessions >= 0.6) {
    add("info", pct(mobile.sessions / current.sessions) + " of visits are on phones", "Design and test every change on a phone first. Keep the WhatsApp and call buttons within thumb reach.");
  }
  const bestChannel = data.channels.filter(row => row.sessions >= 20).sort((a, b) => b.conversionRate - a.conversionRate)[0];
  if (bestChannel && bestChannel.leads > 0) add("good", bestChannel.name + " brings the best enquiries", pct(bestChannel.conversionRate) + " of these visits send an enquiry. Spend more time and budget here.");
  for (const campaign of data.campaigns.filter(row => row.sessions >= 40 && row.leads === 0 && row.contacts === 0).slice(0, 2)) {
    add("serious", "Campaign \"" + campaign.name + "\" brings visits but no enquiries", campaign.sessions + " visits, no enquiries or contact clicks. Check the ad's landing page, keywords and audience before spending more.");
  }
  const paid = data.channels.find(row => row.name === "Paid search");
  if (paid && paid.sessions >= 30 && paid.bounceRate >= 0.7) {
    add("serious", "Most Google Ads visitors leave straight away", pct(paid.bounceRate) + " leave without doing anything. Make the landing page match the ad's promise and show the phone number above the fold.");
  }
  let bestSlot = null;
  data.heat.forEach((row, day) => row.forEach((value, hour) => { if (!bestSlot || value > bestSlot.value) bestSlot = { day, hour, value }; }));
  if (bestSlot && bestSlot.value >= 5) {
    add("info", "Busiest time: " + weekdays[bestSlot.day] + " around " + String(bestSlot.hour).padStart(2, "0") + ":00", "Schedule ads and keep the phone and WhatsApp staffed at the busiest hours.");
  }
  const topTopic = data.topics.filter(row => !["Home page", "Contact / appointment", "Legal pages", "Blog list", "Other pages", "About OVIRA"].includes(row.topic))[0];
  if (topTopic && topTopic.sessions >= 10) add("good", "Most popular interest: " + topTopic.topic, topTopic.sessions + " visits read about this. Write more on it, and mention it in ads and on the home page.");
  if (data.rage.length && data.rage[0].clicks >= 3) add("serious", "Frustrated clicking on " + data.rage[0].path, "People clicked \"" + (data.rage[0].label || "an element") + "\" repeatedly, which usually means it looks clickable but does nothing, or is slow.");
  if (data.errors.length && data.errors[0].count >= 3) add("serious", "Page errors on " + data.errors[0].path, "\"" + data.errors[0].label + "\" happened " + data.errors[0].count + " times. Something may be broken for some visitors.");
  if (data.vitals.overall.LCP.samples >= 20 && data.vitals.overall.LCP.p75 > 2500) {
    add("warning", "Pages load slowly for many visitors", "Main content appears after " + seconds(data.vitals.overall.LCP.p75) + " for 1 in 4 visitors (good is under 2.5s). Slow pages lose visitors and Google rankings.");
  }
  if (current.formStarts >= 10 && current.converted / current.formStarts < 0.4) {
    add("warning", "People start the form but don't send it", "Only " + pct(current.converted / current.formStarts) + " of started forms are sent. Fewer fields and a clear error message usually help.");
  }
  if (current.sessions >= 30 && current.consentRate < 0.3) {
    add("info", "Most visitors decline cookies", "Only " + pct(current.consentRate) + " accept, so returning-visitor and location numbers cover a smaller group. Totals still count everyone.");
  }
  const order = { serious: 0, warning: 1, good: 2, info: 3 };
  return items.sort((a, b) => order[a.level] - order[b.level]);
}

// Recent visits with their main facts, newest first.
export async function visitList(query = {}) {
  const range = resolveRange(query);
  const filter = sessionFilter(query);
  const page = int(query.page, 0, 10000);
  const pageSize = 50;
  const db = database();
  const search = text(query.q, 60);
  const searchSql = search ? " AND (s.city LIKE ? OR s.region LIKE ? OR s.source LIKE ? OR s.landing LIKE ? OR s.ipMasked LIKE ? OR s.utmCampaign LIKE ?)" : "";
  const searchParams = search ? Array(6).fill("%" + search + "%") : [];
  const [total, items] = await Promise.all([
    db.prepare(`SELECT COUNT(*) AS count FROM web_sessions s WHERE s.day >= ? AND s.day <= ?${filter.sql}${searchSql}`)
      .get(range.from, range.to, ...filter.params, ...searchParams),
    db.prepare(`SELECT s.* FROM web_sessions s WHERE s.day >= ? AND s.day <= ?${filter.sql}${searchSql}
      ORDER BY s.startedAt DESC LIMIT ? OFFSET ?`).all(range.from, range.to, ...filter.params, ...searchParams, pageSize, page * pageSize),
  ]);
  return { total: num(total?.count), page, pageSize, items: items.map(sessionRow) };
}

const sessionRow = row => ({
  id: row.id, visitorId: row.visitorId, consent: Boolean(num(row.consent)), startedAt: row.startedAt, lastAt: row.lastAt,
  landing: row.landing, exitPage: row.exitPage, pageviews: num(row.pageviews), engagedMs: num(row.engagedMs), maxScroll: num(row.maxScroll),
  channel: row.channel, source: row.source, referrer: row.referrer, utmSource: row.utmSource, utmMedium: row.utmMedium,
  utmCampaign: row.utmCampaign, utmTerm: row.utmTerm, utmContent: row.utmContent, adClick: row.adClick, device: row.device, os: row.os,
  browser: row.browser, screen: row.screen, language: row.language, timezone: row.timezone, country: row.country, region: row.region,
  city: row.city, ipMasked: row.ipMasked, isNew: Boolean(num(row.isNew)), leads: num(row.leads), contacts: num(row.contacts),
  formStarts: num(row.formStarts), clicks: num(row.clicks),
});

// Everything about one visitor (or one anonymous visit): profile, visits and a step-by-step journey.
export async function journey(query = {}) {
  const db = database();
  let visitorId = validId(query.visitor) ? query.visitor : "";
  const sessionId = validId(query.session) ? query.session : "";
  if (!visitorId && !sessionId) throw new InputError("Choose a visitor.");
  if (!visitorId && sessionId) visitorId = (await db.prepare("SELECT visitorId FROM web_sessions WHERE id = ?").get(sessionId))?.visitorId || "";
  const profile = visitorId ? await db.prepare("SELECT * FROM web_visitors WHERE id = ?").get(visitorId) : null;
  const sessions = (visitorId
    ? await db.prepare("SELECT * FROM web_sessions WHERE visitorId = ? ORDER BY startedAt DESC LIMIT 30").all(visitorId)
    : await db.prepare("SELECT * FROM web_sessions WHERE id = ?").all(sessionId)).map(sessionRow);
  const ids = sessions.map(session => session.id);
  if (!ids.length) throw new InputError("That visitor was not found. Their data may have been deleted.");
  const marks = ids.map(() => "?").join(",");
  const [pageviews, events, topics] = await Promise.all([
    db.prepare(`SELECT id, sessionId, at, path, title, topic, engagedMs, scroll, isExit FROM web_pageviews WHERE sessionId IN (${marks}) ORDER BY at`).all(...ids),
    db.prepare(`SELECT sessionId, at, type, path, label, target, value FROM web_events WHERE sessionId IN (${marks}) AND type <> 'vital' ORDER BY at LIMIT 2000`).all(...ids),
    db.prepare(`SELECT topic, COUNT(*) AS views, SUM(engagedMs) AS engaged FROM web_pageviews WHERE sessionId IN (${marks}) GROUP BY topic ORDER BY SUM(engagedMs) DESC`).all(...ids),
  ]);
  const timeline = new Map(ids.map(id => [id, []]));
  for (const view of pageviews) timeline.get(view.sessionId)?.push({ kind: "pageview", at: view.at, path: view.path, title: view.title, topic: view.topic, engagedMs: num(view.engagedMs), scroll: num(view.scroll), exit: Boolean(num(view.isExit)) });
  for (const event of events) timeline.get(event.sessionId)?.push({ kind: event.type, at: event.at, path: event.path, label: event.label, target: event.target });
  for (const list of timeline.values()) list.sort((a, b) => a.at.localeCompare(b.at));
  return {
    visitorId,
    profile: profile ? {
      firstSeen: profile.firstSeen, lastSeen: profile.lastSeen, sessions: num(profile.sessions), pageviews: num(profile.pageviews),
      device: profile.device, os: profile.os, browser: profile.browser, country: profile.country, region: profile.region, city: profile.city,
      ipMasked: profile.ipMasked, firstSource: profile.firstSource, firstChannel: profile.firstChannel, firstCampaign: profile.firstCampaign,
      firstLanding: profile.firstLanding, leads: num(profile.leads), contacts: num(profile.contacts),
    } : null,
    interests: topics.map(row => ({ topic: row.topic, views: num(row.views), engagedMs: num(row.engaged) })),
    sessions: sessions.map(session => ({ ...session, timeline: timeline.get(session.id) || [] })),
  };
}

// Click positions for a heatmap of one page.
export async function heatmap(query = {}) {
  const range = resolveRange(query);
  const path = cleanPath(query.path || "/");
  const mobile = query.device === "mobile";
  const db = database();
  const deviceSql = mobile ? " AND viewport > 0 AND viewport < 768" : " AND viewport >= 768";
  const [points, pages] = await Promise.all([
    db.prepare(`SELECT x, y, pageHeight, label, type FROM web_events WHERE day >= ? AND day <= ? AND path = ? AND type IN ('click', 'rage')${deviceSql}
      ORDER BY at DESC LIMIT 5000`).all(range.from, range.to, path),
    db.prepare(`SELECT path, COUNT(*) AS clicks FROM web_events WHERE day >= ? AND day <= ? AND type IN ('click', 'rage')
      GROUP BY path ORDER BY COUNT(*) DESC LIMIT 40`).all(range.from, range.to),
  ]);
  const heights = points.map(point => num(point.pageHeight)).filter(Boolean);
  return {
    path, device: mobile ? "mobile" : "desktop",
    pageHeight: percentile(heights, 0.5),
    points: points.map(point => ({ x: num(point.x), y: num(point.y), rage: point.type === "rage" })),
    pages: pages.map(row => ({ path: row.path, clicks: num(row.clicks) })),
  };
}

const csvCell = value => {
  const textValue = String(value ?? "");
  const safe = /^[=+\-@\t\r]/.test(textValue) ? "'" + textValue : textValue;
  return /[",\n]/.test(safe) ? '"' + safe.replace(/"/g, '""') + '"' : safe;
};

export async function exportSessions(query = {}) {
  const range = resolveRange(query);
  const filter = sessionFilter(query);
  const rows = await database().prepare(`SELECT s.* FROM web_sessions s WHERE s.day >= ? AND s.day <= ?${filter.sql} ORDER BY s.startedAt DESC LIMIT 50000`)
    .all(range.from, range.to, ...filter.params);
  const columns = ["startedAt", "visitorId", "channel", "source", "utmSource", "utmMedium", "utmCampaign", "utmTerm", "landing", "exitPage",
    "pageviews", "engagedMs", "maxScroll", "device", "os", "browser", "screen", "language", "country", "region", "city", "ipMasked",
    "isNew", "contacts", "formStarts", "leads"];
  return [columns.join(","), ...rows.map(row => columns.map(column => csvCell(row[column])).join(","))].join("\n");
}

export async function storageSummary() {
  const db = database();
  const [visitors, sessions, pageviews, events, oldest] = await Promise.all([
    db.prepare("SELECT COUNT(*) AS count FROM web_visitors").get(),
    db.prepare("SELECT COUNT(*) AS count FROM web_sessions").get(),
    db.prepare("SELECT COUNT(*) AS count FROM web_pageviews").get(),
    db.prepare("SELECT COUNT(*) AS count FROM web_events").get(),
    db.prepare("SELECT MIN(day) AS day FROM web_sessions").get(),
  ]);
  return { visitors: num(visitors?.count), sessions: num(sessions?.count), pageviews: num(pageviews?.count), events: num(events?.count), oldest: oldest?.day || "", retentionDays };
}
