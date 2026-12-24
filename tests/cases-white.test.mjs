// White box cases, smallest first: the rules inside the code, one input at a time.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { hideContacts, refuseContacts } from "../lib/privacy.mjs";
import { maskPhone, permissions, portalFor, resolvePermissions, handlesEnquiries, rolePermissionsFrom, can } from "../lib/roles.mjs";
import { toE164, tokenMatches } from "../lib/telephony.mjs";
import { cleanAdClick, parseCsv, phoneValid } from "../lib/leads.mjs";
import { newReferralId, phoneKey } from "../lib/database.mjs";
import { istDay, istDayStart, istInputToIso, isoToIstInput } from "../lib/content.mjs";
import { passwordProblem } from "../lib/auth.mjs";

const cases = (title, list, run) => describe(title, () => { for (const [name, ...values] of list) test(String(name) || "(empty)", () => run(name, ...values)); });

cases("a phone number is hidden however it is written", [
  "9876543210", "98765 43210", "98765-43210", "98765.43210", "987 654 3210", "9 8 7 6 5 4 3 2 1 0", "+919876543210", "+91 98765 43210", "+91-98765-43210", "0091 98765 43210",
  "(+91) 9876543210", "(98765) 43210", "098765 43210", "91 9876 543 210", "98-76-54-32-10", "98/76/54/32/10", "98_76_54_32_10", "9,8,7,6,5,4,3,2,1,0", "९८७६५४३२१०", "९८७६५ ४३२१०",
  "９８７６５４３２１０", "＋91 98765 43210", "call98765 43210now", "my no.9876543210.", "9876543210/9876543211", "tel:9876543210", "wa.me/919876543210", "+44 7911 123456", "+1 (212) 555-0123", "98765\n43210",
  "98765\t43210", "98765 - 43210", "98765...43210", "98765*43210", "1800 123 4567", "9876543210 is mine", "a9876543210b", "98765\u00a043210", "98765\u201143210", "98765\u201343210", "98765\u200b43210", "98765 | 43210", "98765~43210", "98765:43210", "98765=43210", "9️⃣8️⃣7️⃣6️⃣5️⃣4️⃣3️⃣2️⃣1️⃣0️⃣", "٩٨٧٦٥٤٣٢١٠", "98765 432 10",
].map(text => [text]), text => {
  const left = hideContacts(text).replace(/\P{Nd}/gu, "");
  assert.ok(left.length < 8, "still readable: " + hideContacts(text));
});

cases("an email address is hidden however it is written", [
  "priya@example.com", "Priya.Sharma@Example.COM", "priya+ovira@example.co.in", "<priya@example.com>", "mailto:priya@example.com", "priya @ example.com", "priya(at)example.com", "priya[at]example.com",
  "priya (at) example.com", "priya@example.com,ravi@example.com", "\"priya\"@example.com", "priya_1@mail.example.org", "प्रिया@example.com", "write to priya@example.com today", "priya@sub.example.com", "PRIYA(AT)EXAMPLE.COM", "priya@example.com.", "priya＠example.com", "priya at example dot com", "priya@gmail . com",
].map(text => [text]), text => assert.doesNotMatch(hideContacts(text), /(?:@|＠|\bat\b)\s?(?:gmail|(?:\w+\.)?example)/i));

cases("ordinary text stays as it is", [
  "", "Please call after 5 pm.", "Rs 1,50,000", "Rs 12,50,000 for 2 cycles", "2026-12-24 11:30", "24-12-2026 11:30", "24/12/2026 11:30", "24/12/2026", "Room 402, 3rd floor", "PIN 201310", "OV-27PWRP",
  "5 to 7 pm", "10:30-11:30", "Age 34, married 6 years", "Sector 150, Noida 201310", "@home", "me @ home", "50% off", "AMH 1.2 and FSH 7.8", "नमस्ते", "12345", "1234567", "9:00, 10:00 or 11:00",
].map(text => [text]), text => assert.equal(hideContacts(text), text));

cases("odd values do not break hiding", [["null", null, ""], ["undefined", undefined, ""], ["a number", 9876543210, "[number hidden]"], ["zero", 0, "0"], ["a very long text", "a ".repeat(50000), "a ".repeat(50000)]],
  (_name, value, expected) => assert.equal(hideContacts(value), expected));
