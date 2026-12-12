import { expect, test } from "@playwright/test";

// Pages that render without a signed-in user. They prove the built web app starts and serves pages.
test("sign-in page renders the form", async ({ page }) => {
  await page.goto("/login");
  await expect(page).toHaveTitle(/Sign in · Stepwise/);
  await expect(page.locator('input[type="email"]')).toBeVisible();
  await expect(page.locator('input[type="password"]')).toBeVisible();
});

test("responses do not advertise the framework", async ({ request }) => {
  const res = await request.get("/login");
  expect(res.ok()).toBe(true);
  expect(res.headers()["x-powered-by"]).toBeUndefined();
});
