import { Module } from '@nestjs/common';
import { LearningModule } from '../learning/learning.module';
import { AiBudgetService } from './ai-budget.service';
import { MentorController } from './mentor.controller';
import { MentorService } from './mentor.service';

@Module({
  imports: [LearningModule],
  controllers: [MentorController],
  providers: [MentorService, AiBudgetService],
})
export class AiMentorModule {}
