// Quick checks that the main pages load in a real browser on desktop and phone.
import { expect, test } from "@playwright/test";

const pages = ["/", "/ivf-blog", "/myths", "/about", "/contact", "/ivf-greater-noida-west", "/home-visit-fertility-consultation", "/privacy", "/terms", "/article/ivf-treatment-process"];

for (const path of pages) {
  test("page " + path + " loads with one heading and no errors", async ({ page }) => {
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    await expect(page.locator("h1")).toHaveCount(1);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, "no sideways scrolling").toBeLessThanOrEqual(1);
    expect(errors).toEqual([]);
  });
}

test("the contact form explains what is missing instead of sending", async ({ page }) => {
  await page.goto("/contact");
  await page.locator("#appointment-form button[type=submit]").click();
  await expect(page.locator("#consent-error")).toContainText("agree");
});

test("the look-alike domains redirect to the real one", async ({ request }) => {
  for (const host of ["www.overascience.net", "overascience.in"]) {
    const response = await request.get("/article/what-is-ivf", { maxRedirects: 0, headers: { Host: host } });
    expect(response.status()).toBe(308);
    expect(response.headers().location).toBe("https://www.ovirascience.com/article/what-is-ivf");
  }
});

test("a home visit can be requested with an area", async ({ page }) => {
  await page.goto("/home-visit-fertility-consultation");
  await expect(page.locator("#appointment-form [name=address]")).toBeVisible();
});

test("unknown addresses show the not-found page", async ({ page }) => {
  const response = await page.goto("/this-page-does-not-exist");
  expect(response?.status()).toBe(404);
});

test("the admin panel asks staff to sign in", async ({ page }) => {
  await page.goto("/admin");
  await expect(page.locator("input[name=username]")).toBeVisible();
  await expect(page.locator("input[name=password]")).toBeVisible();
});

test("the Android app download points to the GitHub release", async ({ request }) => {
  const response = await request.get("/downloads/ovira-admin.apk", { maxRedirects: 0 });
  expect(response.status()).toBe(307);
  expect(response.headers().location).toContain("github.com/aaryaanjha/ovira/releases/download/android-app/");
});

test("an enquiry keeps the ad click and campaign from the landing page", async ({ page }) => {
  await page.goto("/?gclid=Cj0KCQiA_e2e-test_123&utm_source=google&utm_campaign=e2e");
  await page.waitForFunction(() => sessionStorage.getItem("ovira_click"));
  await page.goto("/contact");
  const sent = page.waitForRequest(request => request.url().endsWith("/api/appointments"));
  await page.fill("#appointment-form [name=name]", "Smoke Test");
  await page.fill("#appointment-form [name=phone]", "9876500" + String(Date.now()).slice(-3));
  await page.check("#appointment-form [name=consent]");
  await page.click("#appointment-form button[type=submit]");
  const body = JSON.parse((await sent).postData() || "{}");
  expect(body).toMatchObject({ adClickType: "gclid", adClickId: "Cj0KCQiA_e2e-test_123", utmSource: "google", utmCampaign: "e2e" });
  await expect(page.locator("#appointment-form button[type=submit]")).toContainText("received");
});

test("Google tags load only after cookies are accepted, and stop when withdrawn", async ({ page, context }) => {
  // Google is never contacted from tests: its scripts are answered with an empty file.
  const loaded = [];
  await context.route(/googletagmanager\.com|google-analytics\.com|googlesyndication\.com/, route => {
    loaded.push(route.request().url());
    return route.fulfill({ contentType: "text/javascript", body: "" });
  });
  const blocked = [];
  page.on("console", message => { if (message.text().includes("Content Security Policy")) blocked.push(message.text()); });

  await page.goto("/");
  await expect(page.locator(".cookie-banner")).toContainText("Google Analytics");
  expect(loaded).toEqual([]);

  await page.getByRole("button", { name: "Accept", exact: true }).click();
  await expect.poll(() => loaded).toEqual(["https://www.googletagmanager.com/gtm.js?id=GTM-WF5SMZXR"]);
  const queue = await page.evaluate(() => window.dataLayer.map(item => item.event || [item[0], item[1]].join(" ")));
  expect(queue[0]).toBe("consent default");
  expect(queue.filter(item => item === "config G-ZZKCW4NYL9")).toHaveLength(1);
  expect(queue).toContain("gtm.js");
  expect(blocked).toEqual([]);

  // The Ads tag inside the container reports to this address; the security policy must allow it,
  // and must still refuse an address that is not on the list.
  const reach = url => page.evaluate(address => fetch(address, { mode: "no-cors" }).then(() => true, () => false), url);
  expect(await reach("https://pagead2.googlesyndication.com/ccm/collect")).toBe(true);
  expect(await reach("https://example.com/")).toBe(false);

  // Withdrawing removes the Analytics cookies, and the next page loads nothing from Google.
  await page.evaluate(() => { document.cookie = "_ga=test; path=/"; });
  await page.getByRole("button", { name: "Cookie settings" }).click();
  await page.getByRole("button", { name: "Only essential" }).click();
  expect((await context.cookies()).filter(cookie => cookie.name.startsWith("_ga"))).toEqual([]);
  loaded.length = 0;
  await page.goto("/about");
  await expect(page.locator("h1")).toBeVisible();
  await page.waitForTimeout(500);
  expect(loaded).toEqual([]);
});

test("someone who accepted before Google Analytics was added is asked again", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("ovira_consent", "granted"));
  await page.goto("/");
  await expect(page.locator(".cookie-banner")).toBeVisible();
});

test("the care team's app opens in the browser, loads nothing else, and hides devices from strangers", async ({ page }) => {
  const problems = [];
  page.on("pageerror", error => problems.push(error.message));
  page.on("console", message => { if (message.type() === "error" && !/403/.test(message.text())) problems.push(message.text()); });
  const response = await page.goto("/work");
  expect(response.headers()["x-robots-tag"]).toContain("noindex");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByRole("button", { name: "SOS" })).toHaveCount(0);
  // Both Android app files are offered and really are served.
  for (const name of ["Download Ovira Work", "Download for tablets and other phones"]) {
    const file = await page.request.get(await page.getByRole("link", { name }).getAttribute("href"));
    expect(file.status()).toBe(200);
    expect((await file.body()).subarray(0, 2).toString()).toBe("PK");
  }
  await page.getByLabel("Username").fill("nobody");
  await page.getByLabel("Password").fill("wrong-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert")).toHaveText("Incorrect username or password.");
  expect(problems).toEqual([]);
});
