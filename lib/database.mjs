import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import postgres from "postgres";
import { defaultContact } from "./content.mjs";
import { databaseRegion, isPreview, liveEnv } from "./environment.mjs";
import { legacyMyths, myths, seedArticles } from "./seed.mjs";

const databaseKey = "__oviraDatabase";
export const schema = `
  PRAGMA foreign_keys = ON;
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 5000;
  CREATE TABLE IF NOT EXISTS lead_messages (
    id TEXT PRIMARY KEY, leadId TEXT NOT NULL, createdAt TEXT NOT NULL, kind TEXT NOT NULL, channel TEXT NOT NULL,
    sendAt TEXT NOT NULL, body TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS browse_history (
    id TEXT PRIMARY KEY, userId TEXT NOT NULL, deviceId TEXT NOT NULL, at TEXT NOT NULL, url TEXT NOT NULL, title TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS leads (
    id TEXT PRIMARY KEY, createdAt TEXT NOT NULL, name TEXT NOT NULL, phone TEXT NOT NULL,
    email TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', contact TEXT NOT NULL,
    message TEXT NOT NULL DEFAULT '', consent INTEGER NOT NULL, status TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '', updatedAt TEXT NOT NULL, source TEXT NOT NULL DEFAULT '',
    preferredDate TEXT NOT NULL DEFAULT '', preferredTime TEXT NOT NULL DEFAULT '',
    appointmentStatus TEXT NOT NULL DEFAULT 'New Request', assignedTo TEXT NOT NULL DEFAULT '',
    partnerId TEXT NOT NULL DEFAULT '', partnerStatus TEXT NOT NULL DEFAULT '', followUpAt TEXT NOT NULL DEFAULT '',
    lostReason TEXT NOT NULL DEFAULT '', referralId TEXT NOT NULL DEFAULT '', referrer TEXT NOT NULL DEFAULT '',
    utmSource TEXT NOT NULL DEFAULT '', utmMedium TEXT NOT NULL DEFAULT '', utmCampaign TEXT NOT NULL DEFAULT '',
    firstContactAt TEXT NOT NULL DEFAULT '', phoneKey TEXT NOT NULL DEFAULT '', duplicateOf TEXT NOT NULL DEFAULT '',
    anonymized INTEGER NOT NULL DEFAULT 0, adClickId TEXT NOT NULL DEFAULT '', adClickType TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS appointments (
    id TEXT PRIMARY KEY, leadId TEXT NOT NULL UNIQUE REFERENCES leads(id) ON DELETE CASCADE,
    createdAt TEXT NOT NULL, name TEXT NOT NULL, phone TEXT NOT NULL, email TEXT NOT NULL DEFAULT '',
    preferredDate TEXT NOT NULL DEFAULT '', preferredTime TEXT NOT NULL DEFAULT '',
    message TEXT NOT NULL DEFAULT '', status TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '',
    updatedAt TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS posts (
    id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, status TEXT NOT NULL, title TEXT NOT NULL,
    category TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', intro TEXT NOT NULL DEFAULT '',
    sections TEXT NOT NULL DEFAULT '[]', featuredImage TEXT NOT NULL DEFAULT '',
    author TEXT NOT NULL DEFAULT '', publishedAt TEXT NOT NULL DEFAULT '', updatedAt TEXT NOT NULL,
    seoTitle TEXT NOT NULL DEFAULT '', metaDescription TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS myths (
    id TEXT PRIMARY KEY, myth TEXT NOT NULL, fact TEXT NOT NULL, more TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS testimonials (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, content TEXT NOT NULL, details TEXT NOT NULL DEFAULT '',
    profileImage TEXT NOT NULL DEFAULT '', rating INTEGER, status TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL,
    consentBy TEXT NOT NULL DEFAULT '', consentDate TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS slides (
    id TEXT PRIMARY KEY, image TEXT NOT NULL, alt TEXT NOT NULL, caption TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1, position INTEGER NOT NULL DEFAULT 0,
    createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS media (
    id TEXT PRIMARY KEY, fileName TEXT NOT NULL, mimeType TEXT NOT NULL,
    size INTEGER NOT NULL, createdAt TEXT NOT NULL, url TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS contact (
    id INTEGER PRIMARY KEY CHECK (id = 1), companyName TEXT NOT NULL, address TEXT NOT NULL,
    phone TEXT NOT NULL, whatsapp TEXT NOT NULL, email TEXT NOT NULL, mapsUrl TEXT NOT NULL DEFAULT '',
    updatedAt TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS socials (
    id TEXT PRIMARY KEY, platform TEXT NOT NULL, url TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1, position INTEGER NOT NULL DEFAULT 0, updatedAt TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, name TEXT NOT NULL DEFAULT '', role TEXT NOT NULL,
    passwordHash TEXT NOT NULL DEFAULT '', totpSecret TEXT NOT NULL DEFAULT '', totpEnabled INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1, mustChangePassword INTEGER NOT NULL DEFAULT 0,
    organization TEXT NOT NULL DEFAULT '', createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL,
    lastLoginAt TEXT NOT NULL DEFAULT '', analyticsAccess INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY, userId TEXT NOT NULL, createdAt TEXT NOT NULL, lastSeenAt TEXT NOT NULL,
    expiresAt TEXT NOT NULL, device TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS rate_limits (
    bucket TEXT PRIMARY KEY, hits INTEGER NOT NULL DEFAULT 0, resetAt TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS audit_log (
    id TEXT PRIMARY KEY, at TEXT NOT NULL, userId TEXT NOT NULL DEFAULT '', username TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL DEFAULT '', action TEXT NOT NULL, target TEXT NOT NULL DEFAULT '',
    detail TEXT NOT NULL DEFAULT '', ip TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS lead_events (
    id TEXT PRIMARY KEY, leadId TEXT NOT NULL, at TEXT NOT NULL, userId TEXT NOT NULL DEFAULT '',
    username TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL, text TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS slug_redirects (
    fromSlug TEXT PRIMARY KEY, postId TEXT NOT NULL, createdAt TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY, value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS virtual_numbers (
    id TEXT PRIMARY KEY, number TEXT NOT NULL UNIQUE, label TEXT NOT NULL DEFAULT '', userId TEXT NOT NULL DEFAULT '',
    active INTEGER NOT NULL DEFAULT 1, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS calls (
    id TEXT PRIMARY KEY, leadId TEXT NOT NULL, userId TEXT NOT NULL DEFAULT '', username TEXT NOT NULL DEFAULT '',
    direction TEXT NOT NULL, providerCallId TEXT NOT NULL DEFAULT '', virtualNumber TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT '', durationSec INTEGER NOT NULL DEFAULT 0, recordingUrl TEXT NOT NULL DEFAULT '',
    outcome TEXT NOT NULL DEFAULT '', startedAt TEXT NOT NULL, endedAt TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS whatsapp_messages (
    id TEXT PRIMARY KEY, leadId TEXT NOT NULL, userId TEXT NOT NULL DEFAULT '', username TEXT NOT NULL DEFAULT '',
    direction TEXT NOT NULL, templateName TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '',
    waMessageId TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT '', at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS client_messages (
    id TEXT PRIMARY KEY, leadId TEXT NOT NULL, userId TEXT NOT NULL DEFAULT '', username TEXT NOT NULL DEFAULT '',
    channel TEXT NOT NULL, direction TEXT NOT NULL, subject TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '',
    providerId TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT '', at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS staff_devices (
    id TEXT PRIMARY KEY, secretHash TEXT NOT NULL UNIQUE, userId TEXT NOT NULL DEFAULT '', model TEXT NOT NULL DEFAULT '',
    appVersion TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending', locked INTEGER NOT NULL DEFAULT 1,
    released INTEGER NOT NULL DEFAULT 0, reportedLock TEXT NOT NULL DEFAULT '', policyUserId TEXT NOT NULL DEFAULT '',
    policyAt TEXT NOT NULL DEFAULT '', createdAt TEXT NOT NULL, lastSeenAt TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS shifts (
    id TEXT PRIMARY KEY, userId TEXT NOT NULL, startedAt TEXT NOT NULL, startedBy TEXT NOT NULL DEFAULT '',
    endedAt TEXT NOT NULL DEFAULT '', endedBy TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS shift_audio (
    id TEXT PRIMARY KEY, shiftId TEXT NOT NULL, userId TEXT NOT NULL, startedAt TEXT NOT NULL,
    seconds INTEGER NOT NULL DEFAULT 0, path TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS staff_locations (
    id TEXT PRIMARY KEY, userId TEXT NOT NULL, deviceId TEXT NOT NULL, at TEXT NOT NULL,
    lat DOUBLE PRECISION NOT NULL, lng DOUBLE PRECISION NOT NULL, accuracy INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS my_items (
    id TEXT PRIMARY KEY, userId TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL, due TEXT NOT NULL DEFAULT '',
    done INTEGER NOT NULL DEFAULT 0, createdAt TEXT NOT NULL, createdBy TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS my_files (
    id TEXT PRIMARY KEY, userId TEXT NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL, size INTEGER NOT NULL,
    data TEXT NOT NULL, createdAt TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS check_ins (
    id TEXT PRIMARY KEY, userId TEXT NOT NULL, inAt TEXT NOT NULL, outAt TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS staff_files (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL, size INTEGER NOT NULL, data TEXT NOT NULL,
    createdAt TEXT NOT NULL, createdBy TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS screen_views (
    deviceId TEXT PRIMARY KEY, until TEXT NOT NULL DEFAULT '', requestedBy TEXT NOT NULL DEFAULT '',
    image TEXT NOT NULL DEFAULT '', at TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS push_subscriptions (
    id TEXT PRIMARY KEY, userId TEXT NOT NULL, endpoint TEXT NOT NULL UNIQUE, createdAt TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS web_visitors (
    id TEXT PRIMARY KEY, firstSeen TEXT NOT NULL, lastSeen TEXT NOT NULL, sessions INTEGER NOT NULL DEFAULT 0,
    pageviews INTEGER NOT NULL DEFAULT 0, device TEXT NOT NULL DEFAULT '', os TEXT NOT NULL DEFAULT '',
    browser TEXT NOT NULL DEFAULT '', country TEXT NOT NULL DEFAULT '', region TEXT NOT NULL DEFAULT '',
    city TEXT NOT NULL DEFAULT '', ipMasked TEXT NOT NULL DEFAULT '', ipHash TEXT NOT NULL DEFAULT '',
    firstSource TEXT NOT NULL DEFAULT '', firstChannel TEXT NOT NULL DEFAULT '', firstCampaign TEXT NOT NULL DEFAULT '',
    firstLanding TEXT NOT NULL DEFAULT '', leads INTEGER NOT NULL DEFAULT 0, contacts INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS web_sessions (
    id TEXT PRIMARY KEY, visitorId TEXT NOT NULL DEFAULT '', consent INTEGER NOT NULL DEFAULT 0,
    startedAt TEXT NOT NULL, lastAt TEXT NOT NULL, day TEXT NOT NULL, hour INTEGER NOT NULL DEFAULT 0,
    weekday INTEGER NOT NULL DEFAULT 0, landing TEXT NOT NULL DEFAULT '', exitPage TEXT NOT NULL DEFAULT '',
    pageviews INTEGER NOT NULL DEFAULT 0, engagedMs INTEGER NOT NULL DEFAULT 0, maxScroll INTEGER NOT NULL DEFAULT 0,
    channel TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT '', referrer TEXT NOT NULL DEFAULT '',
    referrerHost TEXT NOT NULL DEFAULT '', utmSource TEXT NOT NULL DEFAULT '', utmMedium TEXT NOT NULL DEFAULT '',
    utmCampaign TEXT NOT NULL DEFAULT '', utmTerm TEXT NOT NULL DEFAULT '', utmContent TEXT NOT NULL DEFAULT '',
    adClick TEXT NOT NULL DEFAULT '', device TEXT NOT NULL DEFAULT '', os TEXT NOT NULL DEFAULT '',
    browser TEXT NOT NULL DEFAULT '', screen TEXT NOT NULL DEFAULT '', language TEXT NOT NULL DEFAULT '',
    timezone TEXT NOT NULL DEFAULT '', country TEXT NOT NULL DEFAULT '', region TEXT NOT NULL DEFAULT '',
    city TEXT NOT NULL DEFAULT '', ipMasked TEXT NOT NULL DEFAULT '', ipHash TEXT NOT NULL DEFAULT '',
    isNew INTEGER NOT NULL DEFAULT 0, leads INTEGER NOT NULL DEFAULT 0, contacts INTEGER NOT NULL DEFAULT 0,
    formStarts INTEGER NOT NULL DEFAULT 0, clicks INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS web_pageviews (
    id TEXT PRIMARY KEY, sessionId TEXT NOT NULL, visitorId TEXT NOT NULL DEFAULT '', at TEXT NOT NULL, day TEXT NOT NULL,
    path TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', topic TEXT NOT NULL DEFAULT '', engagedMs INTEGER NOT NULL DEFAULT 0,
    scroll INTEGER NOT NULL DEFAULT 0, isEntry INTEGER NOT NULL DEFAULT 0, isExit INTEGER NOT NULL DEFAULT 0,
    device TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS web_events (
    id TEXT PRIMARY KEY, sessionId TEXT NOT NULL, visitorId TEXT NOT NULL DEFAULT '', pageviewId TEXT NOT NULL DEFAULT '',
    at TEXT NOT NULL, day TEXT NOT NULL, type TEXT NOT NULL, path TEXT NOT NULL DEFAULT '', label TEXT NOT NULL DEFAULT '',
    target TEXT NOT NULL DEFAULT '', x INTEGER NOT NULL DEFAULT 0, y INTEGER NOT NULL DEFAULT 0,
    pageHeight INTEGER NOT NULL DEFAULT 0, viewport INTEGER NOT NULL DEFAULT 0, value INTEGER NOT NULL DEFAULT 0,
    device TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX IF NOT EXISTS web_sessions_day_idx ON web_sessions (day);
  CREATE INDEX IF NOT EXISTS web_sessions_visitor_idx ON web_sessions (visitorId);
  CREATE INDEX IF NOT EXISTS web_sessions_last_idx ON web_sessions (lastAt);
  CREATE INDEX IF NOT EXISTS web_pageviews_day_idx ON web_pageviews (day, path);
  CREATE INDEX IF NOT EXISTS web_pageviews_session_idx ON web_pageviews (sessionId);
  CREATE INDEX IF NOT EXISTS web_pageviews_visitor_idx ON web_pageviews (visitorId);
  CREATE INDEX IF NOT EXISTS web_events_day_idx ON web_events (day, type);
  CREATE INDEX IF NOT EXISTS web_events_session_idx ON web_events (sessionId);
  CREATE INDEX IF NOT EXISTS web_events_visitor_idx ON web_events (visitorId);
  CREATE INDEX IF NOT EXISTS web_visitors_last_idx ON web_visitors (lastSeen);
  CREATE INDEX IF NOT EXISTS leads_created_idx ON leads (createdAt);
  CREATE INDEX IF NOT EXISTS appointments_created_idx ON appointments (createdAt);
  CREATE INDEX IF NOT EXISTS appointments_status_idx ON appointments (status);
  CREATE INDEX IF NOT EXISTS posts_status_published_idx ON posts (status, publishedAt);
`;

