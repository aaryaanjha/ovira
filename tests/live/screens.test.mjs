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

// Opens the menu groups that start closed.
const unfold = async view => { while (await view.locator(".admin-fold[aria-expanded=false]").count()) await view.locator(".admin-fold[aria-expanded=false]").first().click(); };

describe("sign-in screens", () => {
  for (const size of Object.keys(sizes)) for (const address of ["/admin", "/staff", "/work", "/admin/app"]) test(address + " on a " + size, async () => { const view = await page(size); await view.goto(site.base + address); if (address !== "/admin/app") await view.waitForSelector("[name=username]"); await sound(view); await view.context().close(); });
  test("a wrong password says so and keeps the name", async () => { const view = await page("phone"); await view.goto(site.base + "/staff"); await view.fill("[name=username]", "backend"); await view.fill("[name=password]", "Wrong-pass-1"); await view.click("button[type=submit]"); await view.waitForSelector("[role=alert]"); assert.equal(await view.inputValue("[name=username]"), "backend"); await view.context().close(); });
  test("the owner signs in with the keyboard only", async () => { const view = await page("computer"); await view.goto(site.base + "/admin"); await view.focus("[name=username]"); await view.keyboard.type("owner"); await view.keyboard.press("Tab"); await view.keyboard.type(ownerPassword); await view.keyboard.press("Enter"); await view.waitForSelector("h1:has-text('New enquiries')"); await view.context().close(); });
  test("the backend team at the admin address is sent to the staff portal", async () => { const view = await page("computer", site.cookies.backend); await view.goto(site.base + "/admin"); await view.waitForURL(/\/staff\/[a-z0-9-]+$/); await view.context().close(); });
});

describe("staff login from the website", () => {
  for (const size of Object.keys(sizes)) test("the app steps open on a " + size, async () => {
    const view = await page(size); await view.goto(site.base + "/staff");
    for (const summary of await view.locator(".staff-get-app summary").all()) await summary.click();
    assert.equal(await view.locator(".staff-get-app a[href='/downloads/ovira-work.apk']").count(), 1);
    if (process.env.SHOTS) await view.screenshot({ path: process.env.SHOTS + "/staff-app-" + size + ".png", fullPage: true });
    await sound(view); await view.context().close();
  });
  // Care executives land on the field dashboard in the browser, with calling switched off.
  async function executive(view, i) {
    await view.waitForURL("**/work"); await view.waitForSelector("text=Waiting for approval"); await sound(view);
    // A locked device that is offline or waiting still has a way to join a network.
    await view.evaluate(() => { window.Phone.networks = () => JSON.stringify([{ name: "Office", secure: true }]); window.Phone.join = () => ""; });
    await view.click("button:has-text('Check again')"); await view.click("button:text-is('Wi-Fi')");
    await view.waitForSelector("header strong:text-is('Wi-Fi')");
    await view.click("button:has-text('Office')"); await view.fill("[aria-label='Wi-Fi password']", "password1");
    await view.evaluate(() => window.fromPhone("resumed", "")); await view.waitForTimeout(500);
    assert.equal(await view.inputValue("[aria-label='Wi-Fi password']"), "password1", "the check-in must not close the Wi-Fi page");
    await view.click("button:has-text('Join')"); await view.waitForSelector("[role=status]:has-text('Joining')"); await sound(view);
    await view.evaluate(() => window.fromPhone("back", "")); await view.waitForSelector("text=Waiting for approval");
    // Approved, the same dashboard opens, without the tabs that need the company SIM.
    const phones = await site.admin("GET", "staff-phones");
    await site.admin("POST", "staff-phones", { action: "approve", id: phones.devices.find(device => device.status === "pending").id });
    await view.click("button:has-text('Check again')");
    await view.fill("[name=username]", "newstaff" + i); await view.fill("[name=password]", staffPassword); await view.click("button:text-is('Sign in')");
    await view.click("button:has-text('I have read this and I agree')"); await view.waitForSelector(".dock");
    assert.deepEqual(await view.locator(".dock button").allTextContents(), ["WhatsApp", "Mail"]); await sound(view);
    await view.goto(site.base + "/staff/new-" + i); await view.waitForSelector("a:has-text('dashboard')", { state: "attached" }); await sound(view);
  }
  test("a newly added person of every role signs in at /staff and reaches their own page", async () => {
    for (const [i, role] of ["manager", "backend", "employee", "care_executive", "data_entry"].entries()) {
      const username = "newstaff" + i;
      await site.admin("POST", "users", { username, name: "New " + i, role, password: staffPassword, ...(role === "care_executive" ? { workPhone: "+91 90000 0001" + i } : {}) });
      const view = await page("phone"); await view.goto(site.base + "/");
      await view.click("button:has-text('Only essential')");
      await view.click(".site-footer a:has-text('Staff login')"); await view.waitForURL("**/staff");
      await view.fill("[name=username]", username); await view.fill("[name=password]", staffPassword); await view.click("button[type=submit]");
      if (role === "care_executive") await executive(view, i);
      else { await view.waitForURL("**/staff/new-" + i); await view.waitForSelector(".admin-side-nav", { state: "attached" }); await sound(view); }
      await view.context().close();
    }
  });
});

