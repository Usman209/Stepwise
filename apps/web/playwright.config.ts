import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.WEB_PORT ?? 3001);

/**
 * Browser tests. Run `pnpm build` first: global setup starts `next start` on WEB_PORT (default 3001)
 * and stops it afterwards. Set PLAYWRIGHT_BASE_URL to test a server that is already running.
 * Smoke tests need only the web app; flows that sign in also need the API.
 */
export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? `http://localhost:${port}`,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