// Indexes on columns that older databases only gain through the migration below, so they are
// created after it.
export const lateIndexes = [
  "CREATE INDEX IF NOT EXISTS leads_assigned_idx ON leads (assignedTo)",
  "CREATE INDEX IF NOT EXISTS leads_partner_idx ON leads (partnerId)",
  "CREATE INDEX IF NOT EXISTS leads_phone_idx ON leads (phoneKey)",
  "CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (userId)",
  "CREATE INDEX IF NOT EXISTS audit_at_idx ON audit_log (at)",
  "CREATE INDEX IF NOT EXISTS lead_events_lead_idx ON lead_events (leadId, at)",
  "CREATE INDEX IF NOT EXISTS calls_lead_idx ON calls (leadId, startedAt)",
  "CREATE INDEX IF NOT EXISTS calls_provider_idx ON calls (providerCallId)",
  "CREATE INDEX IF NOT EXISTS whatsapp_lead_idx ON whatsapp_messages (leadId, at)",
  "CREATE INDEX IF NOT EXISTS whatsapp_wa_idx ON whatsapp_messages (waMessageId)",
  "CREATE INDEX IF NOT EXISTS client_messages_lead_idx ON client_messages (leadId, at)",
  "CREATE INDEX IF NOT EXISTS client_messages_provider_idx ON client_messages (providerId)",
  "CREATE INDEX IF NOT EXISTS calls_user_idx ON calls (userId, startedAt)",
  "CREATE INDEX IF NOT EXISTS lead_messages_lead_idx ON lead_messages (leadId, sendAt)",
  "CREATE INDEX IF NOT EXISTS browse_history_user_idx ON browse_history (userId, at)",
  "CREATE INDEX IF NOT EXISTS shifts_user_idx ON shifts (userId, startedAt)",
  // One open shift per person, also when Start is pressed twice at the same moment. Older doubles are closed first.
  "UPDATE shifts SET endedAt = startedAt, endedBy = 'system' WHERE endedAt = '' AND EXISTS (SELECT 1 FROM shifts AS newer WHERE newer.userId = shifts.userId AND newer.endedAt = '' AND (newer.startedAt > shifts.startedAt OR (newer.startedAt = shifts.startedAt AND newer.id > shifts.id)))",
  "CREATE UNIQUE INDEX IF NOT EXISTS shifts_open_idx ON shifts (userId) WHERE endedAt = ''",
  "CREATE INDEX IF NOT EXISTS shift_audio_shift_idx ON shift_audio (shiftId, startedAt)",
  "CREATE INDEX IF NOT EXISTS staff_locations_user_idx ON staff_locations (userId, at)",
];

