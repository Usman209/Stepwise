import { createTestApp, resetDb } from './utils';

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
});
