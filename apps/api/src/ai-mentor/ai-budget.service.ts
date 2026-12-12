import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AppConfig } from '../config/app-config.service';

const utcDay = (d = new Date()) =>
  new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

/**
 * Per-learner daily AI budget (requests and tokens, UTC day). Checked before a model call and
 * charged after it. A burst of parallel requests can overshoot by a few calls; the request
 * limit and per-route rate limits keep that small.
 */
@Injectable()
export class AiBudgetService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
  ) {}

  async hasRoom(userId: string): Promise<boolean> {
    const { learnerDailyRequests, learnerDailyTokens } = this.config.ai;
    const row = await this.prisma.aiUsageDaily.findUnique({
      where: { userId_day: { userId, day: utcDay() } },
    });
    if (!row) return learnerDailyRequests > 0 && learnerDailyTokens > 0;
    return (
      row.requests < learnerDailyRequests && row.inputTokens + row.outputTokens < learnerDailyTokens
    );
  }

  async charge(userId: string, usage: { inputTokens: number; outputTokens: number }) {
    const day = utcDay();
    await this.prisma.aiUsageDaily.upsert({
      where: { userId_day: { userId, day } },
      create: { userId, day, requests: 1, ...usage },
      update: {
        requests: { increment: 1 },
        inputTokens: { increment: usage.inputTokens },
        outputTokens: { increment: usage.outputTokens },
      },
    });
  }
}
