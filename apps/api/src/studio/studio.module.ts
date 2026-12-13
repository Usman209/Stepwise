import { Module } from '@nestjs/common';
import { ContentModule } from '../content/content.module';
import { StudioController } from './studio.controller';
import { QuestionBankService } from './question-bank.service';
import { StudioService } from './studio.service';

/** Phase 7a: the visual step builder's API. Content editing rules come from ContentModule. */
@Module({
  imports: [ContentModule],
  controllers: [StudioController],
  providers: [StudioService, QuestionBankService],
})
export class StudioModule {}
