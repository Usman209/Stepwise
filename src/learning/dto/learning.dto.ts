import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsOptional,
  IsString,
  IsUrl,
  Length,
  ValidateIf,
} from 'class-validator';

export class AttemptDto {
  @ApiProperty({ description: 'What you tried and what happened', minLength: 3, maxLength: 4000 })
  @IsString()
  @Length(3, 4000)
  description!: string;

  @ApiPropertyOptional({
    description: 'Command output or error text (secrets are removed)',
    maxLength: 4000,
  })
  @IsOptional()
  @IsString()
  @Length(1, 4000)
  output?: string;
}

export class HintRequestDto {
  @ApiPropertyOptional({
    description: 'Optional question for the mentor; without one you get the next authored hint',
    maxLength: 1000,
  })
  @IsOptional()
  @IsString()
  @Length(1, 1000)
  question?: string;
}

export class MentorMessageDto {
  @ApiProperty({ minLength: 1, maxLength: 1000 })
  @IsString()
  @Length(1, 1000)
  message!: string;
}

/** Input for an automated check. Which field is required depends on the step's check type. */
export class CheckInputDto {
  @ApiPropertyOptional({
    description: 'quiz: selected option indexes per question, e.g. [[1],[0,2]]',
    type: 'array',
    items: { type: 'array', items: { type: 'integer' } },
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsArray({ each: true })
  answers?: number[][];

  @ApiPropertyOptional({ description: 'url: your deployed URL (http or https)' })
  @IsOptional()
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true, require_tld: false })
  @Length(1, 2000)
  url?: string;

  @ApiPropertyOptional({ description: 'github: https://github.com/<owner>/<repo>' })
  @IsOptional()
  @IsUrl({
    protocols: ['https'],
    require_protocol: true,
    host_whitelist: ['github.com', 'www.github.com'],
  })
  @Length(1, 300)
  repoUrl?: string;
}

/** Each answer list must hold small option indexes; validated per item because nested arrays escape decorators. */
export function validQuizAnswers(a: unknown): a is number[][] {
  return (
    Array.isArray(a) &&
    a.length <= 20 &&
    a.every(
      (q) =>
        Array.isArray(q) &&
        q.length <= 6 &&
        q.every((n) => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 5),
    )
  );
}

export class SubmissionDto {
  @ApiProperty({
    description: 'Explain what you did and how it meets the rubric',
    minLength: 10,
    maxLength: 8000,
  })
  @IsString()
  @Length(10, 8000)
  body!: string;

  @ApiPropertyOptional({ description: 'Link to your work (repo, deployed app, screenshot)' })
  @IsOptional()
  @ValidateIf((_o, v) => v !== '')
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @Length(1, 2000)
  url?: string;
}
