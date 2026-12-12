import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, IsUUID, Length } from 'class-validator';

export class ReviewDto {
  @ApiProperty({ enum: ['approved', 'changes_requested'] })
  @IsIn(['approved', 'changes_requested'])
  decision!: 'approved' | 'changes_requested';

  @ApiProperty({
    description: 'Specific, kind feedback against the rubric',
    minLength: 3,
    maxLength: 4000,
  })
  @IsString()
  @Length(3, 4000)
  feedback!: string;
}

export class QueueQueryDto {
  @IsOptional() @IsUUID() cohortId?: string;
  @IsOptional() @IsIn(['pending', 'all']) status?: 'pending' | 'all';
}
