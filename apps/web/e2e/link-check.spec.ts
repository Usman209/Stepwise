import { expect, test } from "@playwright/test";
import { fx, fullStack, latest, signIn } from "./helpers";

/*
 * 7a.5 acceptance in a real browser: a deployed-app (link) check with expected status,
 * text-contains, a JSON field (dot path + typed value, never raw JSON) and a response-time
 * budget, built with forms only and stored as the schema's LinkCheck.
 */

test.skip(!fullStack, "needs the full stack (global setup); not available with PLAYWRIGHT_BASE_URL");

test("a link check is built with status, text, a JSON field and a time budget", async ({ page }) => {
  await signIn(page, fx().teacher);
  await page.goto(`/studio/tracks/${fx().trackId}/projects/${fx().projectId}/steps/new`);
  await page.getByLabel("Title", { exact: true }).fill("Deploy your API");
  await page.getByLabel("Task", { exact: true }).fill("Deploy the API and paste its address.");
  const handIn = page.locator(".list-item").first();
  await handIn.getByLabel("Type", { exact: true }).selectOption("link");
  await handIn.getByLabel("What to hand in (shown to the learner)").fill("The public address of your API.");

  await page.getByRole("button", { name: "Add a check for «answer»" }).click();
  await page.getByLabel("Expected HTTP status").fill("200");
  await page.getByLabel("Path to request (optional)").fill("/health");
  await page.getByLabel("The page must contain this text").fill("healthy");

  // JSON field: a path and a typed value.
  await page.getByRole("checkbox", { name: "The response is JSON and a field has a given value" }).check();
  await page.getByLabel("Field", { exact: true }).fill("data.items.0.id");
  await page.getByLabel("Value type").selectOption("number");
  await page.getByLabel("Must equal").fill("7");

  // A bad path is flagged next to the field.
  await page.getByLabel("Field", { exact: true }).fill("data[0]");
  await expect(page.locator(".field-issues").getByText('Use a dot path like "status" or "data.items.0.id"')).toHaveCount(1);
  await page.getByLabel("Field", { exact: true }).fill("data.items.0.id");

  // Budget in seconds, stored in milliseconds.
  await page.getByLabel("Must respond within (seconds)").fill("1.5");

  await page.getByRole("checkbox", { name: "Automatic checks", exact: true }).check();
  await page.getByRole("checkbox", { name: "Teacher", exact: true }).uncheck();
  await expect(page.getByText("Complete: ready to publish")).toBeVisible();
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.waitForURL(/\/steps\/[0-9a-f-]{36}$/);

  const v = await latest(page, page.url().split("/").pop()!);
  expect(v.latest.issues).toEqual([]);
  expect(v.latest.definition).toMatchObject({
    handIn: [{ id: "answer", type: "link" }],
    checks: [
      {
        type: "link",
        handInId: "answer",
        expectStatus: 200,
        path: "/health",
        bodyContains: "healthy",
        jsonField: { path: "data.items.0.id", equals: 7 },
        maxResponseMs: 1500,
      },
    ],
  });

  // After reload the form shows what was saved; switching the value to true/false needs no typing.
  await page.reload();
  await expect(page.getByLabel("Value type")).toHaveValue("number");
  await expect(page.getByLabel("Must equal")).toHaveValue("7");
  await page.getByLabel("Value type").selectOption("true");
  await expect(page.getByLabel("Must equal")).toHaveCount(0);
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("All changes saved")).toBeVisible();
  const after = await latest(page, page.url().split("/").pop()!);
  expect((after.latest.definition as { checks: { jsonField: unknown }[] }).checks[0].jsonField).toEqual({
    path: "data.items.0.id",
    equals: true,
  });
});
