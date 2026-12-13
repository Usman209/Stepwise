import { execSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { Client } from 'pg';
import { testDatabaseUrl } from './test-db';

/*
 * Phase 7.0.3 acceptance: migrations run forward and backward.
 * In a scratch database: apply all migrations, revert every migration that has a down.sql (newest
 * first), apply again, and check the schema is identical to the first time.
 */

const MIGRATIONS = path.join(__dirname, '..', 'prisma', 'migrations');

function scratchUrl() {
  const url = new URL(testDatabaseUrl());
  url.pathname = `${url.pathname}_migrations`;
  return url;
}

async function admin<T>(fn: (c: Client) => Promise<T>): Promise<T> {
  const url = scratchUrl();
  url.pathname = '/postgres';
  const c = new Client({ connectionString: url.toString() });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
}

/** Tables, columns, enum labels, policies, triggers and functions: enough to spot any leftover or gap. */
async function schemaFingerprint(c: Client): Promise<string> {
  const q = async (sql: string) => (await c.query(sql)).rows.map((r) => Object.values(r).join('|'));
  const parts = [
    ...(await q(`SELECT table_name, column_name, data_type, is_nullable, column_default
                 FROM information_schema.columns WHERE table_schema = 'public' ORDER BY 1, 2`)),
    ...(await q(`SELECT t.typname, e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
                 ORDER BY 1, e.enumsortorder`)),
    ...(await q(`SELECT tablename, policyname, cmd, qual, with_check FROM pg_policies
                 WHERE schemaname = 'public' ORDER BY 1, 2`)),
    ...(await q(`SELECT event_object_table, trigger_name, event_manipulation FROM information_schema.triggers
                 WHERE trigger_schema = 'public' ORDER BY 1, 2, 3`)),
    ...(await q(`SELECT relname, relrowsecurity::text FROM pg_class
                 WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' ORDER BY 1`)),
    ...(await q(
      `SELECT proname FROM pg_proc WHERE pronamespace = 'public'::regnamespace ORDER BY 1`,
    )),
    ...(await q(
      `SELECT conname FROM pg_constraint WHERE connamespace = 'public'::regnamespace ORDER BY 1`,
    )),
    ...(await q(`SELECT indexname FROM pg_indexes WHERE schemaname = 'public' ORDER BY 1`)),
  ];
  return parts.join('\n');
}

describe('Migrations run forward and backward (7.0.3)', () => {
  const url = scratchUrl();
  const dbName = url.pathname.slice(1);
  const deploy = () =>
    execSync('npx prisma migrate deploy', {
      env: { ...process.env, DATABASE_URL: url.toString() },
      stdio: 'ignore',
    });

  beforeAll(async () => {
    if (!/^[a-z0-9_]+$/i.test(dbName)) throw new Error('Unsafe scratch database name');
    await admin(async (c) => {
      await c.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
      await c.query(`CREATE DATABASE "${dbName}"`);
    });
  }, 60_000);

  afterAll(async () => {
    await admin((c) => c.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`));
  });

  it('applies, reverts and re-applies to the same schema', async () => {
    deploy();
    const db = new Client({ connectionString: url.toString() });
    await db.connect();
    try {
      const before = await schemaFingerprint(db);
      const applied = async () =>
        (
          await db.query<{ migration_name: string }>(
            'SELECT migration_name FROM _prisma_migrations ORDER BY 1',
          )
        ).rows.map((r) => r.migration_name);
      const all = await applied();

      const reversible = readdirSync(MIGRATIONS)
        .filter((m) => existsSync(path.join(MIGRATIONS, m, 'down.sql')))
        .sort()
        .reverse();
      expect(reversible).toContain('20261212200000_phase7_foundation');

      for (const m of reversible) {
        await db.query('BEGIN');
        await db.query(readFileSync(path.join(MIGRATIONS, m, 'down.sql'), 'utf8'));
        await db.query('COMMIT');
      }
      expect(await applied()).toEqual(all.filter((m) => !reversible.includes(m)));
      const tables = await db.query(
        `SELECT to_regclass('public.step_submissions') AS t, to_regclass('public.decisions') AS d`,
      );
      expect(tables.rows[0]).toEqual({ t: null, d: null });

      deploy();
      expect(await applied()).toEqual(all);
      expect(await schemaFingerprint(db)).toEqual(before);
    } finally {
      await db.end();
    }
  }, 120_000);
});