// Columns added after the first release. Existing databases gain them on the next start.
export const addedColumns = [
  ["media", "url", "TEXT NOT NULL DEFAULT ''"],
  ["users", "slug", "TEXT NOT NULL DEFAULT ''"],
  ["leads", "appointmentStatus", "TEXT NOT NULL DEFAULT 'New Request'"],
  ["leads", "assignedTo", "TEXT NOT NULL DEFAULT ''"],
  ["leads", "partnerId", "TEXT NOT NULL DEFAULT ''"],
  ["leads", "partnerStatus", "TEXT NOT NULL DEFAULT ''"],
  ["leads", "followUpAt", "TEXT NOT NULL DEFAULT ''"],
  ["leads", "lostReason", "TEXT NOT NULL DEFAULT ''"],
  ["leads", "referralId", "TEXT NOT NULL DEFAULT ''"],
  ["leads", "referrer", "TEXT NOT NULL DEFAULT ''"],
  ["leads", "utmSource", "TEXT NOT NULL DEFAULT ''"],
  ["leads", "utmMedium", "TEXT NOT NULL DEFAULT ''"],
  ["leads", "utmCampaign", "TEXT NOT NULL DEFAULT ''"],
  ["leads", "firstContactAt", "TEXT NOT NULL DEFAULT ''"],
  ["leads", "phoneKey", "TEXT NOT NULL DEFAULT ''"],
  ["leads", "duplicateOf", "TEXT NOT NULL DEFAULT ''"],
  ["leads", "anonymized", "INTEGER NOT NULL DEFAULT 0"],
  ["leads", "adClickId", "TEXT NOT NULL DEFAULT ''"],
  ["leads", "adClickType", "TEXT NOT NULL DEFAULT ''"],
  ["testimonials", "consentBy", "TEXT NOT NULL DEFAULT ''"],
  ["testimonials", "consentDate", "TEXT NOT NULL DEFAULT ''"],
  ["contact", "updatedAt", "TEXT NOT NULL DEFAULT ''"],
  ["users", "workPhone", "TEXT NOT NULL DEFAULT ''"],
  ["users", "permissionOverrides", "TEXT NOT NULL DEFAULT '{}'"],
  ["users", "analyticsAccess", "INTEGER NOT NULL DEFAULT 0"],
  ["leads", "assignedAt", "TEXT NOT NULL DEFAULT ''"],
  ["leads", "assignSeenAt", "TEXT NOT NULL DEFAULT ''"],
  ["calls", "recordingPath", "TEXT NOT NULL DEFAULT ''"],
  ["calls", "recordingDeletedAt", "TEXT NOT NULL DEFAULT ''"],
  ["sessions", "deviceId", "TEXT NOT NULL DEFAULT ''"],
  ["leads", "confirmedAt", "TEXT NOT NULL DEFAULT ''"],
  ["leads", "visitAt", "TEXT NOT NULL DEFAULT ''"],
  ["leads", "visitPlace", "TEXT NOT NULL DEFAULT ''"],
  ["leads", "reportedAt", "TEXT NOT NULL DEFAULT ''"],
  ["leads", "checkedAt", "TEXT NOT NULL DEFAULT ''"],
  ["leads", "checkedBy", "TEXT NOT NULL DEFAULT ''"],
  ["leads", "confirmedBy", "TEXT NOT NULL DEFAULT ''"],
  ["staff_devices", "micUserId", "TEXT NOT NULL DEFAULT ''"],
  ["users", "waNumber", "TEXT NOT NULL DEFAULT ''"],
  ["users", "waNumberId", "TEXT NOT NULL DEFAULT ''"],
  ["users", "mailAddress", "TEXT NOT NULL DEFAULT ''"],
  ["users", "mailPassword", "TEXT NOT NULL DEFAULT ''"],
  ["whatsapp_messages", "numberId", "TEXT NOT NULL DEFAULT ''"],
  ["staff_devices", "policyVersion", "TEXT NOT NULL DEFAULT ''"],
  ["staff_devices", "locationUserId", "TEXT NOT NULL DEFAULT ''"],
];

