import { NestFactory } from '@nestjs/core';
import type { INestApplicationContext } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import { AppMode, isAppMode, modeFromArgv } from './config/app-mode';

export type Started =
  | { mode: 'worker'; ctx: INestApplicationContext }
  | { mode: Exclude<AppMode, 'worker'>; app: NestExpressApplication };

/**
 * Starts the process in its role. `--mode=worker` (used by apps/worker) wins over APP_MODE.
 * Worker mode builds the same modules without an HTTP server; job handlers start BullMQ workers on init.
 */
export async function start(argv: readonly string[] = process.argv.slice(2)): Promise<Started> {
  const fromArgv = modeFromArgv(argv);
  if (fromArgv) process.env.APP_MODE = fromArgv;
  const mode: AppMode = isAppMode(process.env.APP_MODE) ? process.env.APP_MODE : 'all';

  // Load the app only now: ConfigModule reads and validates the environment when app.module is
  // first imported, so APP_MODE must already be set (or a worker would boot as "all").
  const { AppModule } = await import('./app.module');

  if (mode === 'worker') {
    const ctx = await NestFactory.createApplicationContext(AppModule, { bufferLogs: true });
    ctx.useLogger(ctx.get(Logger));
    ctx.enableShutdownHooks();
    await ctx.init();
    ctx.get(Logger).log('Worker started (no HTTP server)');
    return { mode, ctx };
  }

  const [{ configureApp }, { AppConfig }] = await Promise.all([
    import('./bootstrap'),
    import('./config/app-config.service'),
  ]);
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true });
  configureApp(app);
  await app.listen(app.get(AppConfig).port, '0.0.0.0');
  return { mode, app };
}
