import { JwtService } from '@nestjs/jwt';
import { AppConfig } from '../config/app-config.service';
import { PrismaService } from '../prisma/prisma.service';
import { AppException } from '../common/errors/app.exception';
import { TokenService } from './token.service';

const config = {
  jwt: {
    accessSecret: 'a'.repeat(32),
    refreshSecret: 'r'.repeat(32),
    accessTtlSec: 900,
    refreshTtlSec: 3600,
  },
} as unknown as AppConfig;

function setup(row: Record<string, unknown> | null, claimCount = 1) {
  const prisma = {
    refreshToken: {
      findUnique: jest.fn().mockResolvedValue(row),
      updateMany: jest.fn().mockResolvedValue({ count: claimCount }),
      create: jest.fn().mockResolvedValue({}),
    },
  };
  const jwt = { signAsync: jest.fn().mockResolvedValue('access.jwt') } as unknown as JwtService;
  const svc = new TokenService(prisma as unknown as PrismaService, jwt, config);
  return { svc, prisma };
}

const user = { id: 'u1', isPlatformAdmin: false, deletedAt: null };
const future = new Date(Date.now() + 60_000);

describe('TokenService.rotate', () => {
  it('issues a new pair in the same family and revokes the old token', async () => {
    const { svc, prisma } = setup({
      id: 't1',
      familyId: 'f1',
      revokedAt: null,
      expiresAt: future,
      user,
    });
    const pair = await svc.rotate('presented-token');
    expect(pair.accessToken).toBe('access.jwt');
    expect(pair.refreshToken).not.toBe('presented-token');
    expect(prisma.refreshToken.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ familyId: 'f1', userId: 'u1' }),
    });
  });

  it('revokes the whole family when a rotated token is reused', async () => {
    const { svc, prisma } = setup({
      id: 't1',
      familyId: 'f1',
      revokedAt: new Date(),
      expiresAt: future,
      user,
    });
    await expect(svc.rotate('stolen')).rejects.toMatchObject({ code: 'REFRESH_TOKEN_INVALID' });
    expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { familyId: 'f1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(prisma.refreshToken.create).not.toHaveBeenCalled();
  });

  it('treats a lost race (parallel refresh) as reuse', async () => {
    const { svc, prisma } = setup(
      { id: 't1', familyId: 'f1', revokedAt: null, expiresAt: future, user },
      0,
    );
    await expect(svc.rotate('raced')).rejects.toBeInstanceOf(AppException);
    expect(prisma.refreshToken.create).not.toHaveBeenCalled();
  });

  it('rejects unknown, expired, and deleted-user tokens', async () => {
    await expect(setup(null).svc.rotate('x')).rejects.toMatchObject({
      code: 'REFRESH_TOKEN_INVALID',
    });
    await expect(
      setup({ id: 't', familyId: 'f', revokedAt: null, expiresAt: new Date(0), user }).svc.rotate(
        'x',
      ),
    ).rejects.toMatchObject({ code: 'REFRESH_TOKEN_INVALID' });
    await expect(
      setup({
        id: 't',
        familyId: 'f',
        revokedAt: null,
        expiresAt: future,
        user: { ...user, deletedAt: new Date() },
      }).svc.rotate('x'),
    ).rejects.toMatchObject({ code: 'REFRESH_TOKEN_INVALID' });
  });

  it('stores only a hash, never the raw refresh token', async () => {
    const { svc, prisma } = setup(null);
    const pair = await svc.issue({ id: 'u1', isPlatformAdmin: false });
    const stored = (prisma.refreshToken.create.mock.calls[0][0] as { data: { tokenHash: string } })
      .data.tokenHash;
    expect(stored).not.toContain(pair.refreshToken);
    expect(stored).toMatch(/^[0-9a-f]{64}$/);
  });
});
