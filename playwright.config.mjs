// Browser smoke test of the production build: npm run build, then npm run test:e2e.
// Uses a throwaway local SQLite database, so it needs no secrets.
import { randomBytes, scryptSync } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";

// A throwaway admin login so the sign-in form renders; nobody knows its password.
const salt = randomBytes(16);
const adminHash = salt.toString("hex") + ":" + scryptSync(randomBytes(24), salt, 64).toString("hex");

const port = 3100;

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 30000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL: "http://127.0.0.1:" + port },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "phone", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: "npx next start -p " + port,
    url: "http://127.0.0.1:" + port + "/robots.txt",
    reuseExistingServer: !process.env.CI,
    timeout: 60000,
    env: {
      OVIRA_DB_PATH: ".data/e2e.sqlite", SITE_NOINDEX: "1",
      ADMIN_USERNAME: "e2e-owner", ADMIN_PASSWORD_HASH: adminHash, ADMIN_SESSION_SECRET: randomBytes(32).toString("hex"),
    },
  },
});
