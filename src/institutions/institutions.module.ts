import { Module } from '@nestjs/common';
import { InstitutionsController } from './institutions.controller';
import { InstitutionsService } from './institutions.service';
import { InvitationsController } from './invitations.controller';
import { InvitationsService } from './invitations.service';

@Module({
  controllers: [InstitutionsController, InvitationsController],
  providers: [InstitutionsService, InvitationsService],
  exports: [InvitationsService],
})
export class InstitutionsModule {}
