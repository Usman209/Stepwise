import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import { InstitutionRole } from '../../generated/prisma/client';

export interface AuthUser {
  id: string;
  isPlatformAdmin: boolean;
}

export const IS_PUBLIC = 'isPublic';
/** Skip the global JWT guard for this route. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

export const PLATFORM_ADMIN_ONLY = 'platformAdminOnly';
export const PlatformAdminOnly = () => SetMetadata(PLATFORM_ADMIN_ONLY, true);

export interface InstitutionRoleRequirement {
  roles: InstitutionRole[];
  /** Name of the route param holding the institution id. */
  param: string;
}
export const INSTITUTION_ROLES = 'institutionRoles';
/**
 * Require one of `roles` in the institution named by the route param.
 * Platform admins always pass.
 */
export const InstitutionRoles = (roles: InstitutionRole[], param = 'institutionId') =>
  SetMetadata(INSTITUTION_ROLES, { roles, param } satisfies InstitutionRoleRequirement);

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
  return ctx.switchToHttp().getRequest<{ user: AuthUser }>().user;
});

/** Roles the current user holds in the institution checked by the guard. */
export const CurrentInstitutionRoles = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): InstitutionRole[] =>
    ctx.switchToHttp().getRequest<{ institutionRoles?: InstitutionRole[] }>().institutionRoles ??
    [],
);