describe("removing in Admin", () => {
  const confirm = view => view.on("dialog", dialog => dialog.accept());
  test("the owner removes a person", async () => {
    await site.admin("POST", "users", { username: "short-stay", name: "Short Stay", role: "employee", password: staffPassword });
    const view = await page("computer", site.cookies.owner); confirm(view); await view.goto(site.base + "/admin");
    await unfold(view); await view.click(".admin-side-nav button:text-is('Staff')");
    await view.click(".admin-record summary:has-text('Short Stay')"); await view.click(".admin-record[open] button:text-is('Remove')");
    await view.waitForSelector("[role=status]:has-text('Removed.')"); await view.waitForSelector(".admin-record summary:has-text('Short Stay')", { state: "detached" });
    await view.context().close();
  });
  test("the owner removes an approved device in one step", async () => {
    await site.ask("/api/admin/session", { method: "POST", body: { username: "yash", password: staffPassword, space: true } });
    const made = await site.ask("/api/staff/login", { method: "POST", body: { username: "yash", password: staffPassword, device: "k".repeat(43), appVersion: "web", model: "Spare tablet" } });
    assert.ok(made.status < 500, made.text);
    const view = await page("computer", site.cookies.owner); confirm(view); await view.goto(site.base + "/admin");
    await unfold(view); await view.click(".admin-side-nav button:text-is('Staff phones')");
    const line = view.locator("tr", { hasText: "Spare tablet" }); await line.locator("button:text-is('Approve')").click(); await view.waitForSelector("[role=status]:has-text('Approved')");
    await line.locator("button:text-is('Remove')").click(); await view.waitForSelector("[role=status]:has-text('Removed.')"); await line.waitFor({ state: "detached" });
    await view.context().close();
  });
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
  test("a saved switch stays ticked without a reload", async () => {
    const view = await page("computer", site.cookies.owner);
    await view.goto(site.base + "/admin"); await view.click("button:has-text('Staff phones')");
    const box = view.locator("label:has-text('view the screen') input"); await box.check();
    await view.check("label:has-text('has signed their consent') input >> nth=0"); await view.click("button:has-text('Save settings')");
    await view.waitForSelector("text=Settings saved."); await view.waitForTimeout(500); assert.equal(await box.isChecked(), true);
    await site.admin("PATCH", "recordings", { calls: false, shift: false, screen: false }); await view.context().close();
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
  const home = async () => { while (!await view.locator(".apps").count()) await view.click("[aria-label=Back]"); };
  const clients = async () => { await home(); await view.click("button:has-text('My Clients')"); };
  step("the back key goes home, to one screen with search, apps and the four ways to reach a client", async () => {
    await view.evaluate(() => window.fromPhone("back", "")); await view.waitForSelector("[aria-label='Search Google']");
    assert.equal(await view.locator(".dock button").count(), 4);
    for (const name of ["Ovira Profile", "Ovira Attendance", "Ovira Calendar", "Ovira Files"]) assert.equal(await view.locator(".app:has-text('" + name + "')").count(), 1);
    if (process.env.SHOTS) await view.screenshot({ path: process.env.SHOTS + "/home.png" });
  });
  step("the second new client is announced too, once", async () => { if (await view.locator(".alarm").count()) await press("Open"); else { await clients(); await view.click("button:has-text('All clients')"); await view.click(".client >> nth=0"); } await view.waitForSelector("h2:has-text('History')"); await view.evaluate(() => window.fromPhone("resumed", "")); await view.waitForTimeout(400); assert.equal(await view.locator(".alarm").count(), 0); });
  step("SMS: a pressed Send twice makes one message", async () => { await view.click(".actions button:has-text('SMS')"); await view.fill("#compose", "Hello once"); await view.dblclick(".composer button"); await view.waitForSelector(".bubble:has-text('Hello once')"); assert.equal(await view.locator(".bubble:has-text('Hello once')").count(), 1); });
  step("SMS: a number is refused and the text stays", async () => { await view.fill("#compose", "ring 98765 43210"); await view.click(".composer button"); await view.waitForSelector("[role=alert]"); assert.equal(await view.inputValue("#compose"), "ring 98765 43210"); await view.fill("#compose", ""); });
  step("SMS: code stays text", async () => { await view.fill("#compose", "<img src=x onerror=alert(1)>"); await view.click(".composer button"); await view.waitForSelector(".bubble:has-text('<img src=x')"); assert.equal(await view.locator("main img").count(), 0); });
  step("SMS: a very long word does not break the screen", async () => { await view.fill("#compose", "x".repeat(300)); await view.click(".composer button"); await view.waitForSelector(".bubble:has-text('xxxxxxxxxx')"); await view.click("[aria-label=Back]"); });
  step("every app opens and comes back", async () => {
    await home();
    for (const name of ["Ovira Profile", "Ovira Attendance", "Ovira Calendar", "Ovira Files"]) { await view.click(".app:has-text('" + name + "')"); await view.waitForSelector("header strong:text-is('" + name + "')"); await home(); }
    for (const name of ["Call", "SMS", "WhatsApp", "Mail"]) { await view.click(".dock button:has-text('" + name + "')"); await view.waitForSelector("header strong:text-is('" + name + "')"); assert.ok(await view.locator(".client").count()); await home(); }
  });
  step("Settings holds Wi-Fi and brightness", async () => {
    await home(); await view.evaluate(() => { window.levels = []; window.Phone.brightness = level => window.levels.push(level); window.Phone.networks = () => JSON.stringify([{ name: "<b>Office</b>", secure: true }]); window.Phone.join = () => ""; });
    await view.click("button:has-text('My Clients')"); await home(); await view.click(".app:has-text('Settings')"); await view.fill("[aria-label='Screen brightness']", "30"); assert.deepEqual(await view.evaluate(() => window.levels), [30]);
    await view.click("button:has-text('<b>Office</b>')"); await view.fill("[aria-label='Wi-Fi password']", "password1"); await view.click("button:has-text('Join')"); await view.waitForSelector("[role=status]:has-text('Joining')");
    await home(); await view.evaluate(() => { delete window.Phone.brightness; delete window.Phone.networks; });
  });
  step("a follow-up early in the morning is on that day in India", async () => {
    // 3 in the morning on the 15th in India is still the 14th in UTC.
    const now = new Date(), month = now.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7);
    await view.evaluate(moment => { const real = window.phoneReply; window.restore = () => { window.phoneReply = real; }; window.phoneReply = (id, status, text) => { const json = JSON.parse(text); if (json.data?.clients?.[0]) Object.assign(json.data.clients[0], { followUpAt: moment, when: "3:00 am" }); real(id, status, JSON.stringify(json)); }; window.fromPhone("resumed", ""); }, new Date(month + "-15T03:00:00+05:30").toISOString());
    await home(); await view.click(".app:has-text('Ovira Calendar')"); await view.click(".month-grid button:text-is('14')"); await view.waitForSelector("text=Nothing set for this day");
    await view.click(".month-grid button:text-is('15')"); await view.waitForSelector(".client:has-text('3:00 am')");
    await view.evaluate(() => { window.restore(); window.fromPhone("resumed", ""); }); await home();
  });
  const shot = async name => { if (process.env.SHOTS) await view.screenshot({ path: process.env.SHOTS + "/" + name + ".png", fullPage: true }); };
  step("Ovira Remarks books a visit from a client's name, and the date turns red", async () => {
    await home(); await view.click(".app:has-text('Ovira Remarks')"); await view.fill("#find", "zzz"); await view.waitForSelector("text=None of your clients"); await view.fill("#find", ""); await shot("new-remarks-find");
    await view.click(".client >> nth=-1"); await view.click("button:text-is('Appointment')");
    const day = new Date(Date.now() + 3 * 86400000).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    await view.fill("input[type=datetime-local]", day + "T11:30"); await view.fill("textarea", "Will come with their partner"); await shot("new-remarks-form");
    await press("Book the visit"); await view.waitForSelector("text=Visit booked for");
    await home(); await view.click(".app:has-text('Ovira Calendar')"); if (day.slice(0, 7) !== new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7)) await view.click("[aria-label='Next month']");
    await view.click(".month-grid button.visit"); await view.waitForSelector("text=Visit at"); await shot("new-tablet-calendar");
  });
  step("without internet a remark says so and keeps what was typed", async () => {
    await home(); await view.click(".app:has-text('Ovira Remarks')"); await view.click(".client >> nth=-1"); await view.fill("textarea", "Typed while offline");
    await view.evaluate(() => { window.realSend = window.Phone.send; window.Phone.send = id => setTimeout(() => window.phoneReply(id, 0, JSON.stringify({ error: "No internet. Check the connection and try again." }))); });
    await press("Save remark"); await view.waitForSelector("text=No internet"); assert.equal(await view.inputValue("textarea"), "Typed while offline");
    await view.evaluate(() => { window.Phone.send = window.realSend; }); await press("Save remark"); await view.waitForSelector("text=Remark saved for");
  });
  step("tasks, office files and My Ovira open", async () => {
    await home(); await view.click("button:has-text(\"Today's Task\")"); await view.fill("input[maxlength='200']", "Carry the brochure"); await press("Add task"); await view.waitForSelector(".task:has-text('Carry the brochure')"); await view.check(".task input"); await shot("new-tablet-tasks");
    await home(); await view.click("button:has-text('Ovira Office')"); await view.waitForSelector("text=No files yet");
    await home(); await view.click("button:has-text('My Ovira')"); await view.waitForSelector("header strong:text-is('My Ovira')"); await home(); await shot("new-tablet-home");
  });
  step("recording is asked first, and no is possible", async () => { await site.admin("PATCH", "recordings", { calls: true, shift: true, confirmed: true }); await view.evaluate(() => window.fromPhone("resumed", "")); await press("No, continue without recording"); assert.equal(await view.locator("#mic").count(), 0); });
  step("a yes shows the red bar, with no pause or stop button", async () => { await home(); await press("Read about recording"); await press("I agree to be recorded"); await view.waitForSelector("#mic.mic"); assert.equal(await view.locator("#mic button").count(), 0); assert.equal(await view.locator("button:has-text('Stop agreeing')").count(), 0); });
  step("the red bar is there on a client's page too", async () => { await clients(); await view.click("button:has-text('All clients')"); await view.click(".client >> nth=0"); await view.waitForSelector("h2:has-text('History')"); assert.equal(await view.locator("#mic.mic").count(), 1); });
  step("ending the shift needs a second tap; clients stay, calling and writing do not", async () => {
    await home(); await press("End shift"); assert.equal(await view.locator("text=Shift is off").count(), 0); await press("Tap again"); await view.waitForSelector("text=Shift is off");
    await clients(); await view.click("button:has-text('All clients')"); await view.click(".client >> nth=0"); await view.waitForSelector("text=Start your shift to call"); assert.equal(await view.locator(".actions button:enabled").count(), 0); assert.equal(await view.locator("#mic").count(), 0);
  });
  step("a remark and a closed deal, also outside the shift", async () => {
    await press("Add a remark"); await view.fill("textarea", "Prefers evenings"); await press("Save remark"); await view.waitForSelector(".talk li:has-text('Prefers evenings')");
    await press("Deal closed"); await view.fill("textarea", "Signed today"); await press("Yes, the deal is closed"); await view.waitForSelector("text=Well done"); assert.equal(await view.locator("button:has-text('Deal closed')").count(), 0);
  });
  step("location is asked first, and no is possible", async () => {
    await site.admin("PATCH", "locations", { on: true, confirmed: true }); await view.evaluate(() => window.fromPhone("resumed", "")); await press("No, continue without location"); assert.equal(await view.locator("#gps").count(), 0);
  });
  step("a yes to location shows it on the home screen", async () => { await home(); await press("Read about location"); await press("I agree to share"); await view.waitForSelector("#gps:has-text('Location is on')"); });
  step("the dashboard shows leads, deals, attendance and remarks", async () => {
    await home(); await press("My Dashboard"); await view.waitForSelector("h2:has-text('Attendance')"); if (process.env.SHOTS) await view.screenshot({ path: process.env.SHOTS + "/dashboard.png" });
    assert.match(await view.innerText(".tiles"), /Leads received[^]*Deals closed/); assert.equal(await view.locator(".days tbody tr").count(), 1);
    assert.match(await view.innerText(".ring"), /%/); assert.equal(await view.locator(".chart .col").count(), 6); assert.equal(await view.locator(".feed button:has-text('Prefers evenings')").count(), 1);
    await view.click(".feed button >> nth=0"); await view.waitForSelector("h2:has-text('History')"); await view.click("[aria-label=Back]");
  });
  step("signing out returns to the sign-in", async () => { await home(); await view.click(".app:has-text('Ovira Profile')"); await press("Sign out"); await view.waitForSelector("[name=username]"); assert.equal(hand.token, ""); });
});

