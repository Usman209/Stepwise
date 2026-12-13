import { Module } from '@nestjs/common';
import { SubmissionService } from './submission.service';

/** Phase 7 submission lifecycle. No HTTP routes yet: Phase 7b adds them on top of this service. */
@Module({ providers: [SubmissionService], exports: [SubmissionService] })
export class SubmissionsModule {}
