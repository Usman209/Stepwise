import { Body, Controller, Get, HttpCode, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiExcludeEndpoint, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { AppConfig } from '../config/app-config.service';
import { AUTH_THROTTLE, SESSION_THROTTLE } from '../common/rate-limit';
import { AuthUser, CurrentUser, Public } from '../common/decorators/auth.decorators';
import { AuthService, GoogleIdentity } from './auth.service';
import { TokenService } from './token.service';
import { GoogleAuthGuard } from './google-auth.guard';
import { ExchangeCodeDto, LoginDto, RefreshDto, RegisterDto } from './dto/auth.dto';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly tokens: TokenService,
    private readonly config: AppConfig,
  ) {}

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('register')
  @ApiOperation({ summary: 'Sign up with email and password (optionally with an invite token)' })
  register(@Body() dto: RegisterDto) {
    return this.auth.register(dto);
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('login')
  @HttpCode(200)
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto);
  }

  @Public()
  @Throttle(SESSION_THROTTLE)
  @Post('refresh')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Rotate the refresh token. Reusing an old one ends all sessions in that family.',
  })
  refresh(@Body() dto: RefreshDto) {
    return this.tokens.rotate(dto.refreshToken);
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  async logout(@Body() dto: RefreshDto) {
    await this.tokens.revoke(dto.refreshToken);
  }

  @Post('logout-all')
  @HttpCode(204)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Sign out on every device' })
  async logoutAll(@CurrentUser() user: AuthUser) {
    await this.tokens.revokeAllForUser(user.id);
  }

  @Public()
  @Get('google')
  @UseGuards(GoogleAuthGuard)
  @ApiOperation({ summary: 'Start Google sign-in (browser redirect). 501 if not configured.' })
  google() {
    // Passport redirects to Google.
  }

  @Public()
  @Get('google/callback')
  @UseGuards(GoogleAuthGuard)
  @ApiExcludeEndpoint()
  async googleCallback(@Req() req: Request & { user: GoogleIdentity }, @Res() res: Response) {
    const user = await this.auth.resolveGoogleUser(req.user);
    const code = await this.tokens.createLoginCode(user.id);
    res.redirect(302, `${this.config.webUrl}/auth/callback?code=${encodeURIComponent(code)}`);
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('google/exchange')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Exchange the one-time code from the Google redirect for tokens (valid 60 s)',
  })
  exchange(@Body() dto: ExchangeCodeDto) {
    return this.auth.exchangeLoginCode(dto.code);
  }
}
