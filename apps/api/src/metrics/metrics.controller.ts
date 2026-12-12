import { Controller, Get, Headers, Header } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { timingSafeEqual } from 'node:crypto';
import { Public } from '../common/decorators/auth.decorators';
import { AppException } from '../common/errors/app.exception';
import { AppConfig } from '../config/app-config.service';
import { MetricsService } from './metrics.service';

/** Prometheus scrape endpoint, protected by a static bearer token (METRICS_TOKEN). */
@ApiExcludeController()
@Controller('metrics')
@SkipThrottle({ default: true, ip: true })
export class MetricsController {
  constructor(
    private readonly metrics: MetricsService,
    private readonly config: AppConfig,
  ) {}

  @Public()
  @Get()
  @Header('Content-Type', 'text/plain; version=0.0.4')
  async scrape(@Headers('authorization') auth?: string) {
    const expected = Buffer.from(`Bearer ${this.config.metricsToken}`);
    const got = Buffer.from(auth ?? '');
    if (got.length !== expected.length || !timingSafeEqual(got, expected))
      throw AppException.unauthenticated();
    return this.metrics.registry.metrics();
  }
}
