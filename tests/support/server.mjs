// Starts the built site (npm run build) with an empty test database, for tests from the outside.
import { spawn } from "node:child_process";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const ownerPassword = "Owner-pass-12345", staffPassword = "Staff-password-1";
export async function startSite(port) {
  const salt = randomBytes(16), base = "http://127.0.0.1:" + port;
  const env = {
    ...process.env, OVIRA_DB_PATH: path.join(mkdtempSync(path.join(tmpdir(), "ovira-live-")), "test.sqlite"), ADMIN_USERNAME: "owner",
    ADMIN_PASSWORD_HASH: salt.toString("hex") + ":" + scryptSync(ownerPassword, salt, 64).toString("hex"), ADMIN_SESSION_SECRET: randomBytes(32).toString("hex"),
    TRUSTED_CLIENT_IP_HEADER: "x-test-ip", SITE_NOINDEX: "1", NODE_OPTIONS: "--import " + pathToFileURL(path.resolve("tests/support/no-internet.mjs")).href,
  };
  for (const name of ["DATABASE_URL", "POSTGRES_URL", "VERCEL", "SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL"]) delete env[name];
  const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(port)], { env, stdio: "ignore" });
  for (let i = 0; ; i++) {
    try { await fetch(base + "/robots.txt"); break; } catch { if (i > 100) throw new Error("The site did not start. Run npm run build first."); await new Promise(done => setTimeout(done, 200)); }
  }
  // A request from outside. Every one gets its own address unless `ip` says otherwise.
  const ask = async (address, { method = "GET", body, cookie = "", origin = base, ip = randomUUID(), headers = {}, token = "" } = {}) => {
    const response = await fetch(base + address, {
      method, redirect: "manual",
      headers: { "x-test-ip": ip, ...(origin && method !== "GET" ? { Origin: origin } : {}), ...(cookie ? { Cookie: cookie } : {}), ...(token ? { Authorization: "Bearer " + token } : {}), ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...headers },
      ...(body === undefined ? {} : { body: typeof body === "string" || body instanceof Uint8Array ? body : JSON.stringify(body) }),
    });
    const text = await response.text();
    let json = {};
    try { json = JSON.parse(text); } catch {}
    return { status: response.status, text, headers: response.headers, data: json?.data, error: json?.error };
  };
  const signIn = async (username, password = staffPassword) => (await ask("/api/admin/session", { method: "POST", body: { username, password } })).headers.get("set-cookie")?.split(";")[0] || "";
  const form = (extra = {}, options = {}) => ask("/api/appointments", { method: "POST", body: { id: randomUUID(), name: "Priya Sharma", phone: "9870000001", email: "priya@private.test", contact: "Phone", address: "Greater Noida", consent: true, ...extra }, ...options });
  const cookies = { owner: await signIn("owner", ownerPassword) };
  const admin = async (method, resource, body, who = "owner") => {
    const answer = await ask("/api/admin/" + resource, { method, body, cookie: cookies[who] });
    if (answer.status >= 400) throw new Error(method + " " + resource + ": " + answer.error);
    return answer.data;
  };
  const people = {};
  for (const [username, role, workPhone] of [["manager", "manager"], ["backend", "backend"], ["employee", "employee"], ["typist", "data_entry"], ["yash", "care_executive", "+91 90000 00001"], ["ravi", "care_executive", "+91 90000 00002"]]) {
    people[username] = await admin("POST", "users", { username, name: username[0].toUpperCase() + username.slice(1), role, password: staffPassword, ...(workPhone ? { workPhone } : {}) });
    if (role !== "care_executive") cookies[username] = await signIn(username);
  }
  return { base, ask, admin, form, signIn, cookies, people, stop: () => server.kill() };
}
