import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Response } from 'express';
import { Public } from '../common/decorators/auth.decorators';
import { PrismaService } from '../prisma/prisma.service';

@ApiTags('ops')
@Controller('health')
@SkipThrottle({ default: true, ip: true })
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  /** Liveness + database readiness. 503 when the database is unreachable. */
  @Public()
  @Get()
  async check(@Res({ passthrough: true }) res: Response) {
    let db: 'up' | 'down' = 'up';
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      db = 'down';
      res.status(HttpStatus.SERVICE_UNAVAILABLE);
    }
    return { status: db === 'up' ? 'ok' : 'degraded', db, uptimeSec: Math.round(process.uptime()) };
  }
}
