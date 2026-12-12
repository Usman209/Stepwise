import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AppException } from '../common/errors/app.exception';
import { InvitationsService } from '../institutions/invitations.service';
import { PasswordHasher } from './password-hasher';
import { TokenPair, TokenService } from './token.service';
import { LoginDto, RegisterDto } from './dto/auth.dto';

export interface GoogleIdentity {
  googleId: string;
  email: string;
  emailVerified: boolean;
  displayName: string;
}

const userSummary = { id: true, displayName: true, locale: true, isPlatformAdmin: true } as const;
export type UserSummary = Prisma.UserGetPayload<{ select: typeof userSummary }>;
export type AuthResult = TokenPair & { user: UserSummary };

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly hasher: PasswordHasher,
    private readonly tokens: TokenService,
    private readonly invitations: InvitationsService,
  ) {}

  /** Self sign-up. With an invite token, membership is granted in the same transaction. */
  async register(dto: RegisterDto): Promise<AuthResult> {
    const passwordHash = await this.hasher.hash(dto.password);
    const user = await this.prisma.$transaction(async (tx) => {
      const exists = await tx.user.findUnique({
        where: { email: dto.email },
        select: { id: true },
      });
      if (exists) throw new AppException('EMAIL_TAKEN', HttpStatus.CONFLICT);
      const created = await tx.user.create({
        data: {
          email: dto.email,
          passwordHash,
          displayName: dto.displayName,
          locale: dto.locale ?? 'en',
        },
        select: { ...userSummary, email: true },
      });
      if (dto.inviteToken) await this.invitations.accept(dto.inviteToken, created, tx);
      return created;
    });
    return this.session(user);
  }

  async login(dto: LoginDto): Promise<AuthResult> {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
      select: { ...userSummary, passwordHash: true, deletedAt: true },
    });
    if (!user || !user.passwordHash || user.deletedAt) {
      await this.hasher.verifyDummy(dto.password);
      throw AppException.unauthenticated('INVALID_CREDENTIALS');
    }
    if (!(await this.hasher.verify(user.passwordHash, dto.password))) {
      throw AppException.unauthenticated('INVALID_CREDENTIALS');
    }
    return this.session(user);
  }

  /**
   * Finds or creates the user for a Google identity. An existing password account is linked
   * only when Google says the email is verified (prevents account takeover via unverified emails).
   */
  async resolveGoogleUser(g: GoogleIdentity): Promise<{ id: string }> {
    const linked = await this.prisma.oAuthAccount.findUnique({
      where: { provider_providerAccountId: { provider: 'google', providerAccountId: g.googleId } },
      select: { user: { select: { id: true, deletedAt: true } } },
    });
    if (linked) {
      if (linked.user.deletedAt) throw AppException.unauthenticated();
      return { id: linked.user.id };
    }
    if (!g.emailVerified) throw AppException.unauthenticated('INVALID_CREDENTIALS');

    const email = g.email.toLowerCase();
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({
        where: { email },
        select: { id: true, deletedAt: true },
      });
      if (existing?.deletedAt) throw AppException.unauthenticated();
      const user =
        existing ??
        (await tx.user.create({
          data: { email, displayName: g.displayName.slice(0, 80) || email.split('@')[0] },
          select: { id: true },
        }));
      await tx.oAuthAccount.create({
        data: { userId: user.id, provider: 'google', providerAccountId: g.googleId },
      });
      return { id: user.id };
    });
  }

  async exchangeLoginCode(code: string): Promise<AuthResult> {
    const { id } = await this.tokens.consumeLoginCode(code);
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id }, select: userSummary });
    return this.session(user);
  }

  private async session(user: UserSummary): Promise<AuthResult> {
    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    const tokens = await this.tokens.issue(user);
    return {
      ...tokens,
      user: {
        id: user.id,
        displayName: user.displayName,
        locale: user.locale,
        isPlatformAdmin: user.isPlatformAdmin,
      },
    };
  }
}
