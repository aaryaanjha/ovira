// Tests for first-party website analytics: collecting, privacy rules, reports and owner-only access.
import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const folder = mkdtempSync(path.join(tmpdir(), "ovira-analytics-test-"));
process.env.OVIRA_DB_PATH = path.join(folder, "test.sqlite");
process.env.ADMIN_SESSION_SECRET = randomBytes(32).toString("hex");
delete process.env.DATABASE_URL;
delete process.env.POSTGRES_URL;

const analytics = await import("../lib/analytics.mjs");
const { can } = await import("../lib/roles.mjs");
const { handlers } = await import("../lib/admin-api.mjs");
const { toPostgres } = await import("../lib/database.mjs");

after(() => { try { rmSync(folder, { recursive: true, force: true }); } catch {} });

const id = () => randomBytes(18).toString("base64url");
const chromeAndroid = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";
const desktopSafari = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";

describe("analytics helpers", () => {
  test("masks and hashes IP addresses instead of storing them", () => {
    assert.equal(analytics.maskIp("49.36.120.17"), "49.36.120.0");
    assert.equal(analytics.maskIp("2401:4900:1c3a:abcd::1"), "2401:4900:1c3a::");
    assert.equal(analytics.hashIp("49.36.120.17"), analytics.hashIp("49.36.120.17"));
    assert.notEqual(analytics.hashIp("49.36.120.17"), analytics.hashIp("49.36.120.18"));
    // The hash is random-looking hex, so it may contain "49" by chance: check it is not the address itself.
    assert.match(analytics.hashIp("49.36.120.17"), /^[0-9a-f]{16}$/);
    assert.ok(!analytics.hashIp("49.36.120.17").includes("49.36"));
  });

  test("classifies channels and devices", () => {
    assert.equal(analytics.classifyChannel({ adClick: "google" }), "Paid search");
    assert.equal(analytics.classifyChannel({ referrerHost: "google.com" }), "Organic search");
    assert.equal(analytics.classifyChannel({ referrerHost: "l.instagram.com" }), "Organic social");
    assert.equal(analytics.classifyChannel({ utmSource: "newsletter", utmMedium: "email" }), "Email");
    assert.equal(analytics.classifyChannel({}), "Direct");
    assert.deepEqual(analytics.parseUserAgent(chromeAndroid), { device: "Mobile", os: "Android", browser: "Chrome" });
    assert.equal(analytics.parseUserAgent(desktopSafari).browser, "Safari");
    assert.equal(analytics.isBot("Mozilla/5.0 (compatible; Googlebot/2.1)"), true);
    assert.equal(analytics.isBot(chromeAndroid), false);
  });

  test("drops query strings from paths and maps topics", () => {
    assert.equal(analytics.cleanPath("/contact?phone=9999999999"), "/contact");
    assert.equal(analytics.cleanPath("/article/ivf-cost-in-india/"), "/article/ivf-cost-in-india");
    assert.equal(analytics.pageTopic("/article/pcos-and-fertility"), "PCOS / PCOD");
    assert.equal(analytics.pageTopic("/article/ivf-cost-in-india"), "Cost of treatment");
  });

  test("analytics SQL works on Postgres naming", () => {
    assert.match(toPostgres("SELECT s.visitorId FROM web_sessions s WHERE s.day >= ?"), /s\."visitorId".*\$1/);
  });
});

