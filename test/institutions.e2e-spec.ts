import { bearer, createPlatformAdmin, createTestApp, PASSWORD, resetDb } from './utils';

// Many sign-ups from one test IP: lift the auth limit here (rate-limit.e2e-spec covers the real limit).
process.env.AUTH_RATE_LIMIT_PER_MIN = '1000';

describe('Institutions, RBAC and invitations (e2e)', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let rootToken: string;
  let instId: string;

  const login = async (email: string) =>
    (await ctx.http().post('/api/v1/auth/login').send({ email, password: PASSWORD }).expect(200))
      .body.accessToken as string;

  const signUp = async (email: string, inviteToken?: string) => {
    const res = await ctx
      .http()
      .post('/api/v1/auth/register')
      .send({ email, password: PASSWORD, displayName: email.split('@')[0], inviteToken });
    return res;
  };

  const invite = (token: string, body: Record<string, unknown>) =>
    ctx.http().post(`/api/v1/institutions/${instId}/invitations`).set(bearer(token)).send(body);

  beforeAll(async () => {
    ctx = await createTestApp();
  });
  beforeEach(async () => {
    await resetDb(ctx.prisma);
    await createPlatformAdmin(ctx.prisma);
    rootToken = await login('root@test.local');
    const res = await ctx
      .http()
      .post('/api/v1/institutions')
      .set(bearer(rootToken))
      .send({ name: 'Test Uni', slug: 'test-uni' });
    expect(res.status).toBe(201);
    instId = res.body.id;
  });
  afterAll(() => ctx.app.close());

  /** Platform admin invites an inst_admin, who signs up with the token. */
  async function makeInstAdmin() {
    const inv = await invite(rootToken, { role: 'inst_admin', email: 'boss@test.local' });
    expect(inv.status).toBe(201);
    const res = await signUp('boss@test.local', inv.body.token);
    expect(res.status).toBe(201);
    return res.body.accessToken as string;
  }

  it('only platform admins can create institutions', async () => {
    const { body } = await signUp('nobody@test.local');
    const res = await ctx
      .http()
      .post('/api/v1/institutions')
      .set(bearer(body.accessToken))
      .send({ name: 'X', slug: 'x-uni' });
    expect(res.status).toBe(403);
  });

  it('email invite: joins on sign-up; wrong email is refused; single use', async () => {
    const inv = await invite(rootToken, { role: 'teacher', email: 'teacher@test.local' });
    expect(inv.body.url).toContain(`/invite/${inv.body.token}`);

    const preview = await ctx.http().get(`/api/v1/invitations/${inv.body.token}`);
    expect(preview.body).toMatchObject({
      role: 'teacher',
      emailRestricted: true,
      institution: { name: 'Test Uni' },
    });
    expect(JSON.stringify(preview.body)).not.toContain('teacher@test.local');

    const wrong = await signUp('intruder@test.local', inv.body.token);
    expect(wrong.status).toBe(403);
    expect(wrong.body.error.code).toBe('INVITATION_EMAIL_MISMATCH');
    // The failed sign-up was rolled back entirely.
    expect(await ctx.prisma.user.count({ where: { email: 'intruder@test.local' } })).toBe(0);

    const ok = await signUp('teacher@test.local', inv.body.token);
    expect(ok.status).toBe(201);
    const me = await ctx.http().get('/api/v1/me').set(bearer(ok.body.accessToken));
    expect(me.body.institutions).toEqual([
      { institution: expect.objectContaining({ id: instId }), roles: ['teacher'] },
    ]);

    const again = await ctx.http().get(`/api/v1/invitations/${inv.body.token}`);
    expect(again.status).toBe(410);
  });

  it('link invite: enforces maxUses even under concurrent accepts', async () => {
    const admin = await makeInstAdmin();
    const inv = await invite(admin, { role: 'learner', maxUses: 2 });
    const tokens = await Promise.all(
      ['a', 'b', 'c', 'd'].map(
        async (n) => (await signUp(`${n}@test.local`)).body.accessToken as string,
      ),
    );
    const results = await Promise.all(
      tokens.map((t) =>
        ctx.http().post(`/api/v1/invitations/${inv.body.token}/accept`).set(bearer(t)),
      ),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(2);
    expect(
      await ctx.prisma.membership.count({ where: { institutionId: instId, role: 'learner' } }),
    ).toBe(2);
  });

  it('teachers may invite learners but not other staff', async () => {
    const admin = await makeInstAdmin();
    const tInv = await invite(admin, { role: 'teacher', email: 't@test.local' });
    const teacher = (await signUp('t@test.local', tInv.body.token)).body.accessToken as string;

    expect((await invite(teacher, { role: 'learner' })).status).toBe(201);
    expect((await invite(teacher, { role: 'teacher' })).status).toBe(403);
    expect((await invite(teacher, { role: 'inst_admin' })).status).toBe(403);
  });

  it('learners cannot list members; teachers see members without emails; admins see emails', async () => {
    const admin = await makeInstAdmin();
    const lInv = await invite(admin, { role: 'learner', email: 'l@test.local' });
    const learner = (await signUp('l@test.local', lInv.body.token)).body.accessToken as string;
    const tInv = await invite(admin, { role: 'teacher', email: 't@test.local' });
    const teacher = (await signUp('t@test.local', tInv.body.token)).body.accessToken as string;

    await ctx.http().get(`/api/v1/institutions/${instId}/members`).set(bearer(learner)).expect(403);

    const asTeacher = await ctx
      .http()
      .get(`/api/v1/institutions/${instId}/members`)
      .set(bearer(teacher))
      .expect(200);
    expect(asTeacher.body.items.every((m: { user: object }) => !('email' in m.user))).toBe(true);

    const asAdmin = await ctx
      .http()
      .get(`/api/v1/institutions/${instId}/members?limit=2`)
      .set(bearer(admin))
      .expect(200);
    expect(asAdmin.body.items).toHaveLength(2);
    expect(asAdmin.body.items[0].user.email).toEqual(expect.any(String));
    expect(asAdmin.body.nextCursor).toEqual(expect.any(String));
  });

  it('a member of another institution has no access', async () => {
    await makeInstAdmin();
    const other = await ctx
      .http()
      .post('/api/v1/institutions')
      .set(bearer(rootToken))
      .send({ name: 'Other', slug: 'other' });
    const inv = await ctx
      .http()
      .post(`/api/v1/institutions/${other.body.id}/invitations`)
      .set(bearer(rootToken))
      .send({ role: 'inst_admin', email: 'x@test.local' });
    const outsider = (await signUp('x@test.local', inv.body.token)).body.accessToken as string;
    await ctx
      .http()
      .get(`/api/v1/institutions/${instId}/members`)
      .set(bearer(outsider))
      .expect(403);
    await ctx.http().get(`/api/v1/institutions/${instId}`).set(bearer(outsider)).expect(403);
  });

  it('role changes are audited and the last admin cannot be removed', async () => {
    const admin = await makeInstAdmin();
    const me = await ctx.http().get('/api/v1/me').set(bearer(admin));
    const adminId = me.body.id as string;

    const demote = await ctx
      .http()
      .patch(`/api/v1/institutions/${instId}/members/${adminId}`)
      .set(bearer(admin))
      .send({ roles: ['teacher'] });
    expect(demote.status).toBe(409);
    expect(demote.body.error.code).toBe('LAST_ADMIN');
    await ctx
      .http()
      .delete(`/api/v1/institutions/${instId}/members/${adminId}`)
      .set(bearer(admin))
      .expect(409);

    const add = await ctx
      .http()
      .patch(`/api/v1/institutions/${instId}/members/${adminId}`)
      .set(bearer(admin))
      .send({ roles: ['inst_admin', 'teacher'] });
    expect(add.status).toBe(200);
    const audit = await ctx.prisma.auditLog.findFirst({
      where: { action: 'membership.roles_changed', subjectId: adminId },
    });
    expect(audit?.meta).toMatchObject({ from: ['inst_admin'], to: ['inst_admin', 'teacher'] });
    expect(audit?.requestId).toEqual(expect.any(String));
  });

  it('revoked invitations cannot be used', async () => {
    const inv = await invite(rootToken, { role: 'learner' });
    await ctx
      .http()
      .delete(`/api/v1/institutions/${instId}/invitations/${inv.body.id}`)
      .set(bearer(rootToken))
      .expect(204);
    const res = await signUp('late@test.local', inv.body.token);
    expect(res.status).toBe(410);
  });
});
