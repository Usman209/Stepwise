import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.WEB_PORT ?? 3101);

/**
 * Browser tests against the real stack and the TEST database (see e2e/global-setup.ts).
 * Run `pnpm build` first. Web on WEB_PORT (default 3101), API on E2E_API_PORT (default 3100),
 * so a development server on 3000/3001 can keep running.
 */
export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/global-setup.ts",
  // Signed-in tests share one seeded database; run files in parallel, tests within a file in order.
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? `http://localhost:${port}`,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
