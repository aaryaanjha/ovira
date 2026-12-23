// Safeguards added after the December 2026 audit: wrong rows never reach a page, test versions
// never touch live data, and the Google Ads tag stays off unless it is set up correctly.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

for (const name of ["DATABASE_URL", "POSTGRES_URL", "VERCEL", "VERCEL_ENV", "GOOGLE_ADS_ID"]) delete process.env[name];
process.env.OVIRA_DB_PATH = path.join(mkdtempSync(path.join(tmpdir(), "ovira-")), "test.sqlite");

const { checkRegion, database, hasPersistentDatabase, isRemoteDatabase } = await import("../lib/database.mjs");
const { supabaseStorageConfigured } = await import("../lib/storage.mjs");
const { alertsConfigured } = await import("../lib/notify.mjs");
const { adsConfig } = await import("../lib/ads.mjs");
const { googleTagsConfig } = await import("../lib/google-tags.mjs");
const { contactLinks, defaultContact } = await import("../lib/content.mjs");
const store = await import("../lib/store.mjs");

const withEnv = (values, run) => {
  Object.assign(process.env, values);
  try { return run(); } finally { for (const name of Object.keys(values)) delete process.env[name]; }
};

// Runs first: the next test makes a read fail, which pauses reads for a few seconds.
test("pages built together share one database read", async () => {
  const db = database(), prepare = db.prepare;
  let reads = 0;
  db.prepare = sql => { reads++; return prepare.call(db, sql); };
  try { await Promise.all(Array.from({ length: 10 }, () => store.publicContact())); } finally { db.prepare = prepare; }
  assert.equal(reads, 1);
});

test("rows from another table are refused and the last good content is shown", async () => {
  const good = await store.publicContact();
  assert.equal(good.phone, defaultContact.phone);
  const db = database(), prepare = db.prepare;
  db.prepare = () => ({ get: async () => ({ id: "myth-1", myth: "x", fact: "y" }), all: async () => [{ id: "a", platform: "x", url: "y" }] });
  try {
    assert.deepEqual(await store.publicContact(), good);
    assert.deepEqual(await store.publicTestimonials(), []);
  } finally { db.prepare = prepare; }
});

test("contact links never crash on missing details", () => {
  assert.match(contactLinks({}).phone, /^tel:\+91/);
  assert.match(contactLinks(undefined).whatsapp, /^https:\/\/wa\.me\/91\d{10}\?text=/);
});

test("preview versions ignore the live database, storage and alerts", () => {
  const live = {
    VERCEL: "1", DATABASE_URL: "postgresql://u:p@db.example.com:6543/postgres", SUPABASE_URL: "https://x.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "k", RESEND_API_KEY: "k", ALERT_EMAIL_TO: "a@example.com",
  };
  withEnv({ ...live, VERCEL_ENV: "production" }, () => {
    assert.ok(isRemoteDatabase() && supabaseStorageConfigured() && alertsConfigured());
  });
  withEnv({ ...live, VERCEL_ENV: "preview" }, () => {
    assert.equal(isRemoteDatabase(), false);
    assert.equal(hasPersistentDatabase(), false);
    assert.equal(supabaseStorageConfigured(), false);
    assert.equal(alertsConfigured(), false);
  });
  withEnv({ ...live, VERCEL_ENV: "preview", PREVIEW_DATABASE_URL: "postgresql://u:p@test.example.com:6543/postgres" }, () => {
    assert.equal(isRemoteDatabase(), true);
  });
});

test("the Google Ads tag needs a valid ID and label, and never runs on previews", () => {
  assert.equal(adsConfig(), null);
  withEnv({ GOOGLE_ADS_ID: "AW-123456789" }, () => assert.equal(adsConfig(), null));
  withEnv({ GOOGLE_ADS_ID: "AW-1');alert(1)//", GOOGLE_ADS_LEAD_LABEL: "abcDEF123" }, () => assert.equal(adsConfig(), null));
  const set = { GOOGLE_ADS_ID: "AW-123456789", GOOGLE_ADS_LEAD_LABEL: "abcDEF123" };
  withEnv(set, () => assert.equal(adsConfig().labels.lead, "abcDEF123"));
  withEnv({ ...set, VERCEL_ENV: "preview" }, () => assert.equal(adsConfig(), null));
});

test("Google Tag Manager and Analytics never run on previews", () => {
  assert.deepEqual(googleTagsConfig(), { container: "GTM-WF5SMZXR", analytics: "G-ZZKCW4NYL9" });
  withEnv({ VERCEL_ENV: "preview" }, () => assert.equal(googleTagsConfig(), null));
});

test("the setup check says when the site runs far from its database", () => {
  const DATABASE_URL = "postgresql://postgres.ref:p@aws-0-ap-south-1.pooler.supabase.com:6543/postgres";
  withEnv({ DATABASE_URL }, () => {
    assert.equal(checkRegion("bom1").ok, true);
    assert.match(checkRegion("iad1").fix, /bom1/);
    assert.equal(checkRegion(""), null);
  });
});
