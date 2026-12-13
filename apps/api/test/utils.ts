import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import * as argon2 from 'argon2';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';

export async function createTestApp() {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
  configureApp(app);
  await app.init();
  return { app, prisma: app.get(PrismaService), http: () => request(app.getHttpServer()) };
}

export async function resetDb(prisma: PrismaService) {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length) {
    await prisma.$executeRawUnsafe(
      `TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} CASCADE`,
    );
  }
}

import { PASSWORD } from './utils-constants';
export { PASSWORD };

export async function createPlatformAdmin(prisma: PrismaService, email = 'root@test.local') {
  return prisma.user.create({
    data: {
      email,
      displayName: 'Root',
      isPlatformAdmin: true,
      passwordHash: await argon2.hash(PASSWORD),
    },
  });
}

export function bearer(token: string) {
  return { Authorization: `Bearer ${token}` };
}

/** Creates a user with roles in an institution and returns an access token. */
export async function userWithRoles(
  ctx: { prisma: PrismaService; http: () => request.Agent | ReturnType<typeof request> },
  email: string,
  institutionId: string | null,
  roles: ('learner' | 'teacher' | 'author' | 'inst_admin')[],
): Promise<string> {
  const user = await ctx.prisma.user.create({
    data: { email, displayName: email.split('@')[0], passwordHash: await argon2.hash(PASSWORD) },
  });
  if (institutionId && roles.length) {
    await ctx.prisma.membership.createMany({
      data: roles.map((role) => ({ userId: user.id, institutionId, role })),
    });
  }
  const res = await (ctx.http() as ReturnType<typeof request>)
    .post('/api/v1/auth/login')
    .send({ email, password: PASSWORD });
  return res.body.accessToken as string;
}
