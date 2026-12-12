import { plainToInstance, Type } from 'class-transformer';
import {
  IsEnum,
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
  if (env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET) {
    throw new Error('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must differ');
  }
  return env;
}
