import { expect, test, type Page } from "@playwright/test";

/*
 * 7a.2 acceptance in a real browser, against the real API and the TEST database:
 * teachers build steps with typed forms only (no JSON anywhere), and what the form produces
 * round-trips through the shared zod schema (the API reports no issues for complete steps).
 */

interface Fixtures {
  password: string;
  teacher: string;
  learner: string;
  trackId: string;
  projectId: string;
  legacyStepId: string;
}
const fx = (): Fixtures => JSON.parse(process.env.E2E_FIXTURES ?? "null") as Fixtures;

test.skip(!process.env.E2E_FIXTURES, "needs the full stack (global setup); not available with PLAYWRIGHT_BASE_URL");
test.describe.configure({ mode: "serial" });

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(fx().password);
  await page.locator('form button[type="submit"], form button:not([type])').first().click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}

/** The step's newest version as the API stores it (read through the web app's own proxy). */
async function latest(page: Page, stepId: string) {
  const res = await page.request.get(`/bff/api/studio/steps/${stepId}`);
  expect(res.ok()).toBe(true);
  return (await res.json()) as {
    latest: { definition: Record<string, unknown>; issues: { path: string }[]; published: boolean };
  };
}

const noJson = async (page: Page) => {
  // No free-text JSON anywhere in the main flow.
  const values = await page.locator("textarea").evaluateAll((els) => els.map((e) => (e as HTMLTextAreaElement).value));
  for (const v of values) expect(v).not.toMatch(/^\s*[{[]/);
  await expect(page.getByText(/JSON/)).toHaveCount(0);
};

test("a learner never sees the studio", async ({ page }) => {
  await signIn(page, fx().learner);
  await page.goto("/studio");
  await expect(page.locator(".alert.error")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(0);
});

test("a pre-Phase-7 step is started from its current content and saved through the form", async ({ page }) => {
  await signIn(page, fx().teacher);
  await page.goto("/studio");
  await page.getByRole("link", { name: "Web basics" }).click();
  await page.getByRole("link", { name: "Open editor" }).first().click();
  await expect(page).toHaveURL(new RegExp(`/steps/${fx().legacyStepId}$`));

  await page.getByRole("button", { name: "Start editing from the current content" }).click();
  const title = page.getByLabel("Title", { exact: true });
  await expect(title).toHaveValue("Put your page online");
  await expect(page.getByLabel("Type", { exact: true })).toHaveValue("link");
  await expect(page.getByText("Complete: ready to publish")).toBeVisible();
  await noJson(page);

  await title.fill("Put your page online for real");
  await page.getByLabel("Path hint").fill("/health");
  await expect(page.getByText("Unsaved changes")).toBeVisible();
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("All changes saved")).toBeVisible();

  const v = await latest(page, fx().legacyStepId);
  expect(v.latest.issues).toEqual([]);
  expect(v.latest.published).toBe(false);
  expect(v.latest.definition).toMatchObject({
    title: { en: "Put your page online for real" },
    handIn: [{ type: "link", pathHint: "/health" }],
  });

  // Reloading shows what was saved.
  await page.reload();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Put your page online for real");
});

test("a new quiz step is built with forms only and passes the schema", async ({ page }) => {
  await signIn(page, fx().teacher);
  await page.goto(`/studio/tracks/${fx().trackId}`);
  await page.getByRole("link", { name: "Add step" }).click();
  await expect(page.getByRole("heading", { name: "New step" })).toBeVisible();
  await noJson(page);

  await page.getByLabel("Title", { exact: true }).fill("Check what you know about HTML");
  await page.getByLabel("Task", { exact: true }).fill("Answer the question about page structure.");

  // Switch the starter hand-in to a quiz: the quiz fields appear.
  const handIn = page.locator(".list-item").first();
  await handIn.getByLabel("Type", { exact: true }).selectOption("multiple_choice");
  await handIn.getByLabel("What to hand in (shown to the learner)").fill("Answer the question.");
  await handIn.getByLabel("Question 1", { exact: true }).fill("Which tag holds the visible content?");
  await handIn.getByLabel("Option a", { exact: true }).fill("<head>");
  await handIn.getByLabel("Option b", { exact: true }).fill("<body>");

  // The answer key lives in the check, not in the learner-visible hand-in.
  await page.getByRole("button", { name: "Add a check for «answer»" }).click();
  await page.getByRole("radio", { name: "<body>" }).check();

  // Automatic checks decide; no teacher needed.
  await page.getByRole("checkbox", { name: "Automatic checks", exact: true }).check();
  await page.getByRole("checkbox", { name: "Teacher", exact: true }).uncheck();
  await expect(page.getByText("Complete: ready to publish")).toBeVisible();

  await page.getByRole("button", { name: "Save draft" }).click();
  await page.waitForURL(/\/steps\/[0-9a-f-]{36}$/);
  const stepId = page.url().split("/").pop()!;
  const v = await latest(page, stepId);
  expect(v.latest.issues).toEqual([]);
  expect(v.latest.definition).toMatchObject({
    type: "graded",
    passRule: { kind: "automatic" },
    handIn: [{ id: "answer", type: "multiple_choice", questions: [{ id: "q1", options: [{ id: "a" }, { id: "b" }] }] }],
    checks: [{ type: "multiple_choice", handInId: "answer", passMark: 1, answers: [{ questionId: "q1", correct: ["b"] }] }],
  });
  // The answer key never leaks into the hand-in the learner sees.
  expect(JSON.stringify((v.latest.definition as { handIn: unknown }).handIn)).not.toContain("correct");
});

test("a GitHub hand-in with repository rules round-trips", async ({ page }) => {
  await signIn(page, fx().teacher);
  await page.goto(`/studio/tracks/${fx().trackId}/projects/${fx().projectId}/steps/new`);
  await page.getByLabel("Title", { exact: true }).fill("Push your page to GitHub");
  await page.getByLabel("Task", { exact: true }).fill("Create a public repository with index.html.");
  const handIn = page.locator(".list-item").first();
  await handIn.getByLabel("Type", { exact: true }).selectOption("github_repo");
  await handIn.getByLabel("What to hand in (shown to the learner)").fill("Link your repository.");
  await page.getByRole("button", { name: "Add a check for «answer»" }).click();
  const rules = page.getByRole("group", { name: "What the repository must show" });
  await rules.getByRole("button", { name: "+ Add a rule" }).click();
  await rules.getByLabel("Path in the repository").fill("index.html");

  await page.getByRole("button", { name: "Save draft" }).click();
  await page.waitForURL(/\/steps\/[0-9a-f-]{36}$/);
  const v = await latest(page, page.url().split("/").pop()!);
  expect(v.latest.issues).toEqual([]);
  expect(v.latest.definition).toMatchObject({
    handIn: [{ id: "answer", type: "github_repo", branch: "main", visibility: "public" }],
    checks: [
      {
        type: "github_repo",
        rules: [{ kind: "repo_exists" }, { kind: "file_exists", path: "index.html" }],
        requirePushAfterStepStart: true,
      },
    ],
    passRule: { kind: "teacher", requireChecksFirst: true },
  });
});

test("an incomplete draft can be saved; the editor lists what blocks publishing", async ({ page }) => {
  await signIn(page, fx().teacher);
  await page.goto(`/studio/tracks/${fx().trackId}/steps/${fx().legacyStepId}`);
  await page.getByLabel("Title", { exact: true }).fill("");
  await expect(page.getByText(/to fix before publishing/)).toBeVisible();
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("All changes saved")).toBeVisible();
  const v = await latest(page, fx().legacyStepId);
  expect(v.latest.issues.map((i) => i.path)).toContain("title.en");
  await page.getByText("Show what to fix").click();
  await expect(page.locator(".issue-summary li").first()).toContainText("title");
});
