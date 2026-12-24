// A small made-up Ovira for the case files: an empty test database, one person per role and stand-ins
// for WhatsApp, so nothing reaches the internet, the live site or a real enquiry.
import assert from "node:assert/strict";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

export const ownerPassword = "Owner-" + randomBytes(9).toString("base64url") + "1", staffPassword = "Staff-password-1";
export function testSettings(folder = mkdtempSync(path.join(tmpdir(), "ovira-cases-"))) {
  const salt = randomBytes(16);
  return {
    OVIRA_DB_PATH: path.join(folder, "test.sqlite"), ADMIN_USERNAME: "owner@example.test",
    ADMIN_PASSWORD_HASH: salt.toString("hex") + ":" + scryptSync(ownerPassword, salt, 64).toString("hex"), ADMIN_SESSION_SECRET: randomBytes(32).toString("hex"),
  };
}
for (const name of ["DATABASE_URL", "POSTGRES_URL", "VERCEL", "SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL"]) delete process.env[name];
// Each request below comes from its own address, so the limits per minute do not get in the way.
Object.assign(process.env, testSettings(), process.env.CASES_DATABASE_URL ? { DATABASE_URL: process.env.CASES_DATABASE_URL } : {}, { TRUSTED_CLIENT_IP_HEADER: "x-test-ip" });

const [{ database }, auth, leads, users, app, telephony, messages, recordings, { handlers }, route] = await Promise.all([
  import("../../lib/database.mjs"), import("../../lib/auth.mjs"), import("../../lib/leads.mjs"), import("../../lib/users.mjs"), import("../../lib/staff-app.mjs"),
  import("../../lib/telephony.mjs"), import("../../lib/client-messages.mjs"), import("../../lib/recordings.mjs"), import("../../lib/admin-api.mjs"), import("../../app/api/staff/[resource]/route.js"),
]);
export { database, auth, leads, users, app, telephony, messages, recordings, handlers };

export const sentToMeta = [], sentUrls = [];
globalThis.fetch = async (url, options) => {
  if (!String(url).startsWith("https://graph.facebook.com/")) throw new Error("The tests do not use the internet: " + url);
  sentUrls.push(String(url));
  sentToMeta.push(JSON.parse(options.body));
  return Response.json({ messages: [{ id: "wa-" + randomUUID() }] });
};
// Expected failures are logged by the app; the tests check the answers instead.
console.error = () => {};

export const query = (sql, ...values) => database().prepare(sql).get(...values);
export const all = (sql, ...values) => database().prepare(sql).all(...values);
export const change = (sql, ...values) => database().prepare(sql).run(...values);

export const people = {};
await auth.signIn({ username: "owner@example.test", password: ownerPassword });
people.owner = { id: "owner", username: "owner@example.test", name: "Owner", role: "owner", active: true };
export async function addPerson(username, role, extra = {}) {
  const { id } = await users.createUser(people.owner, { username, name: username[0].toUpperCase() + username.slice(1), role, password: staffPassword, ...extra });
  return people[username] = await person(id);
}
// Read again, so changed switches count.
export const person = async id => auth.publicUser(await query("SELECT * FROM users WHERE id = ?", id), await auth.savedRolePermissions());
await addPerson("manager", "manager");
await addPerson("backend", "backend");
await addPerson("employee", "employee");
await addPerson("yash", "care_executive", { workPhone: "+91 90000 00001" });
await addPerson("ravi", "care_executive", { workPhone: "+91 90000 00002" });
await addPerson("typist", "data_entry");

let next = 0;
// Every made-up client gets a number and address of their own that a leak check can look for.
export async function addClient({ name = "Priya Sharma", to = "", confirm = Boolean(to), ...extra } = {}) {
  const index = ++next, id = randomUUID();
  const phone = "98" + String(70000000 + index), email = "client" + index + "@private.test";
  await leads.newLead({ id, name, phone, email, contact: "Phone", consent: true, address: "Greater Noida", ...extra });
  if (confirm) await leads.deskResult(people.backend, { id, updatedAt: (await row(id)).updatedAt, result: "confirmed", assignedTo: to });
  return { id, phone, email };
}
export const row = id => query("SELECT * FROM leads WHERE id = ?", id);

export const leak = /98\D{0,3}7\d{3}\D?\d{4}|987\d{7}|@private\.test/;
// One device in someone's hand. Talks to the real route the app uses.
export function phone({ web = false, lock = "full" } = {}) {
  const ip = randomUUID();
  const device = { secret: randomBytes(32).toString("base64url"), token: "", lock, answers: [] };
  const about = () => ({ device: device.secret, model: web ? "iPhone (Safari)" : "Test phone", appVersion: web ? "web" : "1.4", lock: device.lock });
  device.ask = async (resource, data = {}, { method = "POST", search = "", token = device.token, bytes, headers = {} } = {}) => {
    const request = new Request("https://ovira.test/api/staff/" + resource + search, {
      method, headers: { "x-test-ip": resource === "login" ? ip : randomUUID(), "Content-Type": bytes ? "application/octet-stream" : "application/json", ...(token ? { Authorization: "Bearer " + token } : {}), ...headers },
      ...(method === "GET" ? {} : { body: bytes || (typeof data === "string" ? data : JSON.stringify(data)) }),
    });
    const response = await route[method](request, { params: Promise.resolve({ resource }) });
    const text = await response.text();
    if (!["dial", "sms-take"].includes(resource)) assert.doesNotMatch(text, leak, resource + " leaked a contact detail");
    const json = JSON.parse(text);
    return { status: response.status, data: json.data, error: json.error || "" };
  };
  device.hello = () => device.ask("device", about(), { token: "" });
  device.approve = async (action = "approve") => {
    const { id } = await query("SELECT id FROM staff_devices ORDER BY createdAt DESC, id LIMIT 1") && await query("SELECT id FROM staff_devices WHERE secretHash = ?", (await hashOf(device.secret)));
    device.id = id;
    return app.changeStaffPhone(people.owner, { id, action });
  };
  device.login = async (username = "yash", password = staffPassword, extra = {}) => {
    const answer = await device.ask("login", { ...about(), username, password, ...extra }, { token: "" });
    if (answer.data?.token) device.token = answer.data.token;
    return answer;
  };
  device.sync = () => device.ask("sync", { lock: device.lock });
  device.client = id => device.ask("client", {}, { method: "GET", search: "?id=" + id });
  device.audio = (kind, id, { part = 0, parts = 1, startedAt = Date.now(), bytes = Buffer.from("sound"), seconds = 5 } = {}) =>
    device.ask("audio", {}, { search: "?" + new URLSearchParams({ kind, id, part, parts, startedAt, seconds }), bytes });
  // Approved, signed in, rules accepted, shift on.
  device.ready = async (username = "yash", { shift = true } = {}) => {
    if (web) await device.login(username); else await device.hello();
    await device.approve();
    assert.equal((await device.login(username)).status, 200);
    await device.ask("policy");
    if (shift) await device.ask("shift", { on: true });
    await device.sync();
    return device;
  };
  return device;
}
async function hashOf(secret) {
  const { createHash } = await import("node:crypto");
  return createHash("sha256").update("ovira-device:" + secret).digest("hex");
}

// Calls an admin action the way the route does, without the web server. Gives the result or the kind of refusal.
export async function panel(user, resource, method = "GET", data = {}) {
  try { return { data: await handlers[resource][method](user, { query: data, ip: "", host: "ovira.test", body: async () => data }) }; }
  catch (error) { return { refused: error.constructor.name, message: error.message }; }
}
