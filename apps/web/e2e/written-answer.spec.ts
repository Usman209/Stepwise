import { expect, test } from "@playwright/test";
import { fx, fullStack, latest, signIn } from "./helpers";

/*
 * 7a.4 acceptance in a real browser: a written answer step with word limits (counted in words),
 * a completeness check, a rubric binding with its criteria shown, and an AI mode picker that
 * only offers what the step type and pass rule allow.
 */

test.skip(!fullStack, "needs the full stack (global setup); not available with PLAYWRIGHT_BASE_URL");

test("a written answer step is built with word limits, a rubric and a valid AI mode", async ({ page }) => {
  await signIn(page, fx().teacher);
  await page.goto(`/studio/tracks/${fx().trackId}/projects/${fx().projectId}/steps/new`);
  await page.getByLabel("Title", { exact: true }).fill("Explain your page");
  await page.getByLabel("Task", { exact: true }).fill("Explain how your page is structured.");

  // The starter hand-in is a written answer; limits are in words.
  const handIn = page.locator(".list-item").first();
  await expect(handIn.getByLabel("Type", { exact: true })).toHaveValue("short_written");
  await handIn.getByLabel("What to hand in (shown to the learner)").fill("Your explanation.");
  await handIn.getByLabel("Fewest words").fill("50");
  await handIn.getByLabel("Most words").fill("300");
  await expect(handIn.getByText("Counted in words. Learners can't hand in a shorter answer.")).toBeVisible();

  // A completeness check (not grading): at least 80 words and mention "body".
  await page.getByRole("button", { name: "Add a check for «answer»" }).click();
  await page.getByLabel("Check: at least this many words").fill("80");
  const terms = page.getByRole("group", { name: "Answer must mention" });
  await terms.getByRole("button", { name: "+ Add" }).click();
  await terms.getByLabel("Answer must mention 1").fill("body");

  // Graded step: full AI help is greyed out, with the reason.
  const full = page.getByRole("radio", { name: "Full help (practice)" });
  await expect(full).toBeDisabled();
  await expect(page.getByText("Not for graded steps: they allow hints only or no AI.")).toBeVisible();
  await expect(page.getByRole("radio", { name: "Hints only" })).toBeChecked();

  // Bind the rubric: its criteria and total appear.
  await page.getByLabel("Rubric", { exact: true }).selectOption({ label: "Explaining your page · Version 1" });
  const preview = page.locator(".rubric-preview");
  await expect(preview).toContainText("Criteria (out of 10 points):");
  await expect(preview).toContainText("Clear explanation");
  await expect(preview).toContainText("6 pt");

  await expect(page.getByText("Complete: ready to publish")).toBeVisible();
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.waitForURL(/\/steps\/[0-9a-f-]{36}$/);
  const v = await latest(page, page.url().split("/").pop()!);
  expect(v.latest.issues).toEqual([]);
  expect(v.latest.definition).toMatchObject({
    type: "graded",
    aiMode: "graded_hint",
    rubricId: fx().rubricId,
    handIn: [{ id: "answer", type: "short_written", minWords: 50, maxWords: 300 }],
    checks: [{ type: "short_written", handInId: "answer", minWords: 80, mustMention: ["body"] }],
    passRule: { kind: "teacher" },
  });
});

test("the AI mode follows the step type and the pass rule", async ({ page }) => {
  await signIn(page, fx().teacher);
  await page.goto(`/studio/tracks/${fx().trackId}/projects/${fx().projectId}/steps/new`);
  const type = page.getByLabel("Step type");
  const full = page.getByRole("radio", { name: "Full help (practice)" });
  const hints = page.getByRole("radio", { name: "Hints only" });
  const off = page.getByRole("radio", { name: "Off" });

  // Practice: everything allowed.
  await type.selectOption("practice");
  await expect(full).toBeEnabled();
  await full.check();

  // Back to graded: full help steps down to hints by itself.
  await type.selectOption("graded");
  await expect(hints).toBeChecked();

  // No-AI test: AI off, nothing else.
  await type.selectOption("no_ai_test");
  await expect(off).toBeChecked();
  await expect(full).toBeDisabled();
  await expect(hints).toBeDisabled();
  await expect(page.getByText("Not for no-AI tests: AI must be off.").first()).toBeVisible();

  // Practice with AI auto-pass: only full help, and a rubric is required.
  await type.selectOption("practice");
  await full.check();
  await page.getByRole("checkbox", { name: "AI (practice only)" }).check();
  await expect(hints).toBeDisabled();
  await expect(page.getByText("AI auto-pass needs full help: untick AI auto-pass to choose this.").first()).toBeVisible();
  await expect(page.getByText("Peer and AI review score against a rubric: pick one.")).toBeVisible();
});
