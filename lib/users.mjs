// Staff and partner accounts. Only the owner manages them; nobody can sign themselves up.
import { randomUUID } from "node:crypto";
import { database, phoneKey } from "./database.mjs";
import { audit } from "./audit.mjs";
import { analyticsGrantableRoles, can, defaultRolePermissions, isOwner, permissionLabels, permissions, resolvePermissions, rolePermissionsFrom, leadStaffRoles, roles } from "./roles.mjs";
import {
  hashPassword, ownerId, parseOverrides, passwordMatches, passwordProblem, publicUser, savedRolePermissions, signOutEverywhere,
} from "./auth.mjs";
import { newTotpSecret, totpUri, verifyTotp } from "./totp.mjs";
import { ForbiddenError, InputError, optionalText, requiredText } from "./validation.mjs";

const now = () => new Date().toISOString();
const ownerName = () => (process.env.ADMIN_USERNAME || "").trim().replace(/^(["'])(.*)\1$/s, "$2").trim().toLowerCase();

export async function listUsers(user) {
  if (!can(user, "users.manage")) throw new ForbiddenError();
  const rows = await database().prepare(`SELECT users.*, (SELECT COUNT(*) FROM leads WHERE (leads.assignedTo = users.id OR leads.partnerId = users.id)
    AND leads.status NOT IN ('Closed', 'Not Interested') AND leads.anonymized = 0) AS openLeads FROM users WHERE username NOT LIKE '%#removed%' ORDER BY role, username`).all();
  const saved = await savedRolePermissions();
  return rows.map(row => ({
    ...publicUser(row, saved), lastLoginAt: row.lastLoginAt, createdAt: row.createdAt, openLeads: Number(row.openLeads),
    workPhone: row.workPhone || "", waNumber: row.waNumber || "", waNumberId: row.waNumberId || "",
    mailAddress: row.mailAddress || "", hasMailPassword: Boolean(row.mailPassword), overrides: parseOverrides(row.permissionOverrides),
  }));
}

// A care executive's SIM number, which clients are told, or an office worker's phone.
function workPhoneFrom(data, current = "") {
  if (data.workPhone === undefined) return current;
  const text = optionalText(data, "workPhone", 40);
  if (text && !(/^\+?[\d ().-]+$/.test(text) && /^\d{10,15}$/.test(text.replace(/\D/g, "")))) {
    throw new InputError("Enter a valid work phone number, for example +91 98765 43210.");
  }
  return text;
}

// The person's own number, WhatsApp number and mailbox for clients. Nobody shares one: a client's
// answer has to reach the right person.
async function channelsFrom(data, current = {}) {
  const text = (key, max) => data[key] === undefined ? current[key] || "" : optionalText(data, key, max);
  const next = {
    workPhone: workPhoneFrom(data, current.workPhone || ""), waNumber: workPhoneFrom({ workPhone: data.waNumber }, current.waNumber || ""),
    waNumberId: text("waNumberId", 40).replace(/\s/g, ""), mailAddress: text("mailAddress", 254).toLowerCase(), mailPassword: current.mailPassword || "",
  };
  if (next.waNumberId && !/^\d{5,40}$/.test(next.waNumberId)) throw new InputError("The WhatsApp phone number ID is the long number from Meta, not the phone number itself.");
  if (next.waNumberId && !next.waNumber) throw new InputError("Enter the WhatsApp number that belongs to this phone number ID.");
  if (next.mailAddress && !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(next.mailAddress)) throw new InputError("Enter the full mailbox address.");
  // A saved password belongs to the saved mailbox, so a new address needs its own.
  if (next.mailAddress !== (current.mailAddress || "")) next.mailPassword = "";
  if (next.mailAddress && typeof data.mailPassword === "string" && data.mailPassword) next.mailPassword = data.mailPassword.slice(0, 200);
  const others = await database().prepare("SELECT name, username, workPhone, waNumber, waNumberId, mailAddress FROM users WHERE id <> ?").all(current.id || "");
  const labels = { workPhone: "mobile number", waNumber: "WhatsApp number", waNumberId: "WhatsApp phone number ID", mailAddress: "mailbox" };
  const same = { workPhone: phoneKey, waNumber: phoneKey, waNumberId: String, mailAddress: String };
  for (const [key, label] of Object.entries(labels)) {
    if (!next[key] || next[key] === current[key]) continue;
    const taken = others.find(other => other[key] && same[key](other[key]) === same[key](next[key]));
    if (taken) throw new InputError("This " + label + " already belongs to " + (taken.name || taken.username) + ".");
  }
  return next;
}

// ---- Roles & permissions (Discord-style switches). Only the owner changes these. ----

export async function rolePermissions(user) {
  if (!isOwner(user)) throw new ForbiddenError();
  const saved = await savedRolePermissions();
  const matrix = Object.fromEntries(roles.filter(role => role !== "owner").map(role =>
    [role, rolePermissionsFrom(role, saved)]));
  const defaults = Object.fromEntries(roles.filter(role => role !== "owner").map(role => [role, defaultRolePermissions(role)]));
  return { matrix, defaults };
}

export async function saveRolePermissions(user, data) {
  if (!isOwner(user)) throw new ForbiddenError();
  const before = (await rolePermissions(user)).matrix;
  const next = { ...before };
  const changes = [];
  for (const role of roles.filter(item => item !== "owner")) {
    if (!Array.isArray(data.matrix?.[role])) continue;
    const keys = permissions.filter(key => data.matrix[role].includes(key));
    for (const key of permissions) {
      const was = before[role].includes(key), now = keys.includes(key);
      if (was !== now) changes.push(role + ": " + permissionLabels[key] + (now ? " on" : " off"));
    }
    next[role] = keys;
  }
  const value = JSON.stringify({ ...next, known: permissions });
  await database().prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('role_permissions', ?)").run(value);
  await database().prepare("UPDATE settings SET value = ? WHERE key = 'role_permissions'").run(value);
  await audit(user, "permissions.role", changes.length + " switches changed", changes.join("; ") || "no change");
  return rolePermissions(user);
}

// Allow or deny single permissions for one person, on top of their role.
export async function saveUserOverrides(user, data) {
  if (!isOwner(user)) throw new ForbiddenError();
  const id = requiredText(data, "id", 36);
  if (id === ownerId) throw new InputError("The owner always has every permission.");
  const current = await database().prepare("SELECT username, role, permissionOverrides FROM users WHERE id = ?").get(id);
  if (!current) throw new InputError("Account not found.");
  const before = parseOverrides(current.permissionOverrides);
  const overrides = {};
  for (const [key, effect] of Object.entries(data.overrides || {})) {
    if (permissions.includes(key) && (effect === "allow" || effect === "deny")) overrides[key] = effect;
  }
  const changes = permissions.filter(key => (before[key] || "") !== (overrides[key] || ""))
    .map(key => permissionLabels[key] + ": " + (overrides[key] || "role default"));
  // The older website analytics flag follows this person's own analytics switch, so a "deny" here really turns it off.
  const analyticsAccess = overrides["webanalytics.view"] === "allow" && analyticsGrantableRoles.includes(current.role) ? 1 : 0;
  await database().prepare("UPDATE users SET permissionOverrides = ?, analyticsAccess = ?, updatedAt = ? WHERE id = ?")
    .run(JSON.stringify(overrides), analyticsAccess, now(), id);
  await audit(user, "permissions.user", current.username, changes.join("; ") || "no change");
  return { overrides, permissions: resolvePermissions(current.role, await savedRolePermissions(), overrides) };
}

// Active people a lead can be given to (for assignment menus).
export async function staffOptions(user) {
  if (!can(user, "leads.assign") && !can(user, "leads.viewAll")) throw new ForbiddenError();
  const rows = await database().prepare("SELECT id, username, name, role, organization FROM users WHERE active = 1 ORDER BY name, username").all();
  return {
    staff: rows.filter(row => leadStaffRoles.includes(row.role)).map(row => ({ id: row.id, label: row.name || row.username, role: row.role })),
    partners: rows.filter(row => row.role === "partner").map(row => ({ id: row.id, label: row.organization || row.name || row.username })),
  };
}

const ownChannels = ["workPhone", "waNumber", "waNumberId", "mailAddress", "mailPassword"];
const channelChanges = (before, next) => [before.workPhone !== next.workPhone && "mobile number changed",
  (before.waNumber !== next.waNumber || before.waNumberId !== next.waNumberId) && "WhatsApp number changed",
  before.mailAddress !== next.mailAddress && "mailbox changed", before.mailPassword !== next.mailPassword && next.mailPassword && "mailbox password changed"].filter(Boolean);

function checkRole(role) {
  if (!roles.includes(role) || role === "owner") throw new InputError("Choose a role: manager, backend executive, employee, care executive, data entry or partner.");
}

export async function createUser(user, data) {
  if (!can(user, "users.manage")) throw new ForbiddenError();
  const username = requiredText(data, "username", 64).toLowerCase();
  if (!/^[a-z0-9._@+-]{3,64}$/.test(username)) throw new InputError("Use 3–64 letters, numbers or . _ @ + - in the username.");
  if (username === ownerName()) throw new InputError("That username belongs to the owner.");
  const role = requiredText(data, "role", 20);
  checkRole(role);
  const name = requiredText(data, "name", 100);
  const organization = optionalText(data, "organization", 120);
  if (role === "partner" && !organization) throw new InputError("Enter the partner's clinic or organisation name.");
  const password = typeof data.password === "string" ? data.password : "";
  const problem = passwordProblem(password);
  if (problem) throw new InputError(problem);
  const own = await channelsFrom(data);
  if (await database().prepare("SELECT 1 AS taken FROM users WHERE username = ?").get(username)) throw new InputError("That username is already in use.");
  const id = randomUUID();
  const analyticsAccess = (data.analyticsAccess === true || data.analyticsAccess === "on") && analyticsGrantableRoles.includes(role) ? 1 : 0;
  await database().prepare(`INSERT INTO users (id, username, name, role, passwordHash, active, mustChangePassword, organization, createdAt, updatedAt, analyticsAccess, workPhone, waNumber, waNumberId, mailAddress, mailPassword)
    VALUES (?, ?, ?, ?, ?, 1, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, username, name, role, await hashPassword(password), organization, now(), now(), analyticsAccess,
    own.workPhone, own.waNumber, own.waNumberId, own.mailAddress, own.mailPassword);
  await audit(user, "user.create", username, role + (analyticsAccess ? ", website analytics on" : ""));
  if (isOwner(user) && data.overrides && typeof data.overrides === "object") await saveUserOverrides(user, { id, overrides: data.overrides });
  return { id };
}

export async function updateUser(user, data) {
  if (!can(user, "users.manage")) throw new ForbiddenError();
  const id = requiredText(data, "id", 36);
  if (id === ownerId) {
    // The owner's login lives in the hosting settings; only their number and mailbox are set here.
    if (!isOwner(user) || !ownChannels.some(key => data[key] !== undefined)) throw new InputError("The owner account is managed in the hosting settings.");
    const before = await database().prepare("SELECT * FROM users WHERE id = ?").get(ownerId);
    const own = await channelsFrom(data, before);
    await database().prepare("UPDATE users SET workPhone = ?, waNumber = ?, waNumberId = ?, mailAddress = ?, mailPassword = ?, updatedAt = ? WHERE id = ?")
      .run(own.workPhone, own.waNumber, own.waNumberId, own.mailAddress, own.mailPassword, now(), ownerId);
    await audit(user, "user.update", "owner", channelChanges(before, own).join(", ") || "details");
    return true;
  }
  const current = await database().prepare("SELECT * FROM users WHERE id = ? AND username NOT LIKE '%#removed%'").get(id);
  if (!current) throw new InputError("Account not found.");
  const role = data.role === undefined ? current.role : String(data.role);
  checkRole(role);
  const name = data.name === undefined ? current.name : requiredText(data, "name", 100);
  const organization = data.organization === undefined ? current.organization : optionalText(data, "organization", 120);
  const active = data.active === undefined ? Number(current.active) : (data.active === true || data.active === "true" ? 1 : 0);
  const own = await channelsFrom(data, current);
  // Website analytics is never given to partners; changing someone to partner removes it.
  const wantsAnalytics = data.analyticsAccess === undefined ? Number(current.analyticsAccess) : (data.analyticsAccess === true ? 1 : 0);
  const analyticsAccess = wantsAnalytics && analyticsGrantableRoles.includes(role) ? 1 : 0;
  if (data.analyticsAccess === true && !analyticsAccess) throw new InputError("Partners cannot be given website analytics.");
  await database().prepare("UPDATE users SET role = ?, name = ?, organization = ?, active = ?, analyticsAccess = ?, workPhone = ?, waNumber = ?, waNumberId = ?, mailAddress = ?, mailPassword = ?, updatedAt = ? WHERE id = ?")
    .run(role, name, organization, active, analyticsAccess, own.workPhone, own.waNumber, own.waNumberId, own.mailAddress, own.mailPassword, now(), id);
  if (!active || role !== current.role) await signOutEverywhere(id);
  if (data.resetTotp === true) await database().prepare("UPDATE users SET totpEnabled = 0, totpSecret = '' WHERE id = ?").run(id);
  const changes = [role !== current.role && "role " + current.role + " → " + role,
    active !== Number(current.active) && (active ? "enabled" : "disabled"),
    ...channelChanges(current, own), data.resetTotp === true && "two-step login reset",
    analyticsAccess !== Number(current.analyticsAccess) && "website analytics " + (analyticsAccess ? "on" : "off")].filter(Boolean);
  await audit(user, "user.update", current.username, changes.join(", ") || "details");
  return true;
}

export async function resetUserPassword(user, data) {
  if (!can(user, "users.manage")) throw new ForbiddenError();
  const id = requiredText(data, "id", 36);
  if (id === ownerId) throw new InputError("The owner password is managed in the hosting settings.");
  const problem = passwordProblem(data.password);
  if (problem) throw new InputError(problem);
  const result = await database().prepare("UPDATE users SET passwordHash = ?, mustChangePassword = 0, updatedAt = ? WHERE id = ? AND username NOT LIKE '%#removed%'")
    .run(await hashPassword(data.password), now(), id);
  if (!result.changes) throw new InputError("Account not found.");
  await signOutEverywhere(id);
  await audit(user, "user.password_reset", id);
  return true;
}

// Takes a person out of the staff list and ends all their access. Their row stays, marked, so that
// old enquiries, calls and the activity log still say who did the work. The username becomes free.
export async function removeUser(user, data) {
  if (!can(user, "users.manage")) throw new ForbiddenError();
  const id = requiredText(data, "id", 36);
  if (id === ownerId || id === user.id) throw new InputError("You cannot remove this account.");
  const person = await database().prepare("SELECT id, username, name FROM users WHERE id = ? AND username NOT LIKE '%#removed%'").get(id);
  if (!person) throw new InputError("Account not found.");
  const open = await database().prepare(`SELECT COUNT(*) AS count FROM leads WHERE (assignedTo = ? OR partnerId = ?)
    AND status NOT IN ('Closed', 'Not Interested') AND anonymized = 0`).get(id, id);
  if (Number(open.count)) throw new InputError("First move their " + open.count + " open enquiries to someone else.");
  await database().prepare(`UPDATE users SET username = ?, name = ?, active = 0, passwordHash = '', totpEnabled = 0, totpSecret = '', analyticsAccess = 0,
    permissionOverrides = '{}', slug = '', workPhone = '', waNumber = '', waNumberId = '', mailAddress = '', mailPassword = '', updatedAt = ? WHERE id = ?`)
    .run(person.username + "#removed-" + id.slice(0, 8), (person.name || person.username) + " (removed)", now(), id);
  await signOutEverywhere(id);
  await database().prepare("UPDATE shifts SET endedAt = ?, endedBy = ? WHERE userId = ? AND endedAt = ''").run(now(), user.username, id);
  await database().prepare("UPDATE staff_devices SET userId = '' WHERE userId = ?").run(id);
  await database().prepare("UPDATE virtual_numbers SET userId = '' WHERE userId = ?").run(id);
  await database().prepare("DELETE FROM push_subscriptions WHERE userId = ?").run(id);
  await audit(user, "user.remove", person.username);
  return true;
}

// ---- The signed-in person's own account ----

// Staff cannot change their own password: the owner sets and resets every password.
export async function changeOwnPassword(user, data) {
  if (user.id !== ownerId) throw new ForbiddenError();
  if (user.id === ownerId) throw new InputError("The owner password is changed in Vercel (ADMIN_PASSWORD_HASH).");
  if (!await passwordMatches(user, data.current)) throw new InputError("Your current password is not right.");
  const problem = passwordProblem(data.password);
  if (problem) throw new InputError(problem);
  if (data.password === data.current) throw new InputError("Choose a password different from the current one.");
  await database().prepare("UPDATE users SET passwordHash = ?, mustChangePassword = 0, updatedAt = ? WHERE id = ?")
    .run(await hashPassword(data.password), now(), user.id);
  // Every other session ends; this one stays signed in.
  await database().prepare("DELETE FROM sessions WHERE userId = ? AND id <> ?").run(user.id, user.sessionId);
  await audit(user, "account.password", user.username);
  return true;
}

// Everything one person has done, for the owner: totals for the last 30 days and their activity log.
export async function workHistory(user, query = {}) {
  if (!can(user, "users.manage")) throw new ForbiddenError();
  const id = requiredText({ id: query.id }, "id", 36);
  const row = await database().prepare("SELECT * FROM users WHERE id = ?").get(id);
  const person = id === ownerId ? { id: ownerId, username: ownerName(), name: "Owner", role: "owner" } : row;
  if (!person) throw new InputError("Account not found.");
  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const count = async (sql, ...params) => Number((await database().prepare(sql).get(...params)).count);
  const events = await database().prepare(`SELECT kind, COUNT(*) AS count FROM lead_events WHERE userId = ? AND at >= ? GROUP BY kind`).all(id, since);
  const byKind = Object.fromEntries(events.map(item => [item.kind, Number(item.count)]));
  const leadWork = person.role === "partner"
    ? { referrals: await count("SELECT COUNT(*) AS count FROM leads WHERE partnerId = ? AND anonymized = 0", id),
        accepted: await count("SELECT COUNT(*) AS count FROM leads WHERE partnerId = ? AND anonymized = 0 AND partnerStatus NOT IN ('Sent', 'Declined', '')", id) }
    : { assignedOpen: await count("SELECT COUNT(*) AS count FROM leads WHERE assignedTo = ? AND anonymized = 0 AND status NOT IN ('Closed', 'Not Interested')", id),
        converted: await count("SELECT COUNT(*) AS count FROM leads WHERE assignedTo = ? AND anonymized = 0 AND (status = 'Appointment Booked' OR appointmentStatus IN ('Confirmed', 'Completed')) AND updatedAt >= ?", id, since) };
  const contentDone = await count("SELECT COUNT(*) AS count FROM audit_log WHERE userId = ? AND at >= ? AND (action LIKE 'blog.%' OR action LIKE 'myth.%' OR action LIKE 'testimonial.%' OR action LIKE 'banner.%' OR action LIKE 'social.%')", id, since);
  const signIns = await count("SELECT COUNT(*) AS count FROM audit_log WHERE userId = ? AND at >= ? AND action = 'login'", id, since);
  const page = Math.max(0, Math.min(1000, Number.parseInt(query.page, 10) || 0));
  const pageSize = 50;
  const total = await count("SELECT COUNT(*) AS count FROM audit_log WHERE userId = ?", id);
  const items = await database().prepare("SELECT id, at, action, target, detail, ip FROM audit_log WHERE userId = ? ORDER BY at DESC LIMIT ? OFFSET ?")
    .all(id, pageSize, page * pageSize);
  await audit(user, "user.history", person.username);
  return {
    person: { id: person.id, username: person.username, name: person.name, role: person.role, organization: person.organization || "", lastLoginAt: person.lastLoginAt || "" },
    last30: { calls: byKind.call || 0, whatsapp: byKind.whatsapp || 0, emails: byKind.email || 0, notes: byKind.note || 0,
      changes: byKind.change || 0, partnerUpdates: byKind.partner || 0, content: contentDone, signIns, ...leadWork },
    items, total, page, pageSize,
  };
}

export async function startTotp(user) {
  const secret = newTotpSecret();
  await database().prepare("UPDATE users SET totpSecret = ?, totpEnabled = 0 WHERE id = ? AND totpEnabled = 0").run(secret, user.id);
  const row = await database().prepare("SELECT totpEnabled FROM users WHERE id = ?").get(user.id);
  if (Number(row.totpEnabled)) throw new InputError("Two-step login is already on.");
  return { secret, uri: totpUri(secret, user.username) };
}

export async function confirmTotp(user, data) {
  const row = await database().prepare("SELECT totpSecret FROM users WHERE id = ?").get(user.id);
  if (!row?.totpSecret || !verifyTotp(row.totpSecret, data.code)) throw new InputError("That code is not right. Try the newest code.");
  await database().prepare("UPDATE users SET totpEnabled = 1 WHERE id = ?").run(user.id);
  await audit(user, "account.totp_on", user.username);
  return true;
}

export async function disableTotp(user, data) {
  if (!await passwordMatches(user, data.password)) throw new InputError("Your password is not right.");
  await database().prepare("UPDATE users SET totpEnabled = 0, totpSecret = '' WHERE id = ?").run(user.id);
  await audit(user, "account.totp_off", user.username);
  return true;
}
