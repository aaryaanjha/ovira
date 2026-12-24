// The screens of the three apps in a real browser, at phone, tablet and computer size, with test data.
// The company phone's own code is replaced by a stand-in here. Needs npm run build first.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";
import { ownerPassword, staffPassword, startSite } from "../support/server.mjs";

const sizes = { phone: { width: 360, height: 740 }, tablet: { width: 820, height: 1180 }, computer: { width: 1366, height: 768 } };
const problems = [];
let site, browser;
before(async () => {
  site = await startSite(3302);
  for (const [i, name] of ["Priya Sharma", "Amit Verma", "A-very-long-name-without-any-space-that-has-to-wrap-somewhere-Krishnamurthy", "<b>Bold</b> & Co"].entries()) await site.form({ name, phone: "987000001" + i, message: "Call 98700 00019 please" });
  const chrome = "/opt/pw-browsers/chromium";
  browser = await chromium.launch(existsSync(chrome) ? { executablePath: chrome } : {});
});
after(async () => { await browser?.close(); site?.stop(); });

async function page(size, cookie = "") {
  const context = await browser.newContext({ viewport: sizes[size], extraHTTPHeaders: { "x-test-ip": randomUUID() } });
  if (cookie) await context.addCookies([{ name: cookie.split("=")[0], value: cookie.slice(cookie.indexOf("=") + 1), url: site.base }]);
  const view = await context.newPage();
  view.setDefaultTimeout(8000);
  view.on("pageerror", error => problems.push(error.message));
  view.on("console", message => { if (message.type() === "error" && !/40[13]/.test(message.text())) problems.push(message.text()); });
  return view;
}
// Nothing sticks out sideways, every field has a label and every button a name.
async function sound(view) {
  const found = await view.evaluate(() => {
    const shown = node => node.checkVisibility() && node.getBoundingClientRect().width > 0;
    const name = node => (node.getAttribute("aria-label") || node.innerText || node.title || "").trim() || (node.getAttribute("aria-labelledby") ? "x" : "");
    return {
      wide: document.documentElement.scrollWidth - innerWidth,
      fields: [...document.querySelectorAll("input:not([type=hidden]), select, textarea")].filter(node => shown(node) && !node.labels?.length && !node.getAttribute("aria-label")).map(node => node.name || node.outerHTML.slice(0, 80)),
      buttons: [...document.querySelectorAll("button, a[href]")].filter(node => shown(node) && !name(node) && !node.querySelector("img[alt]:not([alt=''])")).map(node => node.outerHTML.slice(0, 80)),
    };
  });
  assert.ok(found.wide <= 1, "sticks out by " + found.wide + " px");
  assert.deepEqual(found.fields, []);
  assert.deepEqual(found.buttons, []);
}

describe("sign-in screens", () => {
  for (const size of Object.keys(sizes)) for (const address of ["/admin", "/staff", "/work", "/admin/app"]) test(address + " on a " + size, async () => { const view = await page(size); await view.goto(site.base + address); if (address !== "/admin/app") await view.waitForSelector("[name=username]"); await sound(view); await view.context().close(); });
  test("a wrong password says so and keeps the name", async () => { const view = await page("phone"); await view.goto(site.base + "/staff"); await view.fill("[name=username]", "backend"); await view.fill("[name=password]", "Wrong-pass-1"); await view.click("button[type=submit]"); await view.waitForSelector("[role=alert]"); assert.equal(await view.inputValue("[name=username]"), "backend"); await view.context().close(); });
  test("the owner signs in with the keyboard only", async () => { const view = await page("computer"); await view.goto(site.base + "/admin"); await view.focus("[name=username]"); await view.keyboard.type("owner"); await view.keyboard.press("Tab"); await view.keyboard.type(ownerPassword); await view.keyboard.press("Enter"); await view.waitForSelector("h1:has-text('New enquiries')"); await view.context().close(); });
  test("the backend team at the admin address is sent to the staff portal", async () => { const view = await page("computer", site.cookies.backend); await view.goto(site.base + "/admin"); await view.waitForURL("**/staff"); await view.context().close(); });
});

describe("every page of the portals", () => {
  for (const [who, address] of [["owner", "/admin"], ["manager", "/admin"], ["backend", "/staff"], ["employee", "/staff"], ["typist", "/staff"]]) for (const size of ["phone", "computer"]) {
    test(who + " on a " + size, async () => {
      const view = await page(size, site.cookies[who]);
      await view.goto(site.base + address);
      await view.waitForSelector("nav button", { state: "attached" });
      const names = await view.$$eval("nav button", nodes => nodes.map(node => node.textContent.trim()).filter(Boolean));
      assert.ok(names.length > 1, "no menu");
      for (const [index, label] of names.entries()) {
        await view.$$eval("nav button", (nodes, at) => nodes.filter(node => node.textContent.trim())[at].click(), index);
        await view.waitForTimeout(250);
        await view.waitForFunction(() => !/^Loading/m.test(document.querySelector("main")?.innerText || ""));
        try { await sound(view); } catch (error) { error.message = label + ": " + error.message; throw error; }
        assert.doesNotMatch(await view.innerText("body"), /could not be loaded|undefined|\[object Object\]|NaN/, label);
      }
      await view.context().close();
    });
  }
});

