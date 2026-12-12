import { Module } from '@nestjs/common';
import { ContentModule } from '../content/content.module';
import { AiAuthoringController } from './ai-authoring.controller';
import { AiAuthoringService } from './ai-authoring.service';

@Module({
  imports: [ContentModule],
  controllers: [AiAuthoringController],
  providers: [AiAuthoringService],
})
export class AiAuthoringModule {}