describe("the lead flow in the office", () => {
  test("an executive's report is checked, and the booked day is red", async () => {
    for (const size of ["computer", "phone"]) {
      const view = await page(size, site.cookies.backend); await view.goto(site.base + "/staff/backend");
      const menu = async name => { if (await view.locator(".admin-menu-toggle").isVisible()) await view.click(".admin-menu-toggle"); await view.click(".admin-side-nav button:has-text('" + name + "')"); };
      const shot = async name => { if (process.env.SHOTS) await view.screenshot({ path: process.env.SHOTS + "/new-" + size + "-" + name + ".png", fullPage: true }); };
      await menu("Appointments"); await view.waitForSelector(".visits-grid"); await sound(view);
      const day = new Date(Date.now() + 3 * 86400000).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
      if (day.slice(0, 7) !== new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7)) await view.click("[aria-label='Next month']");
      await view.click(".visits-grid button[data-booked]"); await view.waitForSelector("a:has-text('Travel time and map')"); await sound(view); await shot("appointments");
      await menu("New enquiries"); await view.click(".desk-stages button:has-text('To check')"); await view.waitForSelector(".desk-row"); await view.click(".desk-row >> nth=0");
      await view.waitForSelector("text=Does the client agree"); await sound(view); await shot("check");
      if (size === "phone") { await view.click(".desk-result:has-text('Yes, verified')"); await view.click("button:has-text('Save the check')"); await view.waitForSelector("text=is checked and verified"); }
      await view.context().close();
    }
  });
  test("the owner's short menu, and the search history", async () => {
    const view = await page("computer", site.cookies.owner); await view.goto(site.base + "/admin"); await view.waitForSelector(".admin-side-nav");
    assert.equal(await view.locator(".admin-side-nav button:has-text('Blogs')").count(), 0);
    await unfold(view); await view.click(".admin-side-nav button:has-text('Blogs')"); await view.click(".admin-side-nav button:has-text('Search history')"); await view.waitForSelector("text=Nothing has been searched yet"); await sound(view);
    if (process.env.SHOTS) await view.screenshot({ path: process.env.SHOTS + "/new-admin-menu.png" });
    await view.context().close();
  });
});