test("hiding stays quick on hostile text", () => {
  const started = Date.now();
  for (const text of ["1".repeat(20000), "1 ".repeat(20000), "a@".repeat(20000), "+(".repeat(20000), "a".repeat(40000) + "@", "1-1-1-1-1-1-1-1-1x".repeat(3000)]) hideContacts(text);
  assert.ok(Date.now() - started < 1500, Date.now() - started + " ms");
});

const field = { role: "care_executive", active: true, permissions: ["leads.viewAssigned"] }, office = { role: "backend", active: true, permissions: ["leads.seePhone"] };
cases("an executive cannot send contact details", [["98765 43210"], ["me@example.com"], ["my number is 9 8 7 6 5 4 3 2 1 0"]], text => assert.throws(() => refuseContacts(field, text), /cannot be sent/));
cases("but can write about times and prices", [["See you at 11:30"], ["It costs Rs 1,50,000"], ["2026-12-24 11:30"]], text => assert.doesNotThrow(() => refuseContacts(field, text)));
test("the office may write a number", () => assert.doesNotThrow(() => refuseContacts(office, "98765 43210")));

cases("a masked number cannot be dialled", [["9876543210", "+91 98XXX XX210"], ["+91 98765 43210", "+91 98XXX XX210"], ["919876543210", "+91 98XXX XX210"], ["+1 212 555 0123", "+1 21XXX XX123"], ["", ""], [null, ""], ["12345", "XXXXX"], ["123456", "12XXX XX456"]],
  (value, expected) => { const masked = maskPhone(value); assert.equal(masked, expected); });

cases("numbers become international", [["9876543210", "+919876543210"], ["09876543210", "+919876543210"], ["+91 98765-43210", "+919876543210"], ["919876543210", "+919876543210"], ["+447911123456", "+447911123456"],
  ["12345", ""], ["", ""], [null, ""], ["abc", ""], ["1234567890123456", ""]], (value, expected) => assert.equal(toE164(value), expected));

cases("the form accepts real numbers", ["9876543210", "+91 98765 43210", "098765-43210", "(0120) 456 7890", "+44 7911 123456"].map(value => [value]), value => assert.equal(phoneValid(value), true));
cases("the form refuses anything else", ["", "12345", "98765abc10", "9876543210; DROP", "1234567890123456", "+", "++919876543210", "९८७६५४३२१०", "98765\n43210"].map(value => [value]), value => assert.equal(phoneValid(value), false));
cases("one person is recognised by any way of writing their number", ["9876543210", "+919876543210", "09876543210", "98765 43210", "0091-98765-43210"].map(value => [value]), value => assert.equal(phoneKey(value), "9876543210"));

cases("CSV files are read correctly", [
  ["a,b", [["a", "b"]]], ["a,b\nc,d", [["a", "b"], ["c", "d"]]], ["a,b\r\nc,d\r\n", [["a", "b"], ["c", "d"]]], ["\"a,b\",c", [["a,b", "c"]]], ["\"a\"\"b\"", [["a\"b"]]], ["\"a\nb\",c", [["a\nb", "c"]]],
  ["", []], ["\n\n", []], ["a,,c", [["a", "", "c"]]], ["a\rb", [["a"], ["b"]]], ["\"open", [["open"]]], [" , ", []],
], (text, expected) => assert.deepEqual(parseCsv(text), expected));

cases("times are India times", [["2026-12-24T11:30", "2026-12-24T06:00:00.000Z"], ["2026-01-01T00:00", "2025-12-31T18:30:00.000Z"], ["2028-02-29T10:00", "2028-02-29T04:30:00.000Z"], ["", ""], ["tomorrow", null], ["2026-13-01T10:00", null], ["2026-12-24", null], ["2026-12-24T25:00", null], ["2026-02-30T10:00", null]],
  (value, expected) => assert.equal(istInputToIso(value), expected));
test("a time survives being saved and shown again", () => assert.equal(isoToIstInput(istInputToIso("2026-12-24T23:59")), "2026-12-24T23:59"));
test("the India day changes at 18:30 UTC", () => { assert.equal(istDay("2026-12-23T18:29:59Z"), "2026-12-23"); assert.equal(istDay("2026-12-23T18:30:00Z"), "2026-12-24"); });
test("the India day starts at 18:30 UTC the day before", () => assert.equal(istDayStart("2026-12-24"), "2026-12-23T18:30:00.000Z"));

