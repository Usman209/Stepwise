import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { ThrottlerStorageRedisService } from '@nest-lab/throttler-storage-redis';
import { LoggerModule } from 'nestjs-pino';
import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { AppConfigModule } from './config/config.module';
import { ipTracker, userOrIpTracker } from './common/throttle-tracker';
import { AppConfig } from './config/app-config.service';
import { PrismaModule } from './prisma/prisma.module';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { InstitutionsModule } from './institutions/institutions.module';
import { HealthModule } from './health/health.module';
import { MetricsModule } from './metrics/metrics.module';
import { JobsModule } from './jobs/jobs.module';
import { AiModule } from './ai/ai.module';
import { ContentModule } from './content/content.module';
import { AiAuthoringModule } from './ai-authoring/ai-authoring.module';
import { LearningModule } from './learning/learning.module';
import { AiMentorModule } from './ai-mentor/ai-mentor.module';
import { CohortsModule } from './cohorts/cohorts.module';
import { ReviewsModule } from './reviews/reviews.module';
import { AssessmentsModule } from './assessments/assessments.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { CertificatesModule } from './certificates/certificates.module';
import { PrivacyModule } from './privacy/privacy.module';
import { SubmissionsModule } from './submissions/submissions.module';
import { StudioModule } from './studio/studio.module';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { ERROR_REPORTER, NoopErrorReporter } from './common/observability/error-reporter';

const REQUEST_ID_RE = /^[A-Za-z0-9-]{8,64}$/;

@Module({
  imports: [
    AppConfigModule,
    LoggerModule.forRootAsync({
      inject: [AppConfig],
      useFactory: (config: AppConfig) => ({
        pinoHttp: {
          level: config.isTest ? 'silent' : config.logLevel,
          // Reuse a well-formed incoming X-Request-Id, otherwise generate one; echo it back.
          genReqId: (req: IncomingMessage, res: ServerResponse) => {
            const incoming = req.headers['x-request-id'];
            const id =
              typeof incoming === 'string' && REQUEST_ID_RE.test(incoming)
                ? incoming
                : randomUUID();
            res.setHeader('X-Request-Id', id);
            return id;
          },
          redact: {
            paths: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
            censor: '[redacted]',
          },
          // Never log bodies (passwords, learner text). Only method, url, status, timing.
          serializers: {
            req: (req: { id: string; method: string; url: string }) => ({
              id: req.id,
              method: req.method,
              url: req.url,
            }),
            res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
          },
          transport:
            config.isProd || config.isTest
              ? undefined
              : { target: 'pino-pretty', options: { singleLine: true } },
        },
      }),
    }),
    ThrottlerModule.forRootAsync({
      inject: [AppConfig],
      useFactory: (config: AppConfig) => ({
        throttlers: [
          // Per user (or IP + email on sign-in); routes tighten this with @Throttle({ default }).
          {
            name: 'default',
            ttl: 60_000,
            limit: 120,
            getTracker: userOrIpTracker(config.jwt.accessSecret, config.bffSecret),
          },
          // Backstop per IP address, high enough for a whole lab behind one NAT.
          {
            name: 'ip',
            ttl: 60_000,
            limit: config.ipRateLimitPerMin,
            getTracker: ipTracker(config.bffSecret),
          },
        ],
        // Redis storage shares limits across instances; in-memory is fine for a single dev instance.
        storage: config.redisUrl ? new ThrottlerStorageRedisService(config.redisUrl) : undefined,
      }),
    }),
    PrismaModule,
    AuditModule,
    MetricsModule,
    HealthModule,
    AuthModule,
    UsersModule,
    InstitutionsModule,
    JobsModule,
    AiModule,
    ContentModule,
    AiAuthoringModule,
    LearningModule,
    AiMentorModule,
    CohortsModule,
    ReviewsModule,
    AssessmentsModule,
    DashboardModule,
    CertificatesModule,
    PrivacyModule,
    SubmissionsModule,
    StudioModule,
  ],
  providers: [
    { provide: ERROR_REPORTER, useClass: NoopErrorReporter },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    // Order matters: rate limit first, then authentication, then authorisation.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AppModule {}
