import { Module, Provider } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { AppConfig } from '../config/app-config.service';
import { InstitutionsModule } from '../institutions/institutions.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { TokenService } from './token.service';
import { PasswordHasher } from './password-hasher';
import { JwtStrategy } from './strategies/jwt.strategy';
import { GoogleStrategy } from './strategies/google.strategy';
import { GoogleAuthGuard } from './google-auth.guard';

/** Google strategy is constructed only when configured; otherwise its guard answers 501. */
const googleStrategyProvider: Provider = {
  provide: 'GOOGLE_STRATEGY',
  inject: [AppConfig],
  useFactory: (config: AppConfig) => (config.google.enabled ? new GoogleStrategy(config) : null),
};

@Module({
  imports: [
    PassportModule,
    InstitutionsModule,
    JwtModule.registerAsync({
      inject: [AppConfig],
      useFactory: (config: AppConfig) => ({
        secret: config.jwt.accessSecret,
        signOptions: { expiresIn: config.jwt.accessTtlSec, algorithm: 'HS256' },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    TokenService,
    PasswordHasher,
    JwtStrategy,
    GoogleAuthGuard,
    googleStrategyProvider,
  ],
  exports: [TokenService, PasswordHasher],
})
export class AuthModule {}
