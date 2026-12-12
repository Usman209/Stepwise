import { testDatabaseUrl } from './test-db';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = testDatabaseUrl();
delete process.env.REDIS_URL; // in-memory rate limit storage, isolated per test app
process.env.GOOGLE_CLIENT_ID = '';
process.env.GOOGLE_CLIENT_SECRET = '';
process.env.AI_PROVIDER = 'fake';
