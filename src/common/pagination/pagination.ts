import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';

/** Cursor pagination over UUIDv7 ids (time-ordered), newest first. */
export class PageQueryDto {
  @ApiPropertyOptional({ minimum: 1, maximum: 50, default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit = 20;

  @ApiPropertyOptional({ description: 'Opaque cursor from the previous page' })
  @IsOptional()
  @IsUUID()
  cursor?: string;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

/** Prisma take/orderBy: fetches one extra row to know whether another page exists. */
export function pageArgs(q: PageQueryDto) {
  return { take: q.limit + 1, orderBy: { id: 'desc' as const } };
}

/** Merge into the caller's `where` (applies to the model's own `id`). */
export function cursorWhere(q: PageQueryDto): { id?: { lt: string } } {
  return q.cursor ? { id: { lt: q.cursor } } : {};
}

export function toPage<T extends { id: string }, R = T>(
  rows: T[],
  q: PageQueryDto,
  map?: (r: T) => R,
): Page<R> {
  const hasMore = rows.length > q.limit;
  const items = hasMore ? rows.slice(0, q.limit) : rows;
  return {
    items: map ? items.map(map) : (items as unknown as R[]),
    nextCursor: hasMore ? items[items.length - 1].id : null,
  };
}