describe("personal pages", () => {
  const open = async (who, address, size = "computer") => { const view = await page(size, who && site.cookies[who]); await view.goto(site.base + address); return view; };
  test("the address alone opens nothing", async () => { const view = await open("", "/staff/backend"); await view.waitForSelector("[name=password]"); assert.doesNotMatch(await view.content(), /Today’s Task/); await view.context().close(); });
  test("a person is taken back to their own page from somebody else's", async () => { const view = await open("backend", "/staff/manager"); await view.waitForURL("**/staff/backend"); await view.waitForSelector("text=My Reminder"); await view.context().close(); });
  for (const size of ["phone", "computer"]) test("all ten open on a " + size, async () => {
    const view = await open("backend", "/staff/backend", size);
    if (await view.locator(".admin-menu-toggle").isVisible()) await view.click(".admin-menu-toggle");
    await view.click(".admin-side-nav button:has-text('My Home')"); await view.waitForSelector(".space-tiles"); await sound(view);
    if (process.env.SHOTS) await view.screenshot({ path: process.env.SHOTS + "/space-" + size + "-home.png", fullPage: true });
    for (const tile of await view.locator(".space-tiles button strong").allTextContents()) { await view.click(".space-tiles button:has-text('" + tile + "')"); await view.waitForSelector("h1:text-is('" + tile + "')"); if (await view.locator(".admin-menu-toggle").isVisible()) await view.click(".admin-menu-toggle"); await view.click(".admin-side-nav button:has-text('My Home')"); await view.waitForSelector(".space-tiles"); }
    for (const name of ["My Profile", "My Ovira", "My Attendance", "Calendar", "Today’s Task", "My PowerPoint", "My Excel", "My Word", "My Gallery", "My Reminder"]) {
      if (await view.locator(".admin-menu-toggle").isVisible()) await view.click(".admin-menu-toggle");
      await unfold(view);
      await view.click(".admin-side-nav button:has-text('" + name + "')"); await view.waitForSelector("h1:text-is('" + name + "')"); await view.waitForSelector("[role=status]:has-text('Loading')", { state: "detached" }); await sound(view);
      if (process.env.SHOTS) await view.screenshot({ path: process.env.SHOTS + "/space-" + size + "-" + name.replace(/\W+/g, "-") + ".png" });
    }
    await view.context().close();
  });
  test("a task and a reminder can be added and ticked", async () => {
    const view = await open("backend", "/staff/backend");
    await view.click(".admin-side-nav button:has-text('Today’s Task')"); await view.fill("[name=title]", "<img src=x onerror=alert(1)>"); await view.click("button:has-text('Add')");
    await view.waitForSelector(".space-list strong:has-text('<img src=x')"); await view.click(".space-list input"); await view.waitForSelector(".space-list li[data-done]");
    await view.click(".admin-side-nav button:has-text('My Reminder')"); await view.fill("[name=title]", "Call the lab"); await view.fill("[name=due]", "2026-01-01T09:00"); await view.click("button:has-text('Add')");
    await view.waitForSelector(".space-list strong:has-text('Call the lab')"); await view.context().close();
  });
  test("the owner gives a task from the admin portal and can open the page", async () => {
    const view = await open("owner", "/admin");
    await view.click(".admin-side-nav button:has-text('Staff pages')"); await view.waitForSelector("text=Give a task");
    const value = await view.locator("select[name=person] option", { hasText: "Backend executive" }).first().getAttribute("value");
    await view.selectOption("select[name=person]", value); await view.fill("[name=title]", "Read the new guide"); await view.click("button:has-text('Give task')"); await view.waitForSelector("text=Task given.");
    if (process.env.SHOTS) await view.screenshot({ path: process.env.SHOTS + "/space-admin.png" });
    await view.goto(site.base + "/staff/" + value); await view.waitForSelector("text=Read the new guide"); assert.equal(await view.locator(".admin-side-nav button:has-text('All enquiries')").count(), 0);
    await view.goto(site.base + "/staff"); await view.waitForURL("**/admin"); await view.context().close();
  });
});

test("no screen reported an error", () => assert.deepEqual([...new Set(problems)], []));
