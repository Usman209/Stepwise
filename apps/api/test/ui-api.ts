/**
 * Starts the BUILT API (dist/) against the TEST database for the web app's browser tests.
 * The database URL is derived here, so it never appears in another process's arguments or logs.
 *
 * Run from apps/api after `pnpm build`: tsx test/ui-api.ts   (port: E2E_API_PORT, default 3100)
 */
import { testDatabaseUrl } from './test-db';

process.env.DATABASE_URL = testDatabaseUrl();
process.env.PORT = process.env.E2E_API_PORT ?? '3100';
process.env.NODE_ENV = 'test';
process.env.APP_MODE = 'api';
process.env.AI_PROVIDER = 'fake';
process.env.AUTH_RATE_LIMIT_PER_MIN = '1000';
process.env.GOOGLE_CLIENT_ID = '';
process.env.GOOGLE_CLIENT_SECRET = '';
delete process.env.REDIS_URL;

// eslint-disable-next-line @typescript-eslint/no-require-imports
require('../dist/main.js');
