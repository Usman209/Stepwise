/**
 * Process roles. One build, three ways to run it:
 * - all:    HTTP API and job workers in one process (local development; no Redis needed).
 * - api:    HTTP API only. Never starts job workers or scheduled jobs, even if RUN_WORKERS=true.
 * - worker: job workers and scheduled jobs only. No HTTP server. Needs REDIS_URL.
 */
export const APP_MODES = ['all', 'api', 'worker'] as const;
export type AppMode = (typeof APP_MODES)[number];

export function isAppMode(value: unknown): value is AppMode {
  return typeof value === 'string' && (APP_MODES as readonly string[]).includes(value);
}

/** Reads `--mode=<mode>` (or `--mode <mode>`) from the command line. Throws on an unknown mode. */
export function modeFromArgv(argv: readonly string[]): AppMode | undefined {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    let value: string | undefined;
    if (arg.startsWith('--mode=')) value = arg.slice('--mode='.length);
    else if (arg === '--mode') value = argv[i + 1];
    else continue;
    if (!isAppMode(value))
      throw new Error(`Unknown --mode "${value}". Use one of: ${APP_MODES.join(', ')}`);
    return value;
  }
  return undefined;
}

/** Whether this process should consume background jobs (BullMQ workers, scheduled clean-up). */
export function shouldRunWorkers(mode: AppMode, runWorkersEnv: 'true' | 'false'): boolean {
  if (mode === 'api') return false;
  if (mode === 'worker') return true;
  return runWorkersEnv === 'true';
}