// 3: website analytics. 4: roles & permissions, masked calling and WhatsApp.
// 5: Google Ads click IDs on leads, shared rate limits.
// 6: staff phone app (devices, shifts, SMS and email with clients, private recording copies).
// 7: confirmed enquiries, new-enquiry alerts, recordings from company phones.
// 8: each person's own WhatsApp number and mailbox.
// 9: location of company phones, and which version of the phone rules was accepted.
// 10: files shared with the care team, and screen viewing.
export const schemaVersion = "12";
export const privateTables = ["users", "sessions", "audit_log", "lead_events", "slug_redirects", "settings", "rate_limits",
  "web_visitors", "web_sessions", "web_pageviews", "web_events", "virtual_numbers", "calls", "whatsapp_messages",
  "client_messages", "staff_devices", "shifts", "shift_audio", "staff_locations", "push_subscriptions", "staff_files", "screen_views", "my_items", "my_files", "check_ins", "lead_messages", "browse_history"];

// Every table. Supabase publishes the public schema through its REST API, so each one gets row
// level security with no policies: only this server (through DATABASE_URL) can read or write.
export const allTables = ["leads", "appointments", "posts", "myths", "testimonials", "slides", "media", "contact", "socials", ...privateTables];

async function lockTables(run) {
  for (const table of allTables) await run(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY`);
}

// Last ten digits of a phone number, used to spot the same person enquiring twice.
export const phoneKey = phone => String(phone || "").replace(/\D/g, "").slice(-10);

const referralAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function newReferralId() {
  const bytes = randomBytes(6);
  return "OV-" + [...bytes].map(byte => referralAlphabet[byte % referralAlphabet.length]).join("");
}

// Brings an existing database up to the current version. Every step is safe to repeat.
// `run(sql, params)` executes one statement; `columns(table)` lists a table's column names.
async function migrate(run, columns, postgresDatabase) {
  const before = new Map();
  for (const [table, column, definition] of addedColumns) {
    if (!before.has(table)) before.set(table, await columns(table));
    if (!before.get(table).includes(column)) {
      await run(postgresDatabase
        ? `ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS ${column} ${definition}`
        : `ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  }
  // One address each for the personal pages.
  await run("CREATE UNIQUE INDEX IF NOT EXISTS users_slug ON users (slug) WHERE slug <> ''");
  let previous = "";
  try { previous = (await run("SELECT value FROM settings WHERE key = 'schema_version'"))[0]?.value || ""; } catch {}
  if (previous < "2") {
    // One record per enquiry: copy the appointment status and both sets of notes onto the lead.
    // Safe to repeat: statuses are only copied onto untouched leads and notes have fixed IDs.
    await run(`UPDATE leads SET appointmentStatus = COALESCE((SELECT status FROM appointments WHERE appointments.leadId = leads.id), 'New Request')
      WHERE appointmentStatus = 'New Request'`);
    await run(`INSERT OR IGNORE INTO lead_events (id, leadId, at, userId, username, kind, text)
      SELECT 'migrated-lead-' || id, id, updatedAt, '', 'Earlier notes', 'note', notes FROM leads WHERE notes <> ''`);
    await run(`INSERT OR IGNORE INTO lead_events (id, leadId, at, userId, username, kind, text)
      SELECT 'migrated-appt-' || leadId, leadId, updatedAt, '', 'Earlier appointment notes', 'note', notes FROM appointments WHERE notes <> ''`);
    await run(`UPDATE leads SET firstContactAt = updatedAt WHERE status <> 'New' AND firstContactAt = ''`);
    for (const row of await run("SELECT id, phone FROM leads WHERE phoneKey = '' OR referralId = ''")) {
      await run("UPDATE leads SET phoneKey = ?, referralId = CASE WHEN referralId = '' THEN ? ELSE referralId END WHERE id = ?",
        [phoneKey(row.phone), newReferralId(), row.id]);
    }
  }
  for (const statement of lateIndexes) await run(statement);
  if (postgresDatabase) {
    // Keep every table, leads included, away from the public Supabase API (see supabase/setup.sql).
    await lockTables(run);
  }
  await run("INSERT OR IGNORE INTO settings (key, value) VALUES ('schema_version', ?)", [schemaVersion]);
  await run("UPDATE settings SET value = ? WHERE key = 'schema_version'", [schemaVersion]);
}

