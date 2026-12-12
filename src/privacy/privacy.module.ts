import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PrivacyController } from './privacy.controller';
import { PrivacyService } from './privacy.service';
import { RetentionService } from './retention.service';

@Module({
  imports: [AuthModule],
  controllers: [PrivacyController],
  providers: [PrivacyService, RetentionService],
})
export class PrivacyModule {}
