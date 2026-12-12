import 'dotenv/config';

/** E2E tests use a separate database: TEST_DATABASE_URL, or DATABASE_URL with "_test" appended to the db name. */
export function testDatabaseUrl(): string {
  if (process.env.TEST_DATABASE_URL) return process.env.TEST_DATABASE_URL;
  const url = new URL(process.env.DATABASE_URL ?? '');
  const db = url.pathname.replace(/^\//, '');
  if (!db) throw new Error('DATABASE_URL has no database name');
  url.pathname = `/${db.endsWith('_test') ? db : `${db}_test`}`;
  return url.toString();
}
