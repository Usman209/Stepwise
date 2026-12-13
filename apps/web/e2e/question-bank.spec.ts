import { expect, test, type Page } from "@playwright/test";
import { fx, fullStack, latest, signIn } from "./helpers";

/*
 * 7a.3 acceptance in a real browser: a teacher builds a question bank with forms only, a quiz
 * draws N random questions from it (anti-cheat), with attempts and shuffled options, and a
 * question written in a step can be saved to the bank for reuse.
 */

test.skip(!fullStack, "needs the full stack (global setup); not available with PLAYWRIGHT_BASE_URL");
test.describe.configure({ mode: "serial" });

const POOL = "HTML basics";
let poolUrl = "";

async function addQuestion(page: Page, prompt: string, a: string, b: string, correct: string) {
  const form = page.locator("form.bank-question").last();
  await form.getByLabel("Question", { exact: true }).fill(prompt);
  await form.getByLabel("Option a", { exact: true }).fill(a);
  await form.getByLabel("Option b", { exact: true }).fill(b);
  // Not complete yet: no correct option chosen.
  await expect(form.getByRole("button", { name: "Add to pool" })).toBeDisabled();
  await form.getByRole("radio", { name: correct }).check();
  await form.getByLabel("Explanation").first().fill(`Because ${correct}.`);
  await form.getByRole("button", { name: "Add to pool" }).click();
}

/** A new step whose single hand-in is a quiz; leaves the page on the new-step form. */
async function newQuizStep(page: Page, title: string) {
  await page.goto(`/studio/tracks/${fx().trackId}/projects/${fx().projectId}/steps/new`);
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByLabel("Task", { exact: true }).fill("Answer the quiz.");
  const handIn = page.locator(".list-item").first();
  await handIn.getByLabel("Type", { exact: true }).selectOption("multiple_choice");
  await handIn.getByLabel("What to hand in (shown to the learner)").fill("Answer the questions.");
  return handIn;
}

test("a teacher builds a question pool with forms only", async ({ page }) => {
  await signIn(page, fx().teacher);
  await page.goto("/studio");
  await page.getByRole("link", { name: "Question banks" }).click();
  await expect(page.getByRole("heading", { name: "Question banks" })).toBeVisible();
  await expect(page.getByText("No question pools yet.")).toBeVisible();

  await page.getByLabel("Pool name").fill(POOL);
  await page.getByRole("button", { name: "Create" }).click();
  await page.waitForURL(/\/studio\/pools\/[0-9a-f-]{36}$/);
  poolUrl = new URL(page.url()).pathname;
  await expect(page.getByRole("heading", { name: POOL, level: 1 })).toBeVisible();

  await addQuestion(page, "Which tag holds the visible content?", "<head>", "<body>", "<body>");
  await expect(page.getByRole("heading", { name: "1 question(s)" })).toBeVisible();
  await addQuestion(page, "Which tag makes a link?", "<a>", "<p>", "<a>");
  await expect(page.getByRole("heading", { name: "2 question(s)" })).toBeVisible();
  // The answer key is shown to editors.
  await expect(page.locator(".pool-questions > li").first()).toContainText("✓ <body>");

  // The pool is listed with its size.
  await page.getByRole("link", { name: "Question banks" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: POOL })).toContainText("2 question(s)");
});

test("a quiz draws N random questions from the bank, with attempts and shuffled options", async ({ page }) => {
  await signIn(page, fx().teacher);
  const handIn = await newQuizStep(page, "HTML quiz from the bank");

  await handIn.getByLabel("Attempts allowed").fill("3");
  await expect(handIn.getByRole("checkbox", { name: "Shuffle the options for each learner" })).toBeChecked();
  await handIn.getByRole("checkbox", { name: "Draw random questions from a question bank" }).check();
  await handIn.getByLabel("Question pool").selectOption({ label: `${POOL} · 2 question(s)` });
  await handIn.getByLabel("Questions to draw").fill("3");
  // Bank only: the fixed question goes.
  await handIn.getByRole("group", { name: "Fixed questions (every learner gets these)" }).getByRole("button", { name: "Remove" }).first().click();

  await page.getByRole("button", { name: "Add a check for «answer»" }).click();
  await page.getByRole("checkbox", { name: "Automatic checks", exact: true }).check();
  await page.getByRole("checkbox", { name: "Teacher", exact: true }).uncheck();
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.waitForURL(/\/steps\/[0-9a-f-]{36}$/);
  const stepId = page.url().split("/").pop()!;

  // The server knows the pool's size: drawing 3 from 2 is reported next to the field.
  let v = await latest(page, stepId);
  expect(v.latest.issues).toEqual([{ path: "handIn.0.fromBank.count", message: "The pool has only 2 question(s)" }]);
  await expect(page.getByText("The pool has only 2 question(s)").first()).toBeVisible();

  await page.getByLabel("Questions to draw").fill("2");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("All changes saved")).toBeVisible();
  await expect(page.getByText("Complete: ready to publish")).toBeVisible();
  v = await latest(page, stepId);
  expect(v.latest.issues).toEqual([]);
  expect(v.latest.definition).toMatchObject({
    handIn: [
      {
        type: "multiple_choice",
        questions: [],
        fromBank: { count: 2 },
        shuffleOptions: true,
        attemptsAllowed: 3,
      },
    ],
    checks: [{ type: "multiple_choice", answers: [] }],
  });
  // Only the pool's id and the count are stored in the step: no bank question or key.
  expect(JSON.stringify(v.latest.definition)).not.toContain("Which tag");
});

test("a question written in a step is saved to the bank for reuse", async ({ page }) => {
  await signIn(page, fx().teacher);
  const handIn = await newQuizStep(page, "One more HTML question");
  await handIn.getByLabel("Question 1", { exact: true }).fill("Which tag starts a list item?");
  await handIn.getByLabel("Option a", { exact: true }).fill("<li>");
  await handIn.getByLabel("Option b", { exact: true }).fill("<ul>");
  await expect(handIn.getByText("Complete the question and its answer key to save it to a bank.")).toBeVisible();

  await page.getByRole("button", { name: "Add a check for «answer»" }).click();
  await page.getByRole("radio", { name: "<li>" }).check();
  await handIn.getByRole("button", { name: "Save to bank" }).click();
  await expect(handIn.getByText("Saved to the bank.")).toBeVisible();

  await page.goto(poolUrl);
  await expect(page.getByRole("heading", { name: "3 question(s)" })).toBeVisible();
  await expect(page.locator(".pool-questions > li").last()).toContainText("✓ <li>");
});
