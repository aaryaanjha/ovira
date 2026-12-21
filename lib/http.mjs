import { NextResponse } from "next/server.js"; // .js so plain Node (npm test) can load it too
import { createHash } from "node:crypto";
import { database, isRemoteDatabase } from "./database.mjs";
import { InputError } from "./validation.mjs";

export function json(data, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export function rejectOrigin(request) {
  const url = new URL(request.url);
  const host = request.headers.get("host") || url.host;
  const origin = request.headers.get("origin");
  const allowed = [url.protocol + "//" + host];
  if (process.env.APP_ORIGIN) allowed.push(process.env.APP_ORIGIN.trim().replace(/\/+$/, ""));
  return !origin || !allowed.includes(origin);
}

export async function body(request, limit = 64000) {
  if (!request.headers.get("content-type")?.startsWith("application/json")) throw new InputError("Send a JSON request.");
  if (Number(request.headers.get("content-length")) > limit) throw new InputError("The request is too large.");
  const reader = request.body?.getReader();
  if (!reader) throw new InputError("The request is empty.");
  const chunks = [];
  let bytes = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > limit) {
      await reader.cancel();
      throw new InputError("The request is too large.");
    }
    chunks.push(Buffer.from(value));
  }
  let result;
  try { result = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { throw new InputError("The request is invalid."); }
  if (!result || Array.isArray(result) || typeof result !== "object") throw new InputError("The request is invalid.");
  return result;
}

export function failure(error, fallback) {
  if (error instanceof InputError) return json({ error: error.message }, 400);
  console.error(error.message);
  return json({ error: fallback }, 503);
}

// Header carrying the real visitor IP. Vercel sets x-real-ip itself (clients cannot spoof it),
// so it is trusted automatically there; elsewhere only an explicitly configured proxy header is.
function clientIpHeader() {
  return (process.env.TRUSTED_CLIENT_IP_HEADER || "").trim() || (process.env.VERCEL === "1" ? "x-real-ip" : "");
}

export function clientIpKnown() {
  return Boolean(clientIpHeader());
}

// The visitor's IP address when a trusted proxy header provides it (for the activity log).
export function clientIp(request) {
  const header = clientIpHeader();
  return header ? (request.headers.get(header)?.split(",")[0].trim() || "").slice(0, 64) : "";
}

// Per-instance throttle keyed by visitor IP. Without a trusted IP header every visitor shares one
// bucket, so callers use a higher limit in that case to avoid locking out real users.
// The table is capped: when full, expired entries go first, then the oldest, so a flood of new
// addresses can never block everyone else.
const limits = new Map();
const maximumTracked = 5000;
export function limited(request, group, maximum, interval) {
  const ip = clientIp(request);
  const key = group + ":" + (ip || "shared");
  const now = Date.now();
  if (limits.size >= maximumTracked && !limits.has(key)) {
    for (const [entry, state] of limits) if (state.until <= now) limits.delete(entry);
    while (limits.size >= maximumTracked) limits.delete(limits.keys().next().value);
  }
  const state = limits.get(key);
  if (!state || state.until <= now) {
    limits.delete(key);
    limits.set(key, { count: 1, until: now + interval });
    return false;
  }
  return ++state.count > maximum;
}

// Same limit, but counted in the database so it holds across every server instance (Vercel runs
// many). The in-memory check above still runs first and stops floods cheaply. The visitor's IP is
// stored only as a one-way hash. If the database cannot be reached the in-memory result decides,
// so a database problem never blocks real visitors.
export async function sharedLimited(request, group, maximum, interval) {
  if (limited(request, group, maximum, interval)) return true;
  if (!isRemoteDatabase()) return false; // One local instance: the in-memory count is already exact.
  const bucket = createHash("sha256").update(group + ":" + (clientIp(request) || "shared")).digest("hex").slice(0, 40);
  const now = new Date();
  try {
    const db = database();
    await db.prepare("DELETE FROM rate_limits WHERE bucket = ? AND resetAt <= ?").run(bucket, now.toISOString());
    await db.prepare("INSERT OR IGNORE INTO rate_limits (bucket, hits, resetAt) VALUES (?, 0, ?)")
      .run(bucket, new Date(now.getTime() + interval).toISOString());
    await db.prepare("UPDATE rate_limits SET hits = hits + 1 WHERE bucket = ?").run(bucket);
    const row = await db.prepare("SELECT hits FROM rate_limits WHERE bucket = ?").get(bucket);
    // Now and then, clear out windows that have ended for everyone.
    if (Math.random() < 0.02) await db.prepare("DELETE FROM rate_limits WHERE resetAt <= ?").run(now.toISOString());
    return Number(row?.hits || 0) > maximum;
  } catch (error) {
    console.error("Shared rate limit unavailable: " + error.message);
    return false;
  }
}
