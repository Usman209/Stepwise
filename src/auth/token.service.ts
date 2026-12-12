import { HttpStatus, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AppConfig } from '../config/app-config.service';
import { AppException } from '../common/errors/app.exception';
import { hashToken, randomToken } from '../common/crypto/tokens';

export interface AccessPayload {
  sub: string;
  pa: boolean; // platform admin
}

export interface TokenPair {
  accessToken: string;
  accessTokenExpiresIn: number;
  refreshToken: string;
  refreshTokenExpiresIn: number;
}

/**
 * Access tokens: short-lived JWTs (stateless).
 * Refresh tokens: opaque random strings, stored as HMAC hashes, rotated on every use.
 * Presenting an already-rotated refresh token revokes the whole family (theft detection).
 */
@Injectable()
export class TokenService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: AppConfig,
  ) {}

  private hash(token: string) {
    return hashToken(token, this.config.jwt.refreshSecret);
  }

  async issue(
    user: { id: string; isPlatformAdmin: boolean },
    familyId: string = randomUUID(),
  ): Promise<TokenPair> {
    const { accessTtlSec, refreshTtlSec } = this.config.jwt;
    const accessToken = await this.jwt.signAsync({
      sub: user.id,
      pa: user.isPlatformAdmin,
    } satisfies AccessPayload);
    const refreshToken = randomToken();
    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        familyId,
        tokenHash: this.hash(refreshToken),
        expiresAt: new Date(Date.now() + refreshTtlSec * 1000),
      },
    });
    return {
      accessToken,
      accessTokenExpiresIn: accessTtlSec,
      refreshToken,
      refreshTokenExpiresIn: refreshTtlSec,
    };
  }

  async rotate(presented: string): Promise<TokenPair> {
    const invalid = () => new AppException('REFRESH_TOKEN_INVALID', HttpStatus.UNAUTHORIZED);
    const row = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: this.hash(presented) },
      include: { user: { select: { id: true, isPlatformAdmin: true, deletedAt: true } } },
    });
    if (!row) throw invalid();

    if (row.revokedAt) {
      // Reuse of a rotated token: assume theft, end every session in this family.
      await this.revokeFamily(row.familyId);
      throw invalid();
    }
    if (row.expiresAt <= new Date() || row.user.deletedAt) throw invalid();

    // Atomic claim so two parallel refreshes with the same token can't both succeed.
    const claimed = await this.prisma.refreshToken.updateMany({
      where: { id: row.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (claimed.count !== 1) {
      await this.revokeFamily(row.familyId);
      throw invalid();
    }
    return this.issue(row.user, row.familyId);
  }

  /** Logout: revokes the presented token's family. Unknown tokens are ignored (idempotent). */
  async revoke(presented: string): Promise<void> {
    const row = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: this.hash(presented) },
      select: { familyId: true },
    });
    if (row) await this.revokeFamily(row.familyId);
  }

  async revokeAllForUser(userId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  private async revokeFamily(familyId: string) {
    await this.prisma.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  // ---- One-time login codes (Google redirect → web app → token exchange) ----

  async createLoginCode(userId: string): Promise<string> {
    const code = randomToken();
    await this.prisma.loginCode.create({
      data: { userId, codeHash: this.hash(code), expiresAt: new Date(Date.now() + 60_000) },
    });
    return code;
  }

  async consumeLoginCode(code: string): Promise<{ id: string; isPlatformAdmin: boolean }> {
    const row = await this.prisma.loginCode.findUnique({ where: { codeHash: this.hash(code) } });
    if (!row || row.usedAt || row.expiresAt <= new Date())
      throw AppException.unauthenticated('INVALID_CREDENTIALS');
    const claimed = await this.prisma.loginCode.updateMany({
      where: { id: row.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (claimed.count !== 1) throw AppException.unauthenticated('INVALID_CREDENTIALS');
    const user = await this.prisma.user.findUnique({
      where: { id: row.userId },
      select: { id: true, isPlatformAdmin: true, deletedAt: true },
    });
    if (!user || user.deletedAt) throw AppException.unauthenticated('INVALID_CREDENTIALS');
    return user;
  }
}
