import { plainToInstance, Type } from 'class-transformer';
import { APP_MODES, AppMode } from './app-mode';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Max,
  Min,
  MinLength,
  validateSync,
} from 'class-validator';

export enum NodeEnv {
  development = 'development',
  test = 'test',
  production = 'production',
}

/** Every env var the app reads is declared here. The app refuses to boot if one is invalid. */
export class EnvVars {
  @IsEnum(NodeEnv) NODE_ENV: NodeEnv = NodeEnv.development;
  @Type(() => Number) @IsInt() @Min(1) @Max(65535) PORT = 3000;
  @IsUrl({ require_tld: false }) APP_URL = 'http://localhost:3000';
  @IsUrl({ require_tld: false }) WEB_URL = 'http://localhost:3001';
  @IsString() CORS_ORIGINS = '';
  @IsString() LOG_LEVEL = 'info';

  @IsString() @MinLength(1) DATABASE_URL!: string;
  @IsOptional() @IsString() REDIS_URL?: string;

  @IsString() @MinLength(32) JWT_ACCESS_SECRET!: string;
  @IsString() @MinLength(32) JWT_REFRESH_SECRET!: string;
  @Type(() => Number) @IsInt() @Min(60) JWT_ACCESS_TTL = 900;
  @Type(() => Number) @IsInt() @Min(300) JWT_REFRESH_TTL = 2_592_000;

  @IsOptional() @IsString() GOOGLE_CLIENT_ID?: string;
  @IsOptional() @IsString() GOOGLE_CLIENT_SECRET?: string;
  @IsOptional() @IsString() GOOGLE_CALLBACK_URL?: string;

  @IsString() @MinLength(8) METRICS_TOKEN!: string;

  /** Login/register attempts per client IP per minute (refresh and invite lookups get 3x). */
  @Type(() => Number) @IsInt() @Min(1) AUTH_RATE_LIMIT_PER_MIN = 10;

  /** Shared with the web BFF so it can pass each browser's real IP (x-client-ip). 32+ chars. */
  @IsOptional() @IsString() @MinLength(32) BFF_SECRET?: string;

  /** Backstop requests per IP per minute across all routes. Keep high: a lab shares one NAT address. */
  @Type(() => Number) @IsInt() @Min(10) IP_RATE_LIMIT_PER_MIN = 1200;

  /** Days to keep mentor chat/hint AI messages before the retention job deletes them. */
  @Type(() => Number) @IsInt() @Min(7) AI_MESSAGE_RETENTION_DAYS = 180;

  /** fake = deterministic offline provider (default, used in tests); anthropic = Claude via the official SDK. */
  @IsIn(['fake', 'anthropic']) AI_PROVIDER: 'fake' | 'anthropic' = 'fake';
  @IsString() @MinLength(3) AI_AUTHORING_MODEL = 'claude-opus-5-5';
  @IsString() @MinLength(3) AI_MENTOR_MODEL = 'claude-opus-5-5';
  @Type(() => Number) @IsInt() @Min(10_000) AI_AUTHORING_TIMEOUT_MS = 300_000;

  /** Synchronous mentor calls (hints, chat): keep short, the learner is waiting. */
  @Type(() => Number) @IsInt() @Min(2_000) AI_MENTOR_TIMEOUT_MS = 30_000;
  /** Per-learner daily AI budget (UTC day). Authored hints never count against it. */
  @Type(() => Number) @IsInt() @Min(0) AI_LEARNER_DAILY_TOKENS = 60_000;
  @Type(() => Number) @IsInt() @Min(0) AI_LEARNER_DAILY_REQUESTS = 60;

  /** GitHub checks: a read-only token raises the API rate limit. Optional. */
  @IsOptional() @IsString() GITHUB_TOKEN?: string;
  @IsUrl({ require_tld: false, protocols: ['http', 'https'] })
  GITHUB_API_URL = 'https://api.github.com';
  /** Comma-separated ports a URL check may connect to. */
  @IsString() URL_CHECK_PORTS = '80,443,8080';
  /** Tests only: let URL checks reach localhost/private addresses. Refused in production. */
  @IsIn(['true', 'false']) URL_CHECK_ALLOW_PRIVATE: 'true' | 'false' = 'false';

  /** Process role: all (API + workers), api (HTTP only), worker (jobs only). `--mode=` overrides it. */
  @IsIn(APP_MODES) APP_MODE: AppMode = 'all';
  /** With APP_MODE=all: run job workers in this process (false = a separate worker process runs them). */
  @IsIn(['true', 'false']) RUN_WORKERS: 'true' | 'false' = 'true';
}

export function validateEnv(raw: Record<string, unknown>): EnvVars {
  const env = plainToInstance(EnvVars, raw, { enableImplicitConversion: false });
  const errors = validateSync(env, { skipMissingProperties: false, whitelist: false });
  if (errors.length) {
    // Print variable names only, never values.
    const names = errors.map(
      (e) => `${e.property}: ${Object.values(e.constraints ?? {}).join(', ')}`,
    );
    throw new Error(`Invalid environment configuration:\n  ${names.join('\n  ')}`);
  }
  if (env.URL_CHECK_ALLOW_PRIVATE === 'true' && env.NODE_ENV === NodeEnv.production) {
    throw new Error('URL_CHECK_ALLOW_PRIVATE must not be enabled in production');
  }
  if (env.APP_MODE === 'worker' && !env.REDIS_URL) {
    throw new Error(
      'APP_MODE=worker needs REDIS_URL (without Redis, jobs run inside the API process)',
    );
  }
  if (env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET) {
    throw new Error('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must differ');
  }
  return env;
}
