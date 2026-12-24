// "New enquiry" alerts on the office team's phones and computers, also while the portal is closed
// (Web Push). The push itself is empty: it carries no name, number or text, so the push services of
// Google, Apple and Mozilla learn nothing. The device shows a fixed sentence (public/admin-sw.js).
import { createPrivateKey, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { database } from "./database.mjs";
import { handlesEnquiries } from "./roles.mjs";
import { publicUser, savedRolePermissions } from "./auth.mjs";
import { siteOrigin } from "./seo.mjs";
import { ForbiddenError, InputError } from "./validation.mjs";

const encode = value => Buffer.from(value).toString("base64url");
// The server only ever calls the push services browsers really use.
const services = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/;

// One key pair, made once. Browsers tie every subscription to it.
async function keys() {
  const read = async () => (await database().prepare("SELECT value FROM settings WHERE key = 'push_keys'").get())?.value;
  let saved = await read();
  if (!saved) {
    const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    await database().prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('push_keys', ?)").run(JSON.stringify(privateKey.export({ format: "jwk" })));
    saved = await read();
  }
  const jwk = JSON.parse(saved);
  return { privateKey: createPrivateKey({ key: jwk, format: "jwk" }),
    publicKey: encode(Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")])) };
}

export async function pushKey(user) {
  if (!handlesEnquiries(user)) throw new ForbiddenError();
  return { key: (await keys()).publicKey };
}

export async function savePush(user, data) {
  if (!handlesEnquiries(user)) throw new ForbiddenError();
  let url;
  try { url = new URL(String(data.endpoint || "").slice(0, 1000)); } catch { throw new InputError("Alerts could not be switched on for this device."); }
  if (url.protocol !== "https:" || url.port || !services.test(url.hostname)) throw new InputError("This browser's alert service is not supported. Use Chrome, Edge, Safari or Firefox.");
  const at = new Date().toISOString();
  // One device, one person: whoever signed in last on it.
  await database().prepare("DELETE FROM push_subscriptions WHERE endpoint = ?").run(url.href);
  await database().prepare("INSERT OR IGNORE INTO push_subscriptions (id, userId, endpoint, createdAt) VALUES (?, ?, ?, ?)").run(randomUUID(), user.id, url.href, at);
  return true;
}

export async function removePush(user, data) {
  await database().prepare("DELETE FROM push_subscriptions WHERE endpoint = ? AND userId = ?").run(String(data.endpoint || ""), user.id);
  return true;
}

// Tells everyone who handles new enquiries. Returns how many devices were reached.
export async function pushNewEnquiry() {
  const rows = await database().prepare(`SELECT push_subscriptions.id AS pushId, push_subscriptions.endpoint, users.* FROM push_subscriptions
    JOIN users ON users.id = push_subscriptions.userId WHERE users.active = 1`).all();
  if (!rows.length) return 0;
  const saved = await savedRolePermissions();
  const targets = rows.filter(row => handlesEnquiries(publicUser(row, saved)));
  const { privateKey, publicKey } = await keys();
  const results = await Promise.all(targets.map(async row => {
    const unsigned = encode('{"typ":"JWT","alg":"ES256"}') + "." + encode(JSON.stringify({
      aud: new URL(row.endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: siteOrigin,
    }));
    const token = unsigned + "." + sign("sha256", Buffer.from(unsigned), { key: privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url");
    const response = await fetch(row.endpoint, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(8000),
      headers: { Authorization: "vapid t=" + token + ", k=" + publicKey, TTL: "3600", Urgency: "high", Topic: "new-enquiry" },
    }).catch(() => null);
    // The person removed the app or took the permission back.
    if (response && [404, 410].includes(response.status)) await database().prepare("DELETE FROM push_subscriptions WHERE id = ?").run(row.pushId);
    else if (!response?.ok) console.error("Enquiry alert failed (" + (response?.status || "no answer") + ").");
    return Boolean(response?.ok);
  }));
  return results.filter(Boolean).length;
}
