// Tests for the paths a real visitor or staff member depends on: sign-in, request checks and the
// enquiry form. Run with `npm test`. They use a throwaway SQLite file and a generated test login,
// never real data or real credentials.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const folder = mkdtempSync(path.join(tmpdir(), "ovira-test-"));
const password = randomBytes(12).toString("base64url");
const salt = randomBytes(16);
process.env.OVIRA_DB_PATH = path.join(folder, "test.sqlite");
process.env.ADMIN_USERNAME = "test-admin@example.test";
process.env.ADMIN_PASSWORD_HASH = salt.toString("hex") + ":" + scryptSync(password, salt, 64).toString("hex");
process.env.ADMIN_SESSION_SECRET = randomBytes(32).toString("hex");
delete process.env.DATABASE_URL;
delete process.env.POSTGRES_URL;

const auth = await import("../lib/auth.mjs");
const http = await import("../lib/http.mjs");
const store = await import("../lib/store.mjs");

// Windows keeps the SQLite file locked until the process exits, so cleanup is best effort.
after(() => { try { rmSync(folder, { recursive: true, force: true }); } catch {} });

describe("staff sign-in", () => {
  test("accepts the right login and rejects wrong ones", async () => {
    assert.equal(await auth.credentialsMatch("test-admin@example.test", password), true);
    assert.equal(await auth.credentialsMatch("TEST-ADMIN@example.test ", password), true);
    assert.equal(await auth.credentialsMatch("test-admin@example.test", password + "x"), false);
    assert.equal(await auth.credentialsMatch("someone@example.test", password), false);
    assert.equal(await auth.credentialsMatch("test-admin@example.test", { toString: () => password }), false);
  });

  test("sessions are signed, expire and cannot be forged", () => {
    const token = auth.createSession();
    assert.equal(auth.validSession(token), true);
    const [expires, version, signature] = token.split(".");
    assert.equal(auth.validSession([Number(expires) + 9999, version, signature].join(".")), false);
    assert.equal(auth.validSession([expires, version, "0".repeat(64)].join(".")), false);
    assert.equal(auth.validSession(""), false);
    assert.equal(auth.validSession(undefined), false);
    const expired = String(Math.floor(Date.now() / 1000) - 1);
    assert.equal(auth.validSession([expired, version, signature].join(".")), false);
  });
});

describe("request checks", () => {
  const request = (headers, body = "{}") => new Request("https://www.ovirascience.com/api/appointments", {
    method: "POST", headers: { host: "www.ovirascience.com", "content-type": "application/json", ...headers }, body,
  });

  test("only same-site origins may write", () => {
    assert.equal(http.rejectOrigin(request({ origin: "https://www.ovirascience.com" })), false);
    assert.equal(http.rejectOrigin(request({ origin: "https://evil.example" })), true);
    assert.equal(http.rejectOrigin(request({})), true);
  });

  test("request bodies are size-limited and must be JSON objects", async () => {
    await assert.rejects(http.body(request({}, "x".repeat(100)), 50), /too large/);
    await assert.rejects(http.body(request({}, "[1,2]")), /invalid/);
    await assert.rejects(http.body(request({}, "{oops")), /invalid/);
    await assert.rejects(http.body(request({ "content-type": "text/plain" })), /JSON/);
    assert.deepEqual(await http.body(request({}, '{"a":1}')), { a: 1 });
  });
});

describe("enquiry form", () => {
  const valid = () => ({ id: randomUUID(), name: "Test Visitor", phone: "+91 90000 00000", contact: "Phone", consent: true });

  before(() => assert.equal(store.hasAppointmentStorage(), true));

  test("saves a valid enquiry once, even if sent twice", async () => {
    const lead = valid();
    await store.newLead(lead);
    await store.newLead(lead);
    const leads = (await store.adminLeads()).filter(row => row.id === lead.id);
    assert.equal(leads.length, 1);
    assert.equal(leads[0].status, "New");
  });

  test("rejects bad input with a clear message", async () => {
    await assert.rejects(store.newLead({ ...valid(), phone: "abc" }), /phone/);
    await assert.rejects(store.newLead({ ...valid(), consent: false }), /agree/);
    await assert.rejects(store.newLead({ ...valid(), contact: "Email" }), /email/);
    await assert.rejects(store.newLead({ ...valid(), id: "not-a-uuid" }), /request ID/);
    await assert.rejects(store.newLead({ ...valid(), preferredDate: "2026-02-31" }), /date/);
    await assert.rejects(store.newLead({ ...valid(), name: "x".repeat(500) }), store.InputError);
  });

  test("silently drops spam-bot submissions (honeypot)", async () => {
    const lead = { ...valid(), website: "spam.example" };
    await store.newLead(lead);
    assert.equal((await store.adminLeads()).some(row => row.id === lead.id), false);
  });

  test("staff updates need the current version, so two people cannot overwrite each other", async () => {
    const lead = valid();
    await store.newLead(lead);
    const saved = (await store.adminLeads()).find(row => row.id === lead.id);
    await assert.rejects(store.saveLead({ id: lead.id, status: "Contacted" }), store.InputError);
    await assert.rejects(store.saveLead({ id: lead.id, status: "Contacted", updatedAt: "2000-01-01" }), /changed/);
    assert.equal(await store.saveLead({ id: lead.id, status: "Contacted", notes: "", updatedAt: saved.updatedAt }), true);
  });
});
