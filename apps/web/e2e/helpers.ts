import { expect, type Page } from "@playwright/test";

/** Test data created by global setup (apps/api/test/ui-fixtures.ts) in the TEST database. */
export interface Fixtures {
  password: string;
  teacher: string;
  learner: string;
  trackId: string;
  projectId: string;
  legacyStepId: string;
  rubricId: string;
}
export const fx = (): Fixtures => JSON.parse(process.env.E2E_FIXTURES ?? "null") as Fixtures;
export const fullStack = !!process.env.E2E_FIXTURES;

export async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(fx().password);
  await page.locator('form button[type="submit"], form button:not([type])').first().click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}

/** The step's newest version as the API stores it (read through the web app's own proxy). */
export async function latest(page: Page, stepId: string) {
  const res = await page.request.get(`/bff/api/studio/steps/${stepId}`);
  expect(res.ok()).toBe(true);
  return (await res.json()) as {
    latest: {
      definition: Record<string, unknown>;
      issues: { path: string; message: string }[];
      published: boolean;
    };
  };
}
