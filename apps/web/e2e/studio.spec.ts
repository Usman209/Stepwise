import { expect, test } from "@playwright/test";

// 7a.1: the studio is never shown to signed-out visitors, on any studio route.
// (Signed-in access per role is covered by the API e2e suite: apps/api/test/studio.e2e-spec.ts.)
for (const path of [
  "/studio",
  "/studio/tracks/01938a00-0000-7000-8000-00000000d001",
  "/studio/tracks/01938a00-0000-7000-8000-00000000d001/steps/01938a00-0000-7000-8000-000000000001",
]) {
  test(`signed out: ${path} asks the visitor to sign in`, async ({ page }) => {
    await page.goto(path);
    const alert = page.locator(".alert.error");
    await expect(alert).toBeVisible();
    await expect(alert.getByRole("link")).toHaveAttribute("href", "/login?next=/studio");
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(0);
  });
}
