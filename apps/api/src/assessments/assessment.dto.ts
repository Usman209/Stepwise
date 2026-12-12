import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsOptional,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { LTextShort } from '../common/i18n/ltext';
import { QuizQuestionDto } from '../checks/check-configs';

export class UpsertAssessmentDto {
  @ValidateNested() @Type(() => LTextShort) title!: LTextShort;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => QuizQuestionDto)
  questions!: QuizQuestionDto[];

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(120)
  timeLimitMin?: number;

  @ApiPropertyOptional({
    description: 'Post-test only: days after finishing the track before it opens',
    default: 7,
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(90)
  delayDays?: number;
}

export class SubmitAssessmentDto {
  @ApiProperty({
    description: 'Per question, the zero-based indices of the chosen options',
    example: [[1], [0, 2]],
  })
  @IsArray()
  answers!: number[][];
}
