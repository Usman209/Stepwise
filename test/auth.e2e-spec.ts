import { bearer, createTestApp, PASSWORD, resetDb } from './utils';

describe('Auth (e2e)', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;

  beforeAll(async () => {
    ctx = await createTestApp();
  });
  beforeEach(() => resetDb(ctx.prisma));
  afterAll(() => ctx.app.close());

  const register = (email = 'sara@test.local') =>
    ctx
      .http()
      .post('/api/v1/auth/register')
      .send({ email, password: PASSWORD, displayName: 'Sara' });

  it('registers, returns tokens, and serves /me', async () => {
    const res = await register('Sara@Test.Local');
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      user: { displayName: 'Sara', locale: 'en' },
      accessTokenExpiresIn: 900,
    });
    expect(res.body.user).not.toHaveProperty('passwordHash');

    const me = await ctx.http().get('/api/v1/me').set(bearer(res.body.accessToken));
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({ email: 'sara@test.local', dir: 'ltr', institutions: [] });
  });

  it('rejects duplicate email with EMAIL_TAKEN', async () => {
    await register();
    const res = await register();
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EMAIL_TAKEN');
  });

  it('logs in; wrong password and unknown user give the same error', async () => {
    await register();
    const ok = await ctx
      .http()
      .post('/api/v1/auth/login')
      .send({ email: 'sara@test.local', password: PASSWORD });
    expect(ok.status).toBe(200);

    const wrong = await ctx
      .http()
      .post('/api/v1/auth/login')
      .send({ email: 'sara@test.local', password: 'nope-nope-nope' });
    const unknown = await ctx
      .http()
      .post('/api/v1/auth/login')
      .send({ email: 'ghost@test.local', password: 'nope-nope-nope' });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(unknown.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('rotates refresh tokens and kills the family when an old one is reused', async () => {
    const { body: first } = await register();
    const r1 = await ctx
      .http()
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: first.refreshToken });
    expect(r1.status).toBe(200);
    expect(r1.body.refreshToken).not.toBe(first.refreshToken);

    // Attacker replays the old token -> rejected, and the legitimate new token dies too.
    const replay = await ctx
      .http()
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: first.refreshToken });
    expect(replay.status).toBe(401);
    const victim = await ctx
      .http()
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: r1.body.refreshToken });
    expect(victim.status).toBe(401);
  });

  it('logout revokes the session', async () => {
    const { body } = await register();
    await ctx
      .http()
      .post('/api/v1/auth/logout')
      .send({ refreshToken: body.refreshToken })
      .expect(204);
    await ctx
      .http()
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: body.refreshToken })
      .expect(401);
  });

  it('updates profile and switches to RTL for Urdu', async () => {
    const { body } = await register();
    const res = await ctx
      .http()
      .patch('/api/v1/me')
      .set(bearer(body.accessToken))
      .send({ locale: 'ur', displayName: '  Sara K ' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ locale: 'ur', dir: 'rtl', displayName: 'Sara K' });
  });

  it('validates input with a consistent, localized error format', async () => {
    const res = await ctx
      .http()
      .post('/api/v1/auth/register')
      .set('Accept-Language', 'ur')
      .send({ email: 'bad', password: 'short', displayName: 'x', isPlatformAdmin: true });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
    expect(res.body.error.requestId).toEqual(expect.any(String));
    const fields = res.body.error.details.map((d: { field: string }) => d.field);
    expect(fields).toEqual(expect.arrayContaining(['email', 'password', 'isPlatformAdmin']));
    expect(res.body.error.message).not.toMatch(/[a-z]/i); // Urdu text
  });

  it('rejects requests without or with a forged token', async () => {
    await ctx.http().get('/api/v1/me').expect(401);
    await ctx
      .http()
      .get('/api/v1/me')
      .set(bearer('eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4IiwicGEiOnRydWV9.forged'))
      .expect(401);
  });

  it('answers 501 FEATURE_DISABLED for Google login when not configured', async () => {
    const res = await ctx.http().get('/api/v1/auth/google');
    expect(res.status).toBe(501);
    expect(res.body.error.code).toBe('FEATURE_DISABLED');
  });

  it('exposes health and echoes a request id', async () => {
    const res = await ctx.http().get('/api/v1/health').set('X-Request-Id', 'test-req-12345');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', db: 'up' });
    expect(res.headers['x-request-id']).toBe('test-req-12345');
  });

  it('protects /metrics with a token', async () => {
    await ctx.http().get('/api/v1/metrics').expect(401);
    const res = await ctx.http().get('/api/v1/metrics').set(bearer(process.env.METRICS_TOKEN!));
    expect(res.status).toBe(200);
    expect(res.text).toContain('http_request_duration_seconds');
  });
});