describe("collecting and reporting", () => {
  const visitorId = id();
  const sessionId = id();
  const anonymousSession = id();
  const pv1 = id();
  const pv2 = id();

  test("stores a consented visit with masked IP and city", async () => {
    await analytics.ingest({
      sid: sessionId, c: 1, now: Date.now(),
      m: { ref: "https://www.google.com/", us: "google", um: "cpc", uc: "ivf-noida", ad: "google", sc: "412x915", lang: "en-IN", tz: "Asia/Kolkata" },
      e: [
        { t: "pageview", pv: pv1, p: "/article/pcos-and-fertility?x=1", title: "PCOS" },
        { t: "click", pv: pv1, p: "/article/pcos-and-fertility", l: "Book a consultation", x: 500, y: 900, w: 412, ph: 4000, h: "/contact" },
        { t: "leave", pv: pv1, p: "/article/pcos-and-fertility", ms: 42000, sc: 80 },
        { t: "pageview", pv: pv2, p: "/contact", title: "Contact" },
        { t: "form_start", pv: pv2, p: "/contact", l: "appointment" },
        { t: "contact", pv: pv2, p: "/contact", l: "WhatsApp" },
        { t: "lead", pv: pv2, p: "/contact", l: "appointment" },
        { t: "vital", pv: pv2, p: "/contact", l: "LCP", v: 1800 },
      ],
    }, { visitorId, userAgent: chromeAndroid, ip: "49.36.120.17", country: "IN", region: "UP", city: "Greater Noida", host: "www.ovirascience.com" });

    const visits = await analytics.visitList({ range: "7d" });
    const visit = visits.items.find(item => item.id === sessionId);
    assert.equal(visit.ipMasked, "49.36.120.0");
    assert.equal(visit.city, "Greater Noida");
    assert.equal(visit.channel, "Paid search");
    assert.equal(visit.landing, "/article/pcos-and-fertility");
    assert.equal(visit.exitPage, "/contact");
    assert.equal(visit.pageviews, 2);
    assert.equal(visit.leads, 1);
    assert.ok(!JSON.stringify(visits).includes("49.36.120.17"));
  });

  test("an anonymous (no consent) visit keeps no IP, city or visitor ID", async () => {
    await analytics.ingest({ sid: anonymousSession, c: 0, e: [{ t: "pageview", pv: id(), p: "/" }] },
      { visitorId: "", userAgent: desktopSafari, ip: "1.2.3.4", country: "IN", region: "DL", city: "Delhi" });
    const visit = (await analytics.visitList({ range: "7d" })).items.find(item => item.id === anonymousSession);
    assert.equal(visit.visitorId, "");
    assert.equal(visit.ipMasked, "");
    assert.equal(visit.city, "");
    assert.equal(visit.country, "IN");
  });

  test("builds the overview, journey and heatmap", async () => {
    const data = await analytics.overview({ range: "7d" });
    assert.equal(data.current.sessions, 2);
    assert.equal(data.current.leads, 1);
    assert.equal(data.funnel.at(-1).count, 1);
    assert.ok(data.pages.some(page => page.path === "/contact"));
    assert.ok(data.topics.some(topic => topic.topic === "PCOS / PCOD"));
    assert.equal(data.daily.length, 7);
    assert.ok(Array.isArray(data.insights));
    const story = await analytics.journey({ visitor: visitorId });
    assert.equal(story.sessions[0].timeline.filter(item => item.kind === "pageview").length, 2);
    const heat = await analytics.heatmap({ range: "7d", path: "/article/pcos-and-fertility", device: "mobile" });
    assert.equal(heat.points.length, 1);
    assert.match(await analytics.exportSessions({ range: "7d" }), /Paid search/);
  });

  test("forgetting a visitor deletes all their analytics data", async () => {
    await analytics.forgetVisitor(visitorId);
    const visits = await analytics.visitList({ range: "7d" });
    assert.equal(visits.items.some(item => item.visitorId === visitorId), false);
    await assert.rejects(analytics.journey({ visitor: visitorId }));
  });
});

describe("access", () => {
  test("only the owner can open website analytics", async () => {
    assert.equal(can({ role: "owner" }, "webanalytics.view"), true);
    for (const role of ["manager", "employee", "data_entry", "partner"]) {
      assert.equal(can({ role }, "webanalytics.view"), false);
      await assert.rejects(Promise.resolve().then(() => handlers["web-analytics"].GET({ role, id: "x" }, { query: {}, ip: "" })));
    }
  });
});
