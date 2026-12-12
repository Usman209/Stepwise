import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '../../prisma/prisma.service';
import { AppException } from '../errors/app.exception';
import {
  AuthUser,
  INSTITUTION_ROLES,
  InstitutionRoleRequirement,
  PLATFORM_ADMIN_ONLY,
} from '../decorators/auth.decorators';
import { InstitutionRole } from '../../generated/prisma/client';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Global RBAC guard. Roles are read from the database on each request (not from the JWT),
 * so removing a member takes effect immediately.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    const adminOnly = this.reflector.getAllAndOverride<boolean>(PLATFORM_ADMIN_ONLY, targets);
    const req = this.reflector.getAllAndOverride<InstitutionRoleRequirement>(
      INSTITUTION_ROLES,
      targets,
    );
    if (!adminOnly && !req) return true;

    const request = ctx.switchToHttp().getRequest<{
      user?: AuthUser;
      params: Record<string, string>;
      institutionRoles?: InstitutionRole[];
    }>();
    const user = request.user;
    if (!user) throw AppException.unauthenticated();

    if (adminOnly) {
      if (!user.isPlatformAdmin) throw AppException.forbidden();
      return true;
    }

    const institutionId = request.params[req.param];
    if (!institutionId || !UUID_RE.test(institutionId)) throw AppException.notFound();

    const memberships = await this.prisma.membership.findMany({
      where: { userId: user.id, institutionId },
      select: { role: true },
    });
    request.institutionRoles = memberships.map((m) => m.role);

    if (user.isPlatformAdmin) return true;
    if (!request.institutionRoles.some((r) => req.roles.includes(r)))
      throw AppException.forbidden();
    return true;
  }
}
