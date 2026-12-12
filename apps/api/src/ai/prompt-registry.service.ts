import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AppException } from '../common/errors/app.exception';
import { DEFAULT_PROMPTS } from './prompts/default-prompts';

export interface ResolvedPrompt {
  key: string;
  version: number;
  template: string;
}

/** Versioned system prompts stored in the database. Every AI result records the key and version used. */
@Injectable()
export class PromptRegistry {
  constructor(private readonly prisma: PrismaService) {}

  async get(key: string): Promise<ResolvedPrompt> {
    const active = await this.prisma.promptVersion.findFirst({
      where: { key, isActive: true },
      orderBy: { version: 'desc' },
      select: { key: true, version: true, template: true },
    });
    if (active) return active;

    const builtin = DEFAULT_PROMPTS[key];
    if (!builtin) throw AppException.notFound({ prompt: key });
    // First use: persist the built-in version so it is auditable and can be superseded in the DB.
    await this.prisma.promptVersion.createMany({
      data: [{ key, version: builtin.version, template: builtin.template, notes: builtin.notes }],
      skipDuplicates: true,
    });
    return { key, version: builtin.version, template: builtin.template };
  }
}