cases("ad click IDs are checked", [["good", "gclid", "A".repeat(20), true], ["wrong type", "fbclid", "A".repeat(20), false], ["too short", "gclid", "abc", false], ["too long", "gclid", "A".repeat(201), false], ["script", "gclid", "<script>alert(1)</script>", false], ["not text", "gclid", 12345678901, false]],
  (_name, adClickType, adClickId, good) => assert.equal(Boolean(cleanAdClick({ adClickType, adClickId }).adClickId), good));

cases("passwords", [["short1", false], ["onlyletters", false], ["1234567890", false], ["", false], ["Good-pass-1", true], ["x1".repeat(100), true], ["x1".repeat(101), false], ["पासवर्ड1234", false]], (value, good) => assert.equal(!passwordProblem(value), good));
test("a password that is not text is refused", () => assert.ok(passwordProblem(undefined) && passwordProblem(1234567890) && passwordProblem({})));

test("10,000 reference numbers have the right form and hardly repeat", () => {
  const made = Array.from({ length: 10000 }, newReferralId);
  assert.ok(made.every(id => /^OV-[A-HJ-NP-Z2-9]{6}$/.test(id)));
  assert.ok(new Set(made).size > 9990);
});

cases("each role opens its own app", [["owner", "/admin"], ["manager", "/admin"], ["backend", "/staff"], ["employee", "/staff"], ["data_entry", "/staff"], ["partner", "/staff"], ["care_executive", "/work"]], (role, expected) => assert.equal(portalFor({ role }), expected));

// Written out by hand, so a changed default is noticed here.
const sensitive = {
  manager: ["mail.send", "leads.viewAll", "leads.assign", "leads.seePhone", "leads.seeEmail", "leads.import", "calls.recordingsAll", "whatsapp.readAll", "reports.view"],
  backend: ["mail.send", "leads.viewAll", "leads.assign", "leads.seePhone", "leads.seeEmail", "whatsapp.readAll"],
  employee: ["mail.send", "leads.seePhone", "leads.seeEmail"], care_executive: ["app.only", "sms.send", "mail.send"], data_entry: [], partner: ["leads.seeEmail"],
};
const watched = ["leads.viewAll", "leads.assign", "leads.export", "leads.delete", "leads.seePhone", "leads.seeEmail", "leads.import", "calls.recordingsOwn", "calls.recordingsAll", "calls.recordingsDelete",
  "whatsapp.readAll", "users.manage", "audit.view", "settings.manage", "app.only", "sms.send", "mail.send", "reports.view"];
cases("what each role may do from the start", Object.entries(sensitive), (role, allowed) => assert.deepEqual(resolvePermissions(role).filter(key => watched.includes(key)).sort(), [...allowed].sort()));

describe("switches", () => {
  test("nothing can take a permission from the owner", () => assert.ok(resolvePermissions("owner", { owner: [] }, Object.fromEntries(permissions.map(key => [key, "deny"]))).includes("users.manage")));
  test("a personal no beats the role's yes", () => assert.ok(!resolvePermissions("backend", {}, { "leads.seePhone": "deny" }).includes("leads.seePhone")));
  test("a personal yes beats the role's no", () => assert.ok(resolvePermissions("employee", {}, { "leads.viewAll": "allow" }).includes("leads.viewAll")));
  test("an unknown switch changes nothing", () => assert.deepEqual(resolvePermissions("backend", {}, { everything: "allow", __proto__: "allow" }), resolvePermissions("backend")));
  test("an unknown effect changes nothing", () => assert.deepEqual(resolvePermissions("backend", {}, { "leads.export": "yes" }), resolvePermissions("backend")));
  test("an unknown role may do nothing", () => assert.deepEqual(resolvePermissions("visitor"), []));
  test("an account that is off may do nothing", () => assert.ok(!can({ role: "owner", active: false }, "leads.viewAll")));
  test("nobody may do nothing", () => assert.ok(!can(null, "leads.viewAll")));
  test("switches that came later keep their default", () => assert.ok(rolePermissionsFrom("care_executive", { care_executive: ["leads.viewAssigned"] }).includes("app.only")));
  test("a care executive never handles new enquiries", () => assert.equal(handlesEnquiries(field), false));
  test("secrets are compared safely", () => { assert.ok(tokenMatches("abc", "abc")); assert.ok(!tokenMatches("abc", "abd")); assert.ok(!tokenMatches("", "")); assert.ok(!tokenMatches(undefined, undefined)); });
});
