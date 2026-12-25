// Staff sign-in. The owner account comes from ADMIN_USERNAME / ADMIN_PASSWORD_HASH in the hosting
// settings (so it can never be locked out from inside the panel); every other person gets their
// own account, created by the owner. Sessions are stored in the database, so signing out, a
// disabled account or "sign out everywhere" takes effect immediately.
import { createHash, createHmac, randomBytes, randomUUID, scrypt as deriveKey, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { database } from "./database.mjs";
import { audit } from "./audit.mjs";
import { alertLater } from "./notify.mjs";
import { verifyTotp } from "./totp.mjs";
import { resolvePermissions } from "./roles.mjs";

const scrypt = promisify(deriveKey);
export const sessionName = "ovira_admin";
export const sessionLifetime = 8 * 60 * 60;
export const idleTimeout = 30 * 60;
export const ownerId = "owner";
// The staff phone app stays signed in between shifts. The phone itself is approved, can be blocked
// at any moment in the panel, and every request checks that (lib/staff-app.mjs).
export const appSessionLifetime = 30 * 24 * 60 * 60;
// The same app in a browser runs on devices that may not be locked, so it asks for the password daily.
export const webAppSessionLifetime = 12 * 60 * 60;
export const appIdleTimeout = 7 * 24 * 60 * 60;

// Values pasted into a hosting dashboard often pick up spaces, line breaks or surrounding quotes.
const env = name => (process.env[name] || "").trim().replace(/^(["'])(.*)\1$/s, "$2").trim();
const ownerUsername = () => env("ADMIN_USERNAME").toLowerCase();
const ownerHash = () => env("ADMIN_PASSWORD_HASH");
const sessionSecret = () => env("ADMIN_SESSION_SECRET");

export class LoginError extends Error {
  constructor(message, needsCode = false) {
    super(message);
    this.needsCode = needsCode;
  }
}

// Names (never values) of admin settings that are missing or malformed.
export function authSetupProblems() {
  const problems = [];
  if (!ownerUsername()) problems.push("ADMIN_USERNAME is not set");
  if (!ownerHash()) problems.push("ADMIN_PASSWORD_HASH is not set");
  else if (!/^[0-9a-f]{32}:[0-9a-f]{128}$/i.test(ownerHash())) problems.push("ADMIN_PASSWORD_HASH is not a hash from npm run admin:password");
  if (!sessionSecret()) problems.push("ADMIN_SESSION_SECRET is not set");
  else if (sessionSecret().length < 32) problems.push("ADMIN_SESSION_SECRET must be at least 32 characters");
  return problems;
}

export function authConfigured() {
  return authSetupProblems().length === 0;
}

export async function hashPassword(password) {
  const salt = randomBytes(16);
  return salt.toString("hex") + ":" + (await scrypt(password, salt, 64)).toString("hex");
}

async function hashMatches(stored, password) {
  if (typeof password !== "string" || password.length > 250 || !/^[0-9a-f]{32}:[0-9a-f]{128}$/i.test(stored || "")) {
    // Spend the same time as a real check so a missing account cannot be told apart by timing.
    await scrypt(String(password).slice(0, 250), "ovira-timing", 64);
    return false;
  }
  const [salt, hash] = stored.split(":");
  const actual = await scrypt(password, Buffer.from(salt, "hex"), 64);
  return timingSafeEqual(Buffer.from(hash, "hex"), actual);
}

export function passwordProblem(password) {
  if (typeof password !== "string" || password.length < 10) return "Use a password of at least 10 characters.";
  if (password.length > 200) return "Use a password of 200 characters or fewer.";
  if (!/[a-zA-Z]/.test(password) || !/\d/.test(password)) return "Use both letters and numbers in the password.";
  return "";
}

// True when this is the person's current password (used before sensitive changes too).
export async function passwordMatches(user, password) {
  if (!user) return false;
  if (user.id === ownerId) return hashMatches(ownerHash(), password);
  const row = await database().prepare("SELECT passwordHash FROM users WHERE id = ?").get(user.id);
  return hashMatches(row?.passwordHash, password);
}

// Kept for scripts and tests: checks the owner login from the hosting settings.
export async function credentialsMatch(username, password) {
  if (!authConfigured() || typeof username !== "string" || typeof password !== "string" || username.length > 64) return false;
  return username.trim().toLowerCase() === ownerUsername() && await hashMatches(ownerHash(), password);
}

const tokenId = token => createHmac("sha256", sessionSecret()).update(token).digest("hex");
const deviceKey = userAgent => createHash("sha256").update(String(userAgent || "")).digest("hex").slice(0, 16);

async function ensureOwnerRow() {
  const now = new Date().toISOString();
  await database().prepare(`INSERT OR IGNORE INTO users (id, username, name, role, passwordHash, active, createdAt, updatedAt)
    VALUES (?, ?, 'Owner', 'owner', '', 1, ?, ?)`).run(ownerId, ownerUsername(), now, now);
  await database().prepare("UPDATE users SET username = ?, role = 'owner', active = 1 WHERE id = ? AND username <> ?")
    .run(ownerUsername(), ownerId, ownerUsername());
  return database().prepare("SELECT * FROM users WHERE id = ?").get(ownerId);
}

const maxFailures = 8;
const maxFailuresAllAddresses = 100;
const failureWindow = 15 * 60 * 1000;

// Signs a person in and returns a new session token. Throws LoginError with a message to show.
// `deviceId` is set for the staff phone app: that token only works there, never as a website cookie.
// `space` is a sign-in from the person's own page (/staff/name), which also care executives have.
export async function signIn({ username, password, code }, { ip = "", userAgent = "", deviceId = "", lifetime = 0, space = false } = {}) {
  if (!authConfigured()) throw new LoginError("Staff sign-in has not been configured.");
  if (typeof username !== "string" || typeof password !== "string" || username.length > 64 || password.length > 250) {
    throw new LoginError("Incorrect username or password.");
  }
  const name = username.trim().toLowerCase();
  const since = new Date(Date.now() - failureWindow).toISOString();
  // Counted in the database, so the limit holds across every server instance. When the visitor's
  // IP is known, the lock applies to that IP only, so a stranger who knows a username (the
  // owner's, say) cannot keep the real person locked out. A much higher limit across all IPs
  // still stops guessing spread over many addresses.
  const count = async (sql, ...params) => Number((await database().prepare(
    "SELECT COUNT(*) AS count FROM audit_log WHERE action = 'login.failed' AND target = ? AND at > ?" + sql).get(name, since, ...params)).count);
  const locked = ip
    ? await count(" AND ip = ?", ip) >= maxFailures || await count("") >= maxFailuresAllAddresses
    : await count("") >= maxFailures;
  if (locked) {
    throw new LoginError("This account is locked for 15 minutes after too many failed sign-ins.");
  }
  let user = null;
  if (name === ownerUsername()) {
    if (await hashMatches(ownerHash(), password)) user = await ensureOwnerRow();
  } else {
    const row = await database().prepare("SELECT * FROM users WHERE username = ? AND id <> ?").get(name, ownerId);
    if (await hashMatches(row?.passwordHash, password) && Number(row.active)) user = row;
  }
  if (!user) {
    await audit({ username: name }, "login.failed", name, "", ip);
    throw new LoginError("Incorrect username or password.");
  }
  if (Number(user.totpEnabled)) {
    if (!code) throw new LoginError("Enter the 6-digit code from your authenticator app.", true);
    if (!verifyTotp(user.totpSecret, code)) {
      await audit({ username: name }, "login.failed", name, "wrong code", ip);
      throw new LoginError("That code is not right. Check the time on your phone and try again.", true);
    }
  }
  if (!deviceId && !space && resolvePermissions(user.role, await savedRolePermissions(), parseOverrides(user.permissionOverrides)).includes("app.only")) {
    throw new LoginError("Your account works in the Ovira Work app only. On a tablet or phone, open ovirascience.com/work.");
  }
  const token = randomBytes(32).toString("base64url");
  const now = new Date();
  const device = deviceKey(userAgent);
  const knownDevice = await database().prepare("SELECT 1 AS known FROM audit_log WHERE action = 'login' AND userId = ? AND detail = ?").get(user.id, device);
  const firstLogin = !user.lastLoginAt;
  await database().prepare("INSERT INTO sessions (id, userId, createdAt, lastSeenAt, expiresAt, device, deviceId) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(tokenId(token), user.id, now.toISOString(), now.toISOString(), new Date(now.getTime() + (lifetime || (deviceId ? appSessionLifetime : sessionLifetime)) * 1000).toISOString(),
      String(userAgent).slice(0, 200), deviceId);
  await database().prepare("UPDATE users SET lastLoginAt = ? WHERE id = ?").run(now.toISOString(), user.id);
  await database().prepare("DELETE FROM sessions WHERE expiresAt < ?").run(now.toISOString());
  await audit(user, "login", user.username, device, ip);
  if (!knownDevice && !firstLogin && ["owner", "manager"].includes(user.role)) {
    alertLater("New device sign-in: " + user.username, [
      user.username + " (" + user.role + ") signed in from a device not seen before.",
      "Time: " + now.toISOString(), "If this was not expected, disable the account and sign out all sessions.",
    ]);
  }
  return token;
}

// The owner's saved role switches ({ role: [permission keys] }), or {} for the defaults.
export async function savedRolePermissions() {
  try {
    const row = await database().prepare("SELECT value FROM settings WHERE key = 'role_permissions'").get();
    const value = row ? JSON.parse(row.value) : {};
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

export function parseOverrides(text) {
  try {
    const value = JSON.parse(text || "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

const publicUser = (row, saved) => row && ({
  id: row.id, username: row.username, name: row.name, role: row.role, organization: row.organization,
  active: Boolean(Number(row.active)), totpEnabled: Boolean(Number(row.totpEnabled)),
  analyticsAccess: Boolean(Number(row.analyticsAccess)),
  // Only the owner sets passwords, so nobody is ever forced to change one on first sign-in.
  mustChangePassword: false, envManaged: row.id === ownerId,
  sessionId: row.sessionId, ...(row.sessionDevice ? { deviceId: row.sessionDevice } : {}),
  // What this person may do, worked out on the server from their role and personal overrides.
  ...(saved ? { permissions: resolvePermissions(row.role, saved, parseOverrides(row.permissionOverrides)) } : {}),
});

// The signed-in person for a session token, or null. Also enforces the idle timeout.
// `quiet` requests come from the page itself, not the person, so they do not keep the sign-in alive.
// `space` lets app-only people through, for their own page and nothing else (lib/my-space.mjs).
export async function currentUser(token = "", { app = false, quiet = false, space = false } = {}) {
  if (!authConfigured() || typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const id = tokenId(token);
  const row = await database().prepare(`SELECT users.*, sessions.id AS sessionId, sessions.lastSeenAt AS sessionSeen,
    sessions.expiresAt AS sessionExpires, sessions.deviceId AS sessionDevice FROM sessions JOIN users ON users.id = sessions.userId WHERE sessions.id = ?`).get(id);
  // Also checks that the row answers this question, so a database mix-up can never sign in someone else.
  if (!row || row.sessionId !== id || Boolean(row.sessionDevice) !== app) return null;
  const now = Date.now();
  const idle = now - Date.parse(row.sessionSeen) > (app ? appIdleTimeout : idleTimeout) * 1000;
  if (!Number(row.active) || Date.parse(row.sessionExpires) <= now || idle ||
    (row.id === ownerId && row.username !== ownerUsername())) {
    await database().prepare("DELETE FROM sessions WHERE id = ?").run(id);
    return null;
  }
  if (!quiet && now - Date.parse(row.sessionSeen) > 60000) {
    await database().prepare("UPDATE sessions SET lastSeenAt = ? WHERE id = ?").run(new Date(now).toISOString(), id);
  }
  const user = publicUser(row, await savedRolePermissions());
  return !app && !space && user.permissions.includes("app.only") ? null : user;
}

export async function signOut(token = "") {
  if (typeof token === "string" && token && authConfigured()) {
    await database().prepare("DELETE FROM sessions WHERE id = ?").run(tokenId(token));
  }
}

export async function signOutEverywhere(userId) {
  await database().prepare("DELETE FROM sessions WHERE userId = ?").run(userId);
}

export async function activeSessions(userId) {
  return database().prepare("SELECT id, createdAt, lastSeenAt, device FROM sessions WHERE userId = ? AND expiresAt > ? ORDER BY lastSeenAt DESC")
    .all(userId, new Date().toISOString());
}

export { publicUser, randomUUID };
