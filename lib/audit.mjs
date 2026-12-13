import { randomUUID } from "node:crypto";
import { database } from "./database.mjs";

// Records who did what. Lead details are never written here: only IDs, counts and field names.
export async function audit(user, action, target = "", detail = "", ip = "") {
  try {
    await database().prepare(`INSERT INTO audit_log (id, at, userId, username, role, action, target, detail, ip)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(randomUUID(), new Date().toISOString(), user?.id || "",
      user?.username || "", user?.role || "", action, String(target).slice(0, 200),
      (typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 2000), String(ip).slice(0, 64));
  } catch (error) {
    console.error("Could not write the activity log: " + error.message);
  }
}

export async function auditEntries({ page = 0, pageSize = 50, user = "", action = "" } = {}) {
  const where = [];
  const params = [];
  if (user) { where.push("username = ?"); params.push(user); }
  if (action) { where.push("action LIKE ?"); params.push(action + "%"); }
  const clause = where.length ? " WHERE " + where.join(" AND ") : "";
  const total = (await database().prepare("SELECT COUNT(*) AS count FROM audit_log" + clause).get(...params)).count;
  const items = await database().prepare("SELECT * FROM audit_log" + clause + " ORDER BY at DESC LIMIT ? OFFSET ?")
    .all(...params, pageSize, page * pageSize);
  return { items, total: Number(total), page, pageSize };
}
