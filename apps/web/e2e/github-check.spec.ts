import { expect, test, type Locator } from "@playwright/test";
import { fx, fullStack, latest, signIn } from "./helpers";

/*
 * 7a.6 acceptance in a real browser: a GitHub hand-in (branch, folder, template, name pattern)
 * and a check with every rule kind, built with forms only and stored as the schema's
 * GithubRepoCheck. Paths that leave the repository are refused next to the field.
 */

test.skip(!fullStack, "needs the full stack (global setup); not available with PLAYWRIGHT_BASE_URL");

test("a GitHub step is built with folder, template, name pattern and every rule kind", async ({ page }) => {
  await signIn(page, fx().teacher);
  await page.goto(`/studio/tracks/${fx().trackId}/projects/${fx().projectId}/steps/new`);
  await page.getByLabel("Title", { exact: true }).fill("Ship your site from GitHub");
  await page.getByLabel("Task", { exact: true }).fill("Create the repository from the template and push your site.");

  const handIn = page.locator(".list-item").first();
  await handIn.getByLabel("Type", { exact: true }).selectOption("github_repo");
  await handIn.getByLabel("What to hand in (shown to the learner)").fill("Link your repository.");
  await handIn.getByLabel("Folder (optional)").fill("../site");
  await expect(handIn.getByText(/Folder: a relative path inside the repo/)).toBeVisible();
  await handIn.getByLabel("Folder (optional)").fill("site");
  await handIn.getByLabel("Start from a template (optional)").fill("stepwise-org/starter-site");
  await handIn.getByLabel("Repository name (optional)").fill("stepwise-*");

  await page.getByRole("button", { name: "Add a check for «answer»" }).click();
  const rules = page.getByRole("group", { name: "What the repository must show" });
  const rule = (i: number): Locator => rules.locator(".list-item").nth(i);
  const addRule = async (kind: string) => {
    await rules.getByRole("button", { name: "+ Add a rule" }).click();
    const r = rule((await rules.locator(".list-item").count()) - 1);
    await r.getByLabel("Rule", { exact: true }).selectOption(kind);
    return r;
  };

  // Rule 1 is "the repository exists". Paths are relative to the folder.
  let r = await addRule("file_exists");
  await expect(r.getByText("Inside site/, e.g. index.html")).toBeVisible();
  await r.getByLabel("Path in the repository").fill("index.html");
  r = await addRule("file_absent");
  await r.getByLabel("Path in the repository").fill(".env");
  r = await addRule("file_contains");
  await r.getByLabel("Path in the repository").fill("index.html");
  await r.getByLabel("Must contain").fill("<main>");
  await addRule("workflow_passed");
  r = await addRule("pr_merged");
  await expect(r.getByText(/Empty means the hand-in branch \(main\)/)).toBeVisible();
  r = await addRule("tag_exists");
  await r.getByLabel("Tag name (optional)").fill("v1.*");

  await expect(page.getByText("Complete: ready to publish")).toBeVisible();
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.waitForURL(/\/steps\/[0-9a-f-]{36}$/);
  const v = await latest(page, page.url().split("/").pop()!);
  expect(v.latest.issues).toEqual([]);
  expect(v.latest.definition).toMatchObject({
    handIn: [
      {
        type: "github_repo",
        branch: "main",
        folder: "site",
        templateRepo: "stepwise-org/starter-site",
        repoNamePattern: "stepwise-*",
      },
    ],
    checks: [
      {
        type: "github_repo",
        requirePushAfterStepStart: true,
        rules: [
          { kind: "repo_exists" },
          { kind: "file_exists", path: "index.html" },
          { kind: "file_absent", path: ".env" },
          { kind: "file_contains", path: "index.html", text: "<main>" },
          { kind: "workflow_passed", workflowFile: ".github/workflows/ci.yml" },
          { kind: "pr_merged" },
          { kind: "tag_exists", pattern: "v1.*" },
        ],
      },
    ],
  });

  // A path that leaves the repository is refused in a rule too.
  await rule(1).getByLabel("Path in the repository").fill("../secrets.txt");
  await expect(rule(1).getByText(/File: a relative path inside the repo/)).toBeVisible();
});
