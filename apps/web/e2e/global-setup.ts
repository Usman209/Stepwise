import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import path from "node:path";

/**
 * Browser tests run the real stack against the TEST database (never the development one):
 *  1. apps/api `test/ui-fixtures.ts` resets the test database and seeds users and a draft track;
 *  2. the built API on E2E_API_PORT (default 3100);
 *  3. the built web app on WEB_PORT (default 3101), pointed at that API.
 * Run `pnpm build` first. Processes are spawned with node directly (no shell), so teardown stops
 * exactly them. Set PLAYWRIGHT_BASE_URL to test a running server instead (signed-in tests skip).
 */
export default async function globalSetup() {
  if (process.env.PLAYWRIGHT_BASE_URL) return;
  const webPort = Number(process.env.WEB_PORT ?? 3101);
  const apiPort = Number(process.env.E2E_API_PORT ?? 3100);
  const apiDir = path.join(__dirname, "..", "..", "api");
  const webDir = path.join(__dirname, "..");
  const tsx = path.join(apiDir, "node_modules", "tsx", "dist", "cli.mjs");

  for (const port of [apiPort, webPort]) {
    if (await responds(`http://localhost:${port}/`)) {
      throw new Error(`Port ${port} is already in use; stop that server or set WEB_PORT / E2E_API_PORT`);
    }
  }

  const out = execFileSync(process.execPath, [tsx, "test/ui-fixtures.ts"], { cwd: apiDir, encoding: "utf8" });
  // Read by the tests (workers inherit the environment set here).
  process.env.E2E_FIXTURES = out.trim().split("\n").pop();

  const started: ChildProcess[] = [];
  const stop = async () => {
    await Promise.all(
      started.map(
        (p) =>
          new Promise<void>((resolve) => {
            if (p.exitCode !== null) return resolve();
            p.once("exit", () => resolve());
            p.kill();
          }),
      ),
    );
  };
  try {
    started.push(
      spawn(process.execPath, [tsx, "test/ui-api.ts"], {
        cwd: apiDir,
        env: { ...process.env, E2E_API_PORT: String(apiPort) },
        stdio: "ignore",
      }),
    );
    await waitFor(`http://localhost:${apiPort}/api/v1/health`, started[0], "API (run `pnpm build` first)");

    const nextBin = path.join(webDir, "node_modules", "next", "dist", "bin", "next");
    started.push(
      spawn(process.execPath, [nextBin, "start", "-p", String(webPort)], {
        cwd: webDir,
        env: { ...process.env, API_URL: `http://localhost:${apiPort}` },
        stdio: "ignore",
      }),
    );
    await waitFor(`http://localhost:${webPort}/login`, started[1], "next start (run `pnpm build` first)");
  } catch (e) {
    await stop();
    throw e;
  }
  return stop;
}

async function waitFor(url: string, proc: ChildProcess, what: string) {
  const deadline = Date.now() + 60_000;
  while (!(await responds(url))) {
    if (proc.exitCode !== null) throw new Error(`${what} exited`);
    if (Date.now() > deadline) throw new Error(`${what} did not answer on ${url} within 60 s`);
    await new Promise((r) => setTimeout(r, 250));
  }
}

async function responds(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(2_000) });
    return res.status < 500;
  } catch {
    return false;
  }
}
