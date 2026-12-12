import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EnvVars, NodeEnv } from './env.validation';
import { AppMode, shouldRunWorkers } from './app-mode';

/** Typed, read-only access to configuration. Inject this instead of ConfigService. */
@Injectable()
export class AppConfig {
  constructor(private readonly config: ConfigService<EnvVars, true>) {}

  private get<K extends keyof EnvVars>(key: K): EnvVars[K] {
    return this.config.get(key, { infer: true });
  }

  get isProd() {
    return this.get('NODE_ENV') === NodeEnv.production;
  }
  get isTest() {
    return this.get('NODE_ENV') === NodeEnv.test;
  }
  get port() {
    return this.get('PORT');
  }
  get appUrl() {
    return this.get('APP_URL');
  }
  get webUrl() {
    return this.get('WEB_URL');
  }
  get corsOrigins(): string[] {
    return this.get('CORS_ORIGINS')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  get logLevel() {
    return this.get('LOG_LEVEL');
  }
  get databaseUrl() {
    return this.get('DATABASE_URL');
  }
  get redisUrl() {
    return this.get('REDIS_URL') || undefined;
  }
  get jwt() {
    return {
      accessSecret: this.get('JWT_ACCESS_SECRET'),
      refreshSecret: this.get('JWT_REFRESH_SECRET'),
      accessTtlSec: this.get('JWT_ACCESS_TTL'),
      refreshTtlSec: this.get('JWT_REFRESH_TTL'),
    };
  }
  get google() {
    const clientId = this.get('GOOGLE_CLIENT_ID');
    const clientSecret = this.get('GOOGLE_CLIENT_SECRET');
    return {
      enabled: Boolean(clientId && clientSecret),
      clientId: clientId ?? '',
      clientSecret: clientSecret ?? '',
      callbackUrl: this.get('GOOGLE_CALLBACK_URL') ?? `${this.appUrl}/api/v1/auth/google/callback`,
    };
  }
  get metricsToken() {
    return this.get('METRICS_TOKEN');
  }
  get ai() {
    return {
      provider: this.get('AI_PROVIDER'),
      authoringModel: this.get('AI_AUTHORING_MODEL'),
      mentorModel: this.get('AI_MENTOR_MODEL'),
      authoringTimeoutMs: this.get('AI_AUTHORING_TIMEOUT_MS'),
      mentorTimeoutMs: this.get('AI_MENTOR_TIMEOUT_MS'),
      learnerDailyTokens: this.get('AI_LEARNER_DAILY_TOKENS'),
      learnerDailyRequests: this.get('AI_LEARNER_DAILY_REQUESTS'),
    };
  }
  get checks() {
    return {
      githubToken: this.get('GITHUB_TOKEN'),
      githubApiUrl: this.get('GITHUB_API_URL').replace(/\/$/, ''),
      urlPorts: this.get('URL_CHECK_PORTS')
        .split(',')
        .map((p) => Number(p.trim()))
        .filter((p) => Number.isInteger(p) && p > 0 && p < 65536),
      urlAllowPrivate: this.get('URL_CHECK_ALLOW_PRIVATE') === 'true' && !this.isProd,
    };
  }
  get bffSecret() {
    return this.get('BFF_SECRET');
  }
  get ipRateLimitPerMin() {
    return this.get('IP_RATE_LIMIT_PER_MIN');
  }
  get aiMessageRetentionDays() {
    return this.get('AI_MESSAGE_RETENTION_DAYS');
  }
  get appMode(): AppMode {
    return this.get('APP_MODE');
  }
  /** Consume background jobs here? Never in api mode; always in worker mode. */
  get runWorkers() {
    return shouldRunWorkers(this.appMode, this.get('RUN_WORKERS'));
  }
}
