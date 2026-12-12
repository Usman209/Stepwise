import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AppConfig } from '../config/app-config.service';

const DAY_MS = 86_400_000;

/**
 * Daily clean-up of data we no longer need:
 * - AI mentor messages older than AI_MESSAGE_RETENTION_DAYS (hint rows keep what was shown);
 * - refresh tokens that expired over 30 days ago;
 * - join codes that expired (the hash is cleared, so an old code can never match again).
 * Runs wherever jobs are consumed (see shouldRunWorkers), or in the single process when there is no Redis.
 * Never in APP_MODE=api.
 * Disabled under tests; call run() directly there.
 */
@Injectable()
export class RetentionService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(RetentionService.name);
  private timer?: NodeJS.Timeout;
  private first?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
  ) {}

  onApplicationBootstrap() {
    if (this.config.isTest) return;
    if (this.config.appMode === 'api') return;
    if (this.config.redisUrl && !this.config.runWorkers) return;
    const tick = () =>
      void this.run().catch((err: Error) =>
        this.logger.error({ err: err.message }, 'retention failed'),
      );
    this.first = setTimeout(tick, 60_000).unref();
    this.timer = setInterval(tick, DAY_MS).unref();
  }

  onApplicationShutdown() {
    clearTimeout(this.first);
    clearInterval(this.timer);
  }

  async run(now = new Date()) {
    const aiCutoff = new Date(now.getTime() - this.config.aiMessageRetentionDays * DAY_MS);
    const tokenCutoff = new Date(now.getTime() - 30 * DAY_MS);
    const aiMessages = await this.prisma.aiMessage.deleteMany({
      where: { createdAt: { lt: aiCutoff } },
    });
    const refreshTokens = await this.prisma.refreshToken.deleteMany({
      where: { expiresAt: { lt: tokenCutoff } },
    });
    const joinCodes = await this.prisma.cohort.updateMany({
      where: { joinCodeExpiresAt: { lt: now }, joinCodeHash: { not: null } },
      data: { joinCodeHash: null },
    });
    const result = {
      aiMessages: aiMessages.count,
      refreshTokens: refreshTokens.count,
      joinCodes: joinCodes.count,
    };
    this.logger.log(result, 'retention run');
    return result;
  }
}
