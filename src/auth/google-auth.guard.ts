import { ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Request, Response } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { AppConfig } from '../config/app-config.service';
import { AppException } from '../common/errors/app.exception';
import { randomToken } from '../common/crypto/tokens';

const STATE_COOKIE = 'sw_oauth_state';

/**
 * Google OAuth with a CSRF `state` bound to a short-lived httpOnly cookie.
 * Returns FEATURE_DISABLED when Google credentials are not configured.
 */
@Injectable()
export class GoogleAuthGuard extends AuthGuard('google') {
  constructor(private readonly config: AppConfig) {
    super();
  }

  override async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (!this.config.google.enabled)
      throw new AppException('FEATURE_DISABLED', HttpStatus.NOT_IMPLEMENTED);
    const req = ctx.switchToHttp().getRequest<Request>();
    const res = ctx.switchToHttp().getResponse<Response>();

    if (req.path.endsWith('/callback')) {
      const expected = String(req.cookies?.[STATE_COOKIE] ?? '');
      const got = typeof req.query.state === 'string' ? req.query.state : '';
      res.clearCookie(STATE_COOKIE, { path: '/api/v1/auth/google' });
      if (
        !expected ||
        expected.length !== got.length ||
        !timingSafeEqual(Buffer.from(expected), Buffer.from(got))
      ) {
        throw AppException.unauthenticated('INVALID_CREDENTIALS');
      }
    }
    return (await super.canActivate(ctx)) as boolean;
  }

  override getAuthenticateOptions(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<Request>();
    if (req.path.endsWith('/callback')) return { session: false };
    const state = randomToken(16);
    ctx
      .switchToHttp()
      .getResponse<Response>()
      .cookie(STATE_COOKIE, state, {
        httpOnly: true,
        sameSite: 'lax', // must survive the top-level redirect back from Google
        secure: this.config.isProd,
        maxAge: 10 * 60_000,
        path: '/api/v1/auth/google',
      });
    return { session: false, state };
  }
}
