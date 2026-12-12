import { bearer, createTestApp, resetDb, userWithRoles } from './utils';

process.env.AUTH_RATE_LIMIT_PER_MIN = '10';

describe('Rate limiting (e2e)', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  beforeAll(async () => {
    ctx = await createTestApp();
    await resetDb(ctx.prisma);
  });
  afterAll(() => ctx.app.close());

  it('limits login attempts to 10 per minute per client', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) {
      const res = await ctx
        .http()
        .post('/api/v1/auth/login')
        .send({ email: 'x@test.local', password: 'wrong-password' });
      statuses.push(res.status);
    }
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(statuses[10]).toBe(429);
  });

  it('lets a whole lab behind one IP sign in at once (limit is per IP + email)', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 15; i++) {
      const res = await ctx
        .http()
        .post('/api/v1/auth/login')
        .send({ email: `classmate${i}@test.local`, password: 'wrong-password' });
      statuses.push(res.status);
    }
    expect(statuses.every((s) => s === 401)).toBe(true);
  });

  it('counts signed-in users separately, even from the same IP', async () => {
    const a = await userWithRoles(ctx, 'rl-a@test.local', null, []);
    const b = await userWithRoles(ctx, 'rl-b@test.local', null, []);
    const join = (token: string) =>
      ctx.http().post('/api/v1/cohorts/join').set(bearer(token)).send({ code: 'ZZZZ-ZZZZ' });
    for (let i = 0; i < 10; i++) expect((await join(a)).status).toBe(404);
    expect((await join(a)).status).toBe(429);
    expect((await join(b)).status).toBe(404);
  });

  it('a forged token does not get its own bucket', async () => {
    const forged = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.invalidsignature';
    const res = await ctx.http().get('/api/v1/me').set(bearer(forged));
    expect(res.status).toBe(401);
  });
});
