import { spawn } from "node:child_process";
import path from "node:path";

/**
 * Starts the built app with `next start` for the browser tests, unless PLAYWRIGHT_BASE_URL points
 * at a running one. It spawns node directly (no shell), so teardown stops exactly that process;
 * Playwright's own webServer leaves `next` orphaned or slow to stop on Windows.
 */
export default async function globalSetup() {
  if (process.env.PLAYWRIGHT_BASE_URL) return;
  const port = Number(process.env.WEB_PORT ?? 3001);
  const url = `http://localhost:${port}/login`;
  if (await responds(url)) throw new Error(`Port ${port} is already in use; stop that server or set PLAYWRIGHT_BASE_URL`);

  const nextBin = path.join(__dirname, "..", "node_modules", "next", "dist", "bin", "next");
  const server = spawn(process.execPath, [nextBin, "start", "-p", String(port)], {
    cwd: path.join(__dirname, ".."),
    stdio: "ignore",
  });
  const exited = new Promise<void>((resolve) => server.once("exit", () => resolve()));

  const deadline = Date.now() + 60_000;
  while (!(await responds(url))) {
    if (server.exitCode !== null) throw new Error("next start exited; run `pnpm build` first");
    if (Date.now() > deadline) {
      server.kill();
      throw new Error(`next start did not answer on ${url} within 60 s`);
    }
    await new Promise((r) => setTimeout(r, 250));
  }

  return async () => {
    server.kill();
    await exited;
  };
}

async function responds(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(2_000) });
    return res.status < 500;
  } catch {
    return false;
  }
}
