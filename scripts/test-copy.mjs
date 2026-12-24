// Opens a test copy of the finished site: made-up people and clients, its own empty database, and no
// way to reach the internet, so it cannot touch the live site or message anyone.
//   npm run test:copy          http://localhost:3000, or: npm run test:copy -- 3005
//   npm run test:copy -- 3000 wifi   also for a tablet on the same Wi-Fi, with the test app at /ovira-work-test.apk
// The first start builds the site, fills the database (.data/test-copy.sqlite) and prints the sign-ins. Delete that file to start again.
import { spawn, spawnSync } from "node:child_process";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { networkInterfaces } from "node:os";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";

const port = Number(process.argv[2]) || 3000, base = "http://localhost:" + port, password = "Ovira-test-2026";
const wifi = process.argv[3] === "wifi" ? Object.values(networkInterfaces()).flat().filter(item => item.family === "IPv4" && !item.internal).map(item => item.address) : [];
const folder = path.resolve(".data"), file = path.join(folder, "test-copy.sqlite"), secretFile = path.join(folder, "test-copy.key");
mkdirSync(folder, { recursive: true });
const fresh = !existsSync(file);
if (!existsSync(secretFile)) writeFileSync(secretFile, randomBytes(32).toString("hex"));
const salt = randomBytes(16);
// Empty values win over anything in .env.local, so a real setting there is never used.
const off = Object.fromEntries([...(existsSync(".env.local") ? readFileSync(".env.local", "utf8").matchAll(/^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=/gm) : [])].map(([, name]) => [name, ""]));
// "preview" also keeps Google's tags and the live images out of it.
const env = {
  ...process.env, ...off, VERCEL_ENV: "preview", DATABASE_URL: "", POSTGRES_URL: "", VERCEL: "", SUPABASE_URL: "", NEXT_PUBLIC_SUPABASE_URL: "", OVIRA_DB_PATH: file, SITE_NOINDEX: "1",
  ADMIN_USERNAME: "owner", ADMIN_PASSWORD_HASH: salt.toString("hex") + ":" + scryptSync(password, salt, 64).toString("hex"), ADMIN_SESSION_SECRET: readFileSync(secretFile, "utf8"), TRUSTED_CLIENT_IP_HEADER: "x-test-ip",
};
try { await fetch(base); console.error("Something already runs on port " + port + ". Close it first, or choose another port."); process.exit(1); } catch {}
const next = "node_modules/next/dist/bin/next", marker = path.join(".next", "test-copy");
if (!existsSync(marker)) {
  if (spawnSync(process.execPath, [next, "build"], { env, stdio: "inherit" }).status) process.exit(1);
  writeFileSync(marker, "");
}
env.NODE_OPTIONS = "--import " + pathToFileURL(path.resolve("tests/support/no-internet.mjs")).href;
if (!fresh) {
  // The first test copies used numbers that could belong to someone.
  const old = new DatabaseSync(file);
  old.exec("UPDATE leads SET phone = '+44 7700 90010' || SUBSTR(phone, -1), phoneKey = '770090010' || SUBSTR(phone, -1) WHERE phone LIKE '900000010_'");
  old.close();
}
const server = spawn(process.execPath, [next, "start", "-H", wifi.length ? "0.0.0.0" : "127.0.0.1", "-p", String(port)], { env, stdio: "inherit" });
server.on("exit", code => process.exit(code ?? 0));
for (let i = 0; i < 150; i++) { try { await fetch(base + "/robots.txt"); break; } catch { await new Promise(done => setTimeout(done, 200)); } }

let cookie = "";
const ask = async (address, method, body) => {
  const answer = await fetch(base + address, { method, headers: { Origin: base, Cookie: cookie, "Content-Type": "application/json", "x-test-ip": randomUUID() }, ...(body ? { body: JSON.stringify(body) } : {}) });
  if (!answer.ok) throw new Error(address + ": " + (await answer.json()).error);
  return answer;
};
cookie = (await ask("/api/admin/session", "POST", { username: "owner", password })).headers.get("set-cookie").split(";")[0];
if (fresh) {
  for (const [username, name, role, workPhone] of [["backend", "Meera (test)", "backend"], ["manager", "Kabir (test)", "manager"], ["yash", "Yash (test)", "care_executive", "+91 90000 00001"], ["ravi", "Ravi (test)", "care_executive", "+91 90000 00002"]])
    await ask("/api/admin/users", "POST", { username, name, role, password, ...(workPhone ? { workPhone } : {}) });
  // Numbers set aside for films and television in Britain: they belong to nobody, also when a tablet with a SIM is tested.
  for (const [i, [name, address, message]] of [["Priya Sharma (test)", "Greater Noida", "Please call after 5 pm."], ["Amit Verma (test)", "Delhi", "We would like to visit next week."], ["Neha Gupta (test)", "Ghaziabad", "I have a question about the first visit."]].entries())
    await ask("/api/appointments", "POST", { id: randomUUID(), name, phone: "+44 7700 90010" + i, email: "client" + i + "@example.test", contact: "Phone", address, message, consent: true });
}
// Pretend WhatsApp: everyone writes from a made-up number of their own, and nothing leaves this computer.
if (!(await (await ask("/api/admin/telephony", "GET")).json()).data.whatsappReady) {
  await ask("/api/admin/telephony", "PATCH", { whatsapp: { displayNumber: "+91 90000 00009", phoneNumberId: "100000009", accessToken: "pretend", appSecret: "pretend", templateName: "hello" } });
  const people = (await (await ask("/api/admin/users", "GET")).json()).data;
  for (const [i, username] of ["yash", "ravi", "manager", "backend"].entries()) {
    const person = people.find(item => item.username === username);
    if (person && !person.waNumberId) await ask("/api/admin/users", "PATCH", { id: person.id, waNumber: "+91 90000 0000" + (i + 1), waNumberId: "10000000" + (i + 1), ...(person.mailAddress ? {} : { mailAddress: username + "@ovira.test" }) });
  }
}
console.log(`
Test copy, not the live site:
  Website         ${base}
  Admin portal    ${base}/admin   owner, manager
  Staff portal    ${base}/staff   backend
  Ovira Work      ${base}/work    yash, ravi (approve the device in the admin portal under Staff phones)
  Password for all: ${password}
${wifi.map(address => "  App for a tablet on this Wi-Fi: http://" + address + ":" + port + "/ovira-work-test.apk\n").join("")}`);
