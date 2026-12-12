import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '../../prisma/prisma.service';
import { INSTITUTION_ROLES, PLATFORM_ADMIN_ONLY } from '../decorators/auth.decorators';
import { RolesGuard } from './roles.guard';

const INST = '01a2681b-2718-777a-b369-1951232c10b6';

function run(
  meta: Record<string, unknown>,
  user: unknown,
  roles: string[] = [],
  params = { institutionId: INST },
) {
  const reflector = { getAllAndOverride: (key: string) => meta[key] } as unknown as Reflector;
  const prisma = {
    membership: { findMany: jest.fn().mockResolvedValue(roles.map((role) => ({ role }))) },
  };
  const req: Record<string, unknown> = { user, params };
  const ctx = {
    getHandler: () => null,
    getClass: () => null,
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
  return {
    result: new RolesGuard(reflector, prisma as unknown as PrismaService).canActivate(ctx),
    req,
  };
}

const learner = { id: 'u1', isPlatformAdmin: false };
const admin = { id: 'a1', isPlatformAdmin: true };
const needTeacher = {
  [INSTITUTION_ROLES]: { roles: ['teacher', 'inst_admin'], param: 'institutionId' },
};

describe('RolesGuard', () => {
  it('passes routes without role metadata', async () => {
    await expect(run({}, learner).result).resolves.toBe(true);
  });

  it('allows a member holding a required role and exposes their roles', async () => {
    const { result, req } = run(needTeacher, learner, ['teacher']);
    await expect(result).resolves.toBe(true);
    expect(req.institutionRoles).toEqual(['teacher']);
  });

  it('forbids a member without a required role', async () => {
    await expect(run(needTeacher, learner, ['learner']).result).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });

  it('forbids non-members', async () => {
    await expect(run(needTeacher, learner, []).result).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('lets platform admins through institution checks', async () => {
    await expect(run(needTeacher, admin, []).result).resolves.toBe(true);
  });

  it('returns NOT_FOUND for a malformed institution id (no DB query)', async () => {
    await expect(
      run(needTeacher, learner, ['teacher'], { institutionId: 'nope' }).result,
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('enforces platform-admin-only routes', async () => {
    await expect(run({ [PLATFORM_ADMIN_ONLY]: true }, learner).result).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(run({ [PLATFORM_ADMIN_ONLY]: true }, admin).result).resolves.toBe(true);
  });
});
