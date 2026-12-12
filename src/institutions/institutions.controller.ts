import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { InstitutionRole } from '../generated/prisma/client';
import {
  AuthUser,
  CurrentInstitutionRoles,
  CurrentUser,
  InstitutionRoles,
  PlatformAdminOnly,
} from '../common/decorators/auth.decorators';
import { RequestId } from '../common/decorators/request-id.decorator';
import { PageQueryDto } from '../common/pagination/pagination';
import { InstitutionsService } from './institutions.service';
import { InvitationsService } from './invitations.service';
import {
  CreateInstitutionDto,
  CreateInvitationDto,
  MembersQueryDto,
  UpdateMemberRolesDto,
} from './dto/institution.dto';

const STAFF: InstitutionRole[] = ['inst_admin', 'teacher'];

@ApiTags('institutions')
@ApiBearerAuth()
@Controller('institutions')
export class InstitutionsController {
  constructor(
    private readonly institutions: InstitutionsService,
    private readonly invitations: InvitationsService,
  ) {}

  @Post()
  @PlatformAdminOnly()
  @ApiOperation({
    summary: 'Create an institution (platform admin). Then invite its first inst_admin.',
  })
  create(@Body() dto: CreateInstitutionDto, @CurrentUser() user: AuthUser) {
    return this.institutions.create(dto, user.id);
  }

  @Get(':institutionId')
  @InstitutionRoles(['learner', 'teacher', 'author', 'inst_admin'])
  get(@Param('institutionId', ParseUUIDPipe) id: string) {
    return this.institutions.get(id);
  }

  @Get(':institutionId/members')
  @InstitutionRoles(STAFF)
  @ApiOperation({ summary: 'List members. Email is visible to institution admins only.' })
  members(
    @Param('institutionId', ParseUUIDPipe) id: string,
    @Query() q: MembersQueryDto,
    @CurrentInstitutionRoles() roles: InstitutionRole[],
    @CurrentUser() user: AuthUser,
  ) {
    return this.institutions.listMembers(id, q, roles, user.isPlatformAdmin);
  }

  @Patch(':institutionId/members/:userId')
  @InstitutionRoles(['inst_admin'])
  @ApiOperation({ summary: "Replace a member's roles (audited)" })
  setRoles(
    @Param('institutionId', ParseUUIDPipe) id: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: UpdateMemberRolesDto,
    @CurrentUser() user: AuthUser,
    @RequestId() requestId?: string,
  ) {
    return this.institutions.setMemberRoles(id, userId, dto.roles, user.id, requestId);
  }

  @Delete(':institutionId/members/:userId')
  @HttpCode(204)
  @InstitutionRoles(['inst_admin'])
  async removeMember(
    @Param('institutionId', ParseUUIDPipe) id: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() user: AuthUser,
    @RequestId() requestId?: string,
  ) {
    await this.institutions.removeMember(id, userId, user.id, requestId);
  }

  @Post(':institutionId/invitations')
  @InstitutionRoles(STAFF)
  @ApiOperation({
    summary: 'Create an email or link invitation. The token is shown only once.',
    description: 'inst_admin may invite any role; teachers may invite learners only.',
  })
  invite(
    @Param('institutionId', ParseUUIDPipe) id: string,
    @Body() dto: CreateInvitationDto,
    @CurrentUser() user: AuthUser,
    @CurrentInstitutionRoles() roles: InstitutionRole[],
  ) {
    return this.invitations.create(id, dto, {
      id: user.id,
      roles,
      isPlatformAdmin: user.isPlatformAdmin,
    });
  }

  @Get(':institutionId/invitations')
  @InstitutionRoles(STAFF)
  listInvitations(@Param('institutionId', ParseUUIDPipe) id: string, @Query() q: PageQueryDto) {
    return this.invitations.list(id, q);
  }

  @Delete(':institutionId/invitations/:invitationId')
  @HttpCode(204)
  @InstitutionRoles(STAFF)
  async revokeInvitation(
    @Param('institutionId', ParseUUIDPipe) id: string,
    @Param('invitationId', ParseUUIDPipe) invitationId: string,
    @CurrentUser() user: AuthUser,
  ) {
    await this.invitations.revoke(id, invitationId, user.id);
  }
}