let remoteClient;
let remoteReady;
let migrating = false;

function remoteConnectionString() {
  return liveEnv("DATABASE_URL") || liveEnv("POSTGRES_URL");
}

const safeDecode = value => {
  try { return decodeURIComponent(value); } catch { return value; }
};

// Parse DATABASE_URL by hand instead of with new URL(): Supabase database passwords often
// contain characters such as @ # / ? that break URL parsing unless they are percent-encoded.
// Driver-specific query parameters added by Supabase/Vercel (supa, pgbouncer...) are dropped.
export function parseConnectionString(connectionString) {
  const match = connectionString.match(/^postgres(?:ql)?:\/\/(.+)$/i);
  if (!match) throw new DatabaseConfigError("DATABASE_URL must start with postgresql://");
  const rest = match[1];
  const at = rest.lastIndexOf("@");
  if (at < 1) throw new DatabaseConfigError("DATABASE_URL is missing the user name and password.");
  const userInfo = rest.slice(0, at);
  const location = rest.slice(at + 1);
  const colon = userInfo.indexOf(":");
  const username = safeDecode(colon === -1 ? userInfo : userInfo.slice(0, colon));
  const password = colon === -1 ? "" : safeDecode(userInfo.slice(colon + 1));
  const hostMatch = location.match(/^(\[[^\]]+\]|[^:/?]+)(?::(\d+))?(?:\/([^?]*))?(?:\?(.*))?$/);
  if (!hostMatch) throw new DatabaseConfigError("DATABASE_URL has an invalid host part.");
  const [, host, port, database, query = ""] = hostMatch;
  if (/\[YOUR-PASSWORD\]|FILL-ME/i.test(connectionString) || !password) {
    throw new DatabaseConfigError("DATABASE_URL still contains a placeholder instead of the database password.");
  }
  const sslmode = new URLSearchParams(query).get("sslmode");
  return { username, password, host: host.replace(/^\[|\]$/g, ""), port: Number(port || 5432), database: safeDecode(database || "postgres"), sslmode };
}

export class DatabaseConfigError extends Error {}

function remoteClientOptions(connectionString) {
  const { username, password, host, port, database, sslmode } = parseConnectionString(connectionString);
  const local = ["localhost", "127.0.0.1", "::1"].includes(host);
  return {
    host, port, database, username, password,
    ssl: sslmode === "disable" || (local && !sslmode) ? false : "require",
    prepare: false, // required by Supabase's transaction pooler (port 6543)
    // One query per connection at a time. By default postgres.js sends the next query before the
    // first has been answered. Supabase's transaction pooler can then drop answers or hand them to
    // the wrong query, so a page asking for the contact details received another table's rows.
    // sql.begin() does not work with this setting; use remoteTransaction() below.
    max_pipeline: 0,
    max: 5,
    idle_timeout: 20,
    // Give up quickly: a visitor should never wait on a slow or blocked database.
    connect_timeout: 5,
    onnotice: () => {},
  };
}

// Turns a connection error into a safe, actionable explanation (never includes the password).
export function describeDatabaseError(error) {
  const code = error?.code || "";
  const message = String(error?.message || error || "").replace(/postgres(?:ql)?:\/\/\S+/gi, "[connection string]");
  const help = (title, fix) => ({ ok: false, title, fix, detail: (code ? code + ": " : "") + message.slice(0, 300) });
  if (error instanceof DatabaseConfigError) return help("DATABASE_URL is not filled in correctly", message);
  if (code === "28P01" || /password authentication failed/i.test(message)) {
    return help("Wrong database password", "In Supabase > Project Settings > Database click Reset database password and choose one with only letters and numbers. Then copy the Transaction pooler string from Supabase > Connect, replace [YOUR-PASSWORD] (including the brackets) with the new password, paste it as DATABASE_URL in Vercel and redeploy.");
  }
  if (/tenant or user not found/i.test(message)) {
    return help("Supabase does not recognise this connection string", "Copy DATABASE_URL again from Supabase > Connect > Transaction pooler. The user name must look like postgres.<project-ref>.");
  }
  if (["ENOTFOUND", "EAI_AGAIN", "ENETUNREACH", "EHOSTUNREACH"].includes(code)) {
    return help("Database host cannot be reached from Vercel", "Use the Transaction pooler connection string (host ends in pooler.supabase.com, port 6543). The Direct connection host (db.<ref>.supabase.co) only works over IPv6, which Vercel does not support.");
  }
  if (code === "ECONNREFUSED") {
    return help("Database refused the connection", "Check the host and port in DATABASE_URL. For Supabase use the Transaction pooler string (port 6543).");
  }
  if (["ETIMEDOUT", "ECONNRESET", "CONNECT_TIMEOUT"].includes(code) || /timeout/i.test(message)) {
    return help("Connection to the database timed out", "Check that the Supabase project is not paused and that DATABASE_URL uses the Transaction pooler on port 6543.");
  }
  if (code === "42P01" || /relation .* does not exist/i.test(message)) {
    return help("Database tables are missing", "Run supabase/setup.sql in the Supabase SQL Editor.");
  }
  if (code === "3D000") return help("Database name is wrong", "The connection string should end with /postgres.");
  return help("Database error", "Check DATABASE_URL in Vercel and the Vercel function logs for details.");
}

// Used by the admin setup check. Runs a trivial query and reports the outcome.
export async function checkDatabase() {
  if (!isRemoteDatabase()) {
    if (isPreview()) return { ok: true, title: "Test version with temporary data", fix: "", detail: "The live database is not used here. Set PREVIEW_DATABASE_URL to connect a separate test database." };
    return process.env.VERCEL === "1"
      ? { ok: false, title: "DATABASE_URL is not set", fix: "Add DATABASE_URL in Vercel > Settings > Environment Variables, then redeploy.", detail: "" }
      : { ok: true, title: "Local SQLite database", fix: "", detail: "" };
  }
  try {
    const client = await getRemoteClient();
    const [row] = await runRemote(client, "SELECT (SELECT COUNT(*) FROM posts) AS count");
    return { ok: true, title: "Connected to Supabase", fix: "", detail: Number(row.count) + " articles stored" };
  } catch (error) {
    const result = describeDatabaseError(error);
    const hints = connectionHints();
    return hints ? { ...result, detail: [result.detail, hints].filter(Boolean).join(" | ") } : result;
  }
}