describe("the office gives a client to an executive", () => {
  for (const [size, name] of [["phone", "Amit Verma"], ["computer", "A-very-long-name"]]) test("on a " + size, async () => {
    const view = await page(size, site.cookies.backend); await view.goto(site.base + "/staff"); await view.click(".desk-row:has-text('" + name + "')"); await view.waitForSelector("text=How did the call go"); await sound(view);
    await view.click(".desk-result:has-text('Confirmed')"); await view.click(".desk-choice:has-text('Yash')"); await sound(view); await view.dblclick("button:has-text('Confirm and assign')"); await view.waitForSelector("text=is now with Yash"); await view.context().close();
  });
  test("a client's code is shown as text", async () => { const view = await page("computer", site.cookies.backend); await view.goto(site.base + "/staff"); await view.waitForSelector("text=<b>Bold</b> & Co"); await view.context().close(); });
});

describe("the company phone's screens", () => {
  let view, hand;
  const press = text => view.click("button:has-text('" + text + "')");
  before(async () => {
    hand = { token: "", device: randomBytes(32).toString("base64url"), mic: "off", emergency: [] };
    const ask = async (method, resource, body = {}) => { const answer = await site.ask("/api/staff/" + resource, { method, token: hand.token, ...(method === "POST" ? { body } : {}) }); if (answer.status === 401) hand.token = ""; return [answer.status, answer.text]; };
    const about = () => ({ device: hand.device, model: "Test phone", appVersion: "1.4", lock: "full" });
    hand.ask = ask;
    view = await page("phone");
    await view.exposeFunction("_sync", () => ask("POST", hand.token ? "sync" : "device", about()));
    await view.exposeFunction("_login", async (username, password, code) => { const [status, text] = await ask("POST", "login", { ...about(), username, password, code }); if (status !== 200) return [status, text]; hand.token = JSON.parse(text).data.token; return [200, "{}", true]; });
    await view.exposeFunction("_send", async (method, resource, search, body) => { const data = JSON.parse(body); if (resource === "mic") hand.mic = /pause|no/.test(data.action) ? "paused" : "on"; return [...await ask(method, resource + (search ? "?id=" + search : ""), data), hand.mic]; });
    await view.exposeFunction("_emergency", number => { hand.emergency.push(number); });
    await view.addInitScript(() => {
      let signedIn = false, mic = "off";
      const back = (id, work) => work.then(([status, text]) => { if (status === 401) signedIn = false; window.phoneReply(id, status, text); });
      window.Phone = { state: () => JSON.stringify({ signedIn, phoneApp: true, calls: true, lock: "full", mic }), setup() {}, sync: id => back(id, window._sync()),
        login: (id, u, p, c) => back(id, window._login(u, p, c).then(answer => { if (answer[2]) signedIn = true; return answer; })), send: (id, m, r, q, b) => back(id, window._send(m, r, q, b).then(answer => { mic = answer[2]; return answer; })),
        emergency: number => { if (!["112", "100", "101", "102"].includes(number)) return "Only emergency numbers can be dialled here."; window._emergency(number); return ""; } };
    });
    await view.goto(pathToFileURL(path.resolve("android/ovira-work/app/src/main/assets/app.html")).href);
  });
  const step = (name, run) => test(name, async () => { await run(); assert.ok(await view.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "sticks out"); const text = await view.content(); assert.doesNotMatch(text, /98700|private\.test/); });
  step("waits for the owner", () => view.waitForSelector("text=Waiting for approval"));
  step("SOS works before anyone signs in", async () => { await press("SOS"); await press("112"); assert.deepEqual(hand.emergency, ["112"]); });
  step("the SOS keypad calls nobody else", async () => { for (const key of "98765") await view.click(".keys button:text-is('" + key + "')"); await view.click("button.main.red"); await view.waitForSelector("text=Only emergency numbers"); assert.deepEqual(hand.emergency, ["112"]); await view.click("[aria-label=Back]"); });
  step("sign in after approval", async () => { const { devices } = await site.admin("GET", "staff-phones"); await site.admin("POST", "staff-phones", { id: devices[0].id, action: "approve" }); await press("Check again"); await view.fill("[name=username]", "yash"); await view.fill("[name=password]", staffPassword); await press("Sign in"); await view.waitForSelector("text=Phone rules"); });
  step("accept the rules and start", async () => { await press("I have read this"); await press("Start shift"); await view.waitForSelector("text=NEW CLIENT"); });
  step("a very long name fits", async () => { await press("Open"); await view.waitForSelector("h2:has-text('History')"); });
  step("the back key goes home", async () => { await view.evaluate(() => window.fromPhone("back", "")); await view.waitForSelector("text=All clients"); });
  step("the second new client is announced too, once", async () => { if (await view.locator(".alarm").count()) await press("Open"); else await view.click(".client >> nth=0"); await view.waitForSelector("h2:has-text('History')"); await view.evaluate(() => window.fromPhone("resumed", "")); await view.waitForTimeout(400); assert.equal(await view.locator(".alarm").count(), 0); });
  step("SMS: a pressed Send twice makes one message", async () => { await view.click(".actions button:has-text('SMS')"); await view.fill("#compose", "Hello once"); await view.dblclick(".composer button"); await view.waitForSelector(".bubble:has-text('Hello once')"); assert.equal(await view.locator(".bubble:has-text('Hello once')").count(), 1); });
  step("SMS: a number is refused and the text stays", async () => { await view.fill("#compose", "ring 98765 43210"); await view.click(".composer button"); await view.waitForSelector("[role=alert]"); assert.equal(await view.inputValue("#compose"), "ring 98765 43210"); await view.fill("#compose", ""); });
  step("SMS: code stays text", async () => { await view.fill("#compose", "<img src=x onerror=alert(1)>"); await view.click(".composer button"); await view.waitForSelector(".bubble:has-text('<img src=x')"); assert.equal(await view.locator("main img").count(), 0); });
  step("SMS: a very long word does not break the screen", async () => { await view.fill("#compose", "x".repeat(300)); await view.click(".composer button"); await view.waitForSelector(".bubble:has-text('xxxxxxxxxx')"); await view.click("[aria-label=Back]"); });
  step("recording is asked first, and no is possible", async () => { await site.admin("PATCH", "recordings", { calls: true, shift: true, confirmed: true }); await view.evaluate(() => window.fromPhone("resumed", "")); await press("No, continue without recording"); assert.equal(await view.locator("#mic").count(), 0); });
  step("a yes shows the red bar, with no pause or stop button", async () => { await view.click("[aria-label=Back]"); await press("Read about recording"); await press("I agree to be recorded"); await view.waitForSelector("#mic.mic"); assert.equal(await view.locator("#mic button").count(), 0); assert.equal(await view.locator("button:has-text('Stop agreeing')").count(), 0); });
  step("the red bar is there on a client's page too", async () => { await view.click("button:has-text('All clients')"); await view.click(".client >> nth=0"); await view.waitForSelector("h2:has-text('History')"); assert.equal(await view.locator("#mic.mic").count(), 1); });
  step("ending the shift needs a second tap; clients stay, calling and writing do not", async () => {
    await view.click("[aria-label=Back]"); await press("End shift"); assert.equal(await view.locator("text=Shift is off").count(), 0); await press("Tap again"); await view.waitForSelector("text=Shift is off");
    await view.click("button:has-text('All clients')"); await view.click(".client >> nth=0"); await view.waitForSelector("text=Start your shift to call"); assert.equal(await view.locator(".actions button:enabled").count(), 0); assert.equal(await view.locator("#mic").count(), 0);
  });
  step("a remark and a closed deal, also outside the shift", async () => {
    await press("Add a remark"); await view.fill("textarea", "Prefers evenings"); await press("Save remark"); await view.waitForSelector(".talk li:has-text('Prefers evenings')");
    await press("Deal closed"); await view.fill("textarea", "Signed today"); await press("Yes, the deal is closed"); await view.waitForSelector("text=Well done"); assert.equal(await view.locator("button:has-text('Deal closed')").count(), 0);
  });
  step("location is asked first, and no is possible", async () => {
    await site.admin("PATCH", "locations", { on: true, confirmed: true }); await view.evaluate(() => window.fromPhone("resumed", "")); await press("No, continue without location"); assert.equal(await view.locator("#gps").count(), 0);
  });
  step("a yes to location shows it on the home screen", async () => { await view.click("[aria-label=Back]"); await press("Read about location"); await press("I agree to share"); await view.waitForSelector("#gps:has-text('Location is on')"); });
  step("the dashboard shows leads, deals, attendance and remarks", async () => {
    await press("My dashboard"); await view.waitForSelector("h2:has-text('Attendance')"); if (process.env.SHOTS) await view.screenshot({ path: process.env.SHOTS + "/dashboard.png" });
    assert.match(await view.innerText(".tiles"), /Leads received[^]*Deals closed/); assert.equal(await view.locator(".days tbody tr").count(), 1);
    assert.match(await view.innerText(".ring"), /%/); assert.equal(await view.locator(".chart .col").count(), 6); assert.equal(await view.locator(".feed button:has-text('Prefers evenings')").count(), 1);
    await view.click(".feed button >> nth=0"); await view.waitForSelector("h2:has-text('History')"); await view.click("[aria-label=Back]");
  });
  step("signing out returns to the sign-in", async () => { await press("Sign out"); await view.waitForSelector("[name=username]"); assert.equal(hand.token, ""); });
});

test("no screen reported an error", () => assert.deepEqual([...new Set(problems)], []));
