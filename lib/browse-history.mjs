// Pages opened from the search bar of a company device. The person can't clear the list; only the
// owner can read it, and pages older than 90 days are removed.
import { randomUUID } from "node:crypto";
import { database } from "./database.mjs";
import { audit } from "./audit.mjs";
import { can } from "./roles.mjs";
import { ForbiddenError } from "./validation.mjs";

const keepDays = 90;

export async function saveHistory(userId, deviceId, pages) {
  const oldest = Date.now() - keepDays * 86400000;
  const insert = database().prepare("INSERT OR IGNORE INTO browse_history (id, userId, deviceId, at, url, title) VALUES (?, ?, ?, ?, ?, ?)");
  for (const page of Array.isArray(pages) ? pages.slice(0, 40) : []) {
    const at = Number(page?.at), url = String(page?.url || "").slice(0, 600);
    if (!url.startsWith("https://") || !Number.isFinite(at) || at < oldest || at > Date.now() + 86400000) continue;
    await insert.run(randomUUID(), userId, deviceId, new Date(at).toISOString(), url, String(page.title || "").slice(0, 200));
  }
  await database().prepare("DELETE FROM browse_history WHERE at < ?").run(new Date(oldest).toISOString());
  return true;
}

export async function browseHistory(user, userId = "", ip = "") {
  if (!can(user, "users.manage")) throw new ForbiddenError();
  const rows = await database().prepare(`SELECT browse_history.at, browse_history.url, browse_history.title, users.name, users.username, users.id AS userId
    FROM browse_history LEFT JOIN users ON users.id = browse_history.userId` + (userId ? " WHERE browse_history.userId = ?" : "") + `
    ORDER BY browse_history.at DESC LIMIT 500`).all(...(userId ? [String(userId).slice(0, 36)] : []));
  const people = await database().prepare("SELECT id, name, username FROM users WHERE id IN (SELECT userId FROM browse_history)").all();
  await audit(user, "history.view", userId || "everyone", "", ip);
  return {
    people: people.map(person => ({ id: person.id, name: person.name || person.username })),
    pages: rows.map(row => ({ at: row.at, url: row.url, title: row.title, person: row.name || row.username || "Removed account" })),
  };
}