// Safe facts about DATABASE_URL (connection type, user name, password shape - never the password)
// that explain the most common copy-paste mistakes.
function connectionHints() {
  let parsed;
  try { parsed = parseConnectionString(remoteConnectionString()); } catch { return ""; }
  const { host, port, username, password } = parsed;
  const type = /pooler\.supabase\.com$/i.test(host)
    ? (port === 6543 ? "Transaction pooler" : "Session pooler")
    : /^db\.[a-z0-9]+\.supabase\.co$/i.test(host) ? "Direct connection" : "Custom host";
  const hints = ["Using: " + type + ", port " + port + ", user " + username];
  if (/^\[.*\]$/.test(password)) hints.push("The password is still wrapped in [ ] - remove the square brackets");
  if (/\s/.test(password)) hints.push("The password contains spaces - check for a stray space or line break");
  if (/^(["']).*\1$/.test(password)) hints.push("The password is wrapped in quotes - remove them");
  if (type === "Transaction pooler" && !username.includes(".")) hints.push("Pooler user names look like postgres.<project-ref>");
  return hints.join(" | ");
}

// Supabase regions and the Vercel region in the same city. Every database read crosses this gap, so
// functions running on another continent make each uncached page and the admin panel slow.
const nearestVercelRegion = {
  "ap-south-1": "bom1", "ap-southeast-1": "sin1", "ap-southeast-2": "syd1", "ap-northeast-1": "hnd1", "ap-northeast-2": "icn1",
  "us-east-1": "iad1", "us-east-2": "cle1", "us-west-1": "sfo1", "us-west-2": "pdx1", "eu-west-1": "dub1", "eu-west-2": "lhr1",
  "eu-west-3": "cdg1", "eu-central-1": "fra1", "eu-north-1": "arn1", "sa-east-1": "gru1",
};

// Setup check: does the site run next to its database? Null when the regions are not known.
export function checkRegion(running = process.env.VERCEL_REGION || "") {
  const region = databaseRegion();
  const best = nearestVercelRegion[region];
  if (!best || !running) return null;
  return running === best
    ? { ok: true, title: "The site runs next to its database", fix: "", detail: region }
    : { ok: false, title: "The site runs far from its database", fix: "Set \"regions\" in vercel.json to " + best + " and redeploy.", detail: "Database: " + region + " | Site: " + running };
}

export function isRemoteDatabase() {
  return Boolean(remoteConnectionString());
}

export function toPostgres(sql) {
  const ignoreConflicts = /^\s*INSERT OR IGNORE INTO\b/i.test(sql);
  let index = 0;
  let query = sql
    .replace(/^\s*INSERT OR IGNORE INTO\b/i, "INSERT INTO")
    .replace(/\b[a-z][A-Za-z0-9]*[A-Z][A-Za-z0-9]*\b/g, identifier => `"${identifier}"`)
    .replace(/\?/g, () => "$" + (++index));
  if (ignoreConflicts) query += " ON CONFLICT DO NOTHING";
  return query;
}

function asRow(row) {
  if (!row) return row;
  return Object.fromEntries(Object.entries(row).map(([key, value]) => [
    key, key === "count" && value !== null ? Number(value) : value,
  ]));
}

// client.begin() needs pipelining, which is switched off above, so transactions reserve one
// connection and run BEGIN and COMMIT themselves.
async function remoteTransaction(client, work) {
  const connection = await client.reserve();
  let healthy = true;
  try {
    await connection.unsafe("BEGIN");
    try {
      const result = await work(connection);
      await connection.unsafe("COMMIT");
      return result;
    } catch (error) {
      await connection.unsafe("ROLLBACK").catch(() => { healthy = false; });
      throw error;
    }
  } catch (error) {
    if (/^CONNECTION_|^ECONN|^EPIPE/.test(error?.code || "")) healthy = false;
    throw error;
  } finally {
    if (healthy) {
      // Let the server report that it is ready before another query may use this connection.
      await new Promise(resolve => setImmediate(resolve));
      connection.release();
    } else resetRemoteClient(client);
  }
}

async function runRemote(target, sql, params = []) {
  // Postgres refuses the NUL character in text, which turned a made-up value into a server error.
  return target.unsafe(toPostgres(sql), params.map(value => typeof value === "string" ? value.replaceAll("\0", "") : value));
}

const defaultSlides = [
  ["consultation", "/assets/ivf-consultation.webp", "Indian woman listening to her husband as they talk over tea at home", "Care that begins by listening"],
  ["laboratory", "/assets/ivf-lab.webp", "Scientist in a turban and white coat preparing samples in a laboratory", "Science guided by care"],
  ["guidance", "/assets/ivf-guidance.webp", "Indian couple in a kurta and saree walking together past flowering trees", "Your journey, your next step"],
];

// Inserts that create the starter content. Existing rows are never overwritten.
export function seedStatements(now = new Date().toISOString()) {
  const statements = [];
  for (const article of seedArticles) {
    const publishedAt = new Date(article.date + " UTC").toISOString();
    statements.push({ sql: `INSERT OR IGNORE INTO posts
      (id, slug, status, title, category, description, intro, sections, featuredImage, author, publishedAt, updatedAt, seoTitle, metaDescription)
      VALUES (?, ?, 'Published', ?, ?, ?, ?, ?, ?, 'OVIRA', ?, ?, ?, ?)`,
    params: [article.id, article.id, article.title, article.category, article.description, article.intro,
      JSON.stringify(article.sections), article.featuredImage || "", publishedAt, publishedAt, article.title, article.description] });
  }
  for (const [index, item] of myths.entries()) {
    statements.push({ sql: `INSERT OR IGNORE INTO myths
      (id, myth, fact, more, status, position, createdAt, updatedAt) VALUES (?, ?, ?, ?, 'Published', ?, ?, ?)`,
    params: ["myth-" + (index + 1), item.myth, item.fact, item.more, index, now, now] });
  }
  for (const [index, [id, image, alt, caption]] of defaultSlides.entries()) {
    statements.push({ sql: `INSERT OR IGNORE INTO slides (id, image, alt, caption, enabled, position, createdAt, updatedAt)
      VALUES (?, ?, ?, ?, 1, ?, ?, ?)`, params: [id, image, alt, caption, index, now, now] });
  }
  statements.push({ sql: `INSERT OR IGNORE INTO contact (id, companyName, address, phone, whatsapp, email, mapsUrl)
    VALUES (1, ?, ?, ?, ?, ?, '')`,
  params: [defaultContact.companyName, defaultContact.address, defaultContact.phone, defaultContact.whatsapp, defaultContact.email] });
  return statements;
}

async function seedRemote(client) {
  const now = new Date().toISOString();
  // Upgrade myths that still carry the original wording.
  for (const [index, item] of myths.entries()) {
    const legacy = legacyMyths[index];
    await runRemote(client, "UPDATE myths SET myth=?, fact=?, more=?, position=?, updatedAt=? WHERE id=? AND myth=? AND fact=? AND more=?",
      [item.myth, item.fact, item.more, index, now, "myth-" + (index + 1), legacy.myth, legacy.fact, legacy.more]);
  }
  for (const { sql, params } of seedStatements(now)) await runRemote(client, sql, params);
}

async function remoteInitialized(client) {
  try {
    return Boolean((await runRemote(client, "SELECT 1 AS ready FROM contact WHERE id=1"))[0]);
  } catch (error) {
    // Only a missing table means "not set up yet". Connection and password errors are passed on,
    // so a bad password is not retried a second time (Supabase blocks logins after repeated failures).
    if (error?.code === "42P01") return false;
    throw error;
  }
}

async function remoteSchemaCurrent(client) {
  try {
    const [row] = await runRemote(client, "SELECT value FROM settings WHERE key = 'schema_version'");
    return row?.value === schemaVersion;
  } catch (error) {
    if (error?.code === "42P01") return false;
    throw error;
  }
}

// Vercel pauses an idle function together with its open connections, and the pooler drops them in
// the meantime. A client that has not been used for a while is replaced instead of trusted.
const staleClientAfter = 15000;
let lastRemoteUse = 0;
let remoteRunning = 0;
let schemaChecked = false;

async function getRemoteClient() {
  if (remoteReady && !remoteRunning && !migrating && Date.now() - lastRemoteUse > staleClientAfter) resetRemoteClient();
  lastRemoteUse = Date.now();
  if (!remoteReady) {
    let client;
    const ready = (async () => {
      const connectionString = remoteConnectionString();
      if (!connectionString) {
        throw new Error("Configure DATABASE_URL or POSTGRES_URL for the Vercel database.");
      }
      client = remoteClient = postgres(remoteClientOptions(connectionString));
      if (schemaChecked) return client;
      // One read settles the normal case; the two checks below run only on a new or older database.
      if (await remoteSchemaCurrent(client)) {
        schemaChecked = true;
        return client;
      }
      // supabase/setup.sql normally creates everything; this keeps a blank database working too.
      if (!(await remoteInitialized(client))) {
        for (const statement of schema.split(";").map(value => value.trim()).filter(Boolean)) {
          if (!statement.toUpperCase().startsWith("PRAGMA ")) await runRemote(client, statement);
        }
        await seedRemote(client);
        await lockTables(statement => runRemote(client, statement));
      }
      // ALTER TABLE takes an exclusive lock even when the column already exists, so the migration
      // only runs when the stored schema version is older. One cheap read on each cold start.
      if (!(await remoteSchemaCurrent(client))) {
        // The whole upgrade runs in one transaction with a transaction-level lock. Supabase's
        // transaction pooler (port 6543) hands each statement to whichever server connection is
        // free, so a session lock (pg_advisory_lock) could be taken on one connection and never
        // released, leaving every later sign-in waiting forever. A transaction keeps one
        // connection, and if the function is stopped half way everything rolls back and the lock
        // is freed. The key differs from the old session lock in case one is still held.
        migrating = true;
        try {
          await remoteTransaction(client, async tx => {
            await tx.unsafe("SET LOCAL lock_timeout = '15s'");
            await tx.unsafe("SELECT pg_advisory_xact_lock(472912)");
            // A failed statement would abort the transaction, so look for the table before reading it.
            const [{ found }] = await tx.unsafe("SELECT to_regclass('settings') IS NOT NULL AS found");
            if (found && await remoteSchemaCurrent(tx)) return;
            for (const statement of schema.split(";").map(value => value.trim()).filter(Boolean)) {
              if (!statement.toUpperCase().startsWith("PRAGMA ")) await runRemote(tx, statement);
            }
            await migrate(
              (sql, params = []) => runRemote(tx, sql, params),
              async table => (await tx.unsafe(`SELECT column_name FROM information_schema.columns
                WHERE table_schema = current_schema() AND table_name = $1`, [table])).map(row => row.column_name),
              true,
            );
          });
        } finally {
          migrating = false;
        }
      }
      schemaChecked = true;
      return client;
    })();
    remoteReady = ready;
    ready.catch(() => { if (remoteReady === ready) resetRemoteClient(); });
  }
  return withTimeout(remoteReady, remoteQueryTimeout, "Connecting to the database").catch(error => {
    // A one-off upgrade can take longer than a normal connection; give it time to finish.
    if (migrating && error instanceof DatabaseTimeoutError) {
      return withTimeout(remoteReady, upgradeTimeout, "Upgrading the database");
    }
    throw error;
  });
}

// Drops the shared client so the next request opens fresh connections instead of queueing
// behind a connection that has stopped responding.
export function resetRemoteClient(failed = remoteClient) {
  failed?.end({ timeout: 1 }).catch(() => {});
  if (failed !== remoteClient) return; // Another request has already replaced it.
  remoteReady = undefined;
  remoteClient = undefined;
}

const remoteQueryTimeout = 8000;
const upgradeTimeout = 40000;

export class DatabaseTimeoutError extends Error {
  constructor(message) {
    super(message);
    this.code = "CONNECT_TIMEOUT";
  }
}

// postgres.js has no overall query time limit, and a busy or blocked pooler can leave a query
// waiting forever. Every remote call is capped so a request can never hang on the database.
export function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new DatabaseTimeoutError(label + " timed out after " + ms + " ms")), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function seedLocal(database) {
  const now = new Date().toISOString();
  const insertPost = database.prepare(`INSERT OR IGNORE INTO posts
    (id, slug, status, title, category, description, intro, sections, featuredImage, author, publishedAt, updatedAt, seoTitle, metaDescription)
    VALUES (?, ?, 'Published', ?, ?, ?, ?, ?, ?, 'OVIRA', ?, ?, ?, ?)`);
  for (const article of seedArticles) {
    const publishedAt = new Date(article.date + " UTC").toISOString();
    insertPost.run(article.id, article.id, article.title, article.category, article.description, article.intro,
      JSON.stringify(article.sections), article.featuredImage || "", publishedAt, publishedAt, article.title, article.description);
  }

  const insertMyth = database.prepare(`INSERT OR IGNORE INTO myths
    (id, myth, fact, more, status, position, createdAt, updatedAt) VALUES (?, ?, ?, ?, 'Published', ?, ?, ?)`);
  const updateMyth = database.prepare("UPDATE myths SET myth=?, fact=?, more=?, position=?, updatedAt=? WHERE id=?");
  myths.forEach((item, index) => {
    const id = "myth-" + (index + 1);
    const existing = database.prepare("SELECT myth, fact, more FROM myths WHERE id=?").get(id);
    const legacy = legacyMyths[index];
    if (existing && existing.myth === legacy.myth && existing.fact === legacy.fact && existing.more === legacy.more) {
      updateMyth.run(item.myth, item.fact, item.more, index, now, id);
    } else {
      insertMyth.run(id, item.myth, item.fact, item.more, index, now, now);
    }
  });

  const insertSlide = database.prepare(`INSERT OR IGNORE INTO slides
    (id, image, alt, caption, enabled, position, createdAt, updatedAt) VALUES (?, ?, ?, ?, 1, ?, ?, ?)`);
  [
    ["consultation", "/assets/ivf-consultation.webp", "Indian woman listening to her husband as they talk over tea at home", "Care that begins by listening"],
    ["laboratory", "/assets/ivf-lab.webp", "Scientist in a turban and white coat preparing samples in a laboratory", "Science guided by care"],
    ["guidance", "/assets/ivf-guidance.webp", "Indian couple in a kurta and saree walking together past flowering trees", "Your journey, your next step"],
  ].forEach(([id, image, alt, caption], index) => insertSlide.run(id, image, alt, caption, index, now, now));
  database.prepare(`INSERT OR IGNORE INTO contact (id, companyName, address, phone, whatsapp, email, mapsUrl)
    VALUES (1, ?, ?, ?, ?, ?, '')`).run(defaultContact.companyName, defaultContact.address, defaultContact.phone,
    defaultContact.whatsapp, defaultContact.email);
}

function localDatabaseFile() {
  if (process.env.OVIRA_DB_PATH) return process.env.OVIRA_DB_PATH;
  // Serverless hosts (Vercel) only allow writes under /tmp. Without DATABASE_URL the site still
  // renders from seeded content there, but anything saved is temporary until Postgres is configured.
  if (process.env.VERCEL === "1") {
    console.warn("DATABASE_URL is not set; using a temporary SQLite database. Admin changes and leads will not persist.");
    return path.join("/tmp", "ovira.sqlite");
  }
  return path.join(process.cwd(), ".data", "ovira.sqlite");
}

function openLocalDatabase() {
  const file = localDatabaseFile();
  mkdirSync(path.dirname(file), { recursive: true });
  const database = new DatabaseSync(file);
  database.exec(schema);
  return { database, ready: migrate(
    async (sql, params = []) => {
      const statement = database.prepare(sql);
      return /^\s*SELECT/i.test(sql) ? statement.all(...params) : statement.run(...params);
    },
    async table => database.prepare(`PRAGMA table_info(${table})`).all().map(column => column.name),
    false,
  ).then(() => seedLocal(database)) };
}

function createAdapter(localDatabase = null, remote = null) {
  const local = localDatabase?.database;
  const execute = async (method, sql, params) => {
    if (local) {
      await localDatabase.ready;
      return local.prepare(sql)[method](...params);
    }
    const attempt = async () => {
      const target = remote || await getRemoteClient();
      const query = runRemote(target, sql, params);
      remoteRunning++;
      try {
        return await withTimeout(query, remoteQueryTimeout, "Database query");
      } catch (error) {
        if (error instanceof DatabaseTimeoutError) resetRemoteClient(target);
        throw error;
      } finally {
        remoteRunning--;
        lastRemoteUse = Date.now();
      }
    };
    let result;
    try {
      result = await attempt();
    } catch (error) {
      // The connection was dropped while idle. Reading again on a new one is safe; writes are not repeated.
      const dropped = ["CONNECTION_CLOSED", "CONNECTION_ENDED", "CONNECTION_DESTROYED", "ECONNRESET", "EPIPE"].includes(error?.code);
      if (!dropped || !/^\s*SELECT\b/i.test(sql)) throw error;
      result = await attempt();
    }
    if (method === "all") return result.map(asRow);
    if (method === "get") return asRow(result[0]);
    return { changes: result.count };
  };
  return {
    prepare(sql) {
      return {
        all: (...params) => execute("all", sql, params),
        get: (...params) => execute("get", sql, params),
        run: (...params) => execute("run", sql, params),
      };
    },
    async transaction(operations) {
      if (local) {
        await localDatabase.ready;
        local.exec("BEGIN IMMEDIATE");
        try {
          for (const { sql, params } of operations) await execute("run", sql, params);
          local.exec("COMMIT");
          return;
        } catch (error) {
          local.exec("ROLLBACK");
          throw error;
        }
      }
      const client = remote || await getRemoteClient();
      remoteRunning++;
      try {
        await withTimeout(remoteTransaction(client, async transaction => {
          for (const { sql, params } of operations) await runRemote(transaction, sql, params);
        }), remoteQueryTimeout, "Database transaction");
      } catch (error) {
        if (error instanceof DatabaseTimeoutError) resetRemoteClient(client);
        throw error;
      } finally {
        remoteRunning--;
        lastRemoteUse = Date.now();
      }
    },
  };
}

// False when running on Vercel without DATABASE_URL: data lives in /tmp and is lost on restart.
export function hasPersistentDatabase() {
  return isRemoteDatabase() || process.env.VERCEL !== "1";
}

export function database() {
  if (!globalThis[databaseKey]) {
    globalThis[databaseKey] = isRemoteDatabase()
      ? createAdapter()
      : createAdapter(openLocalDatabase());
  }
  return globalThis[databaseKey];
}
