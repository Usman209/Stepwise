import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, Length } from 'class-validator';
import { Sanitize } from '../validation/transforms';

/** Localized text stored as JSONB. English is required; Urdu is optional per field. */
export interface LText {
  en: string;
  ur?: string;
}

function ltextClass(max: number) {
  class LTextOfLength {
    @ApiProperty({ maxLength: max })
    @Sanitize()
    @IsString()
    @Length(1, max)
    en!: string;

    @ApiPropertyOptional({ maxLength: max, description: 'Urdu (rendered right-to-left)' })
    @IsOptional()
    @Sanitize()
    @IsString()
    @Length(1, max)
    ur?: string;
  }
  return LTextOfLength;
}

/** Short labels: titles, options. */
export class LTextShort extends ltextClass(200) {}
/** Paragraphs: goals, symptoms, hints. */
export class LTextMedium extends ltextClass(2000) {}
/** Long bodies: task descriptions, "why" explanations. */
export class LTextLong extends ltextClass(8000) {}

/** Pick the requested language, falling back to English. */
export function localize(t: LText | null | undefined, lang: 'en' | 'ur'): string {
  if (!t) return '';
  return (lang === 'ur' && t.ur) || t.en;
}
