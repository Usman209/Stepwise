/**
 * Prepares the TEST database for the web app's browser tests (apps/web/e2e) and prints the
 * fixture ids as JSON on the last line of stdout. Never touches the development database:
 * it uses testDatabaseUrl() (DATABASE_URL + "_test"), creating and migrating it if needed.
 *
 * Run from apps/api: tsx test/ui-fixtures.ts
 */
import 'reflect-metadata';
import * as argon2 from 'argon2';
import { PrismaPg } from '@prisma/adapter-pg';
import { Rubric } from '@stepwise/schema';
import { PrismaClient } from '../src/generated/prisma/client';
import { stepCreateData } from '../src/content/curriculum.service';
import type { CreateStepDto } from '../src/content/dto/content.dto';
import prepareTestDatabase from './global-setup';
import { testDatabaseUrl } from './test-db';
import { PASSWORD } from './utils-constants';

const t = (en: string) => ({ en });

async function main() {
  await prepareTestDatabase();
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: testDatabaseUrl() }) });
  try {
    const tables = await prisma.$queryRaw<{ tablename: string }[]>`
      SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
    await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((x) => `"${x.tablename}"`).join(', ')} CASCADE`);

    const hash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
    const school = await prisma.institution.create({ data: { name: 'UI Test School', slug: 'ui-test' } });
    const user = (email: string, displayName: string) =>
      prisma.user.create({ data: { email, displayName, passwordHash: hash } });
    const teacher = await user('teacher@ui.test', 'Teacher');
    const learner = await user('learner@ui.test', 'Learner');
    await prisma.membership.createMany({
      data: [
        { userId: teacher.id, institutionId: school.id, role: 'teacher' },
        { userId: learner.id, institutionId: school.id, role: 'learner' },
      ],
    });

    const trackId = '01938a00-0000-7000-8000-0000000a1001';
    await prisma.track.create({
      data: {
        id: trackId,
        lineageId: trackId,
        institutionId: school.id,
        title: t('Web basics'),
        summary: t('Build and ship a small web page'),
        subject: 'Web',
        level: 'beginner',
        languages: ['en'],
        createdById: teacher.id,
      },
    });
    const project = await prisma.project.create({
      data: { trackId, position: 0, title: t('A first page'), goal: t('Publish one page') },
    });
    // A step made before Phase 7: legacy columns only, no versions yet.
    const legacy = {
      title: t('Put your page online'),
      task: t('Publish your page and paste its address.'),
      why: t('A public URL lets anyone check your work.'),
      toolLevel: 'L1',
      checkType: 'url',
      checkConfig: { expectStatus: 200, pathHint: '/' },
    } as unknown as CreateStepDto;
    const legacyStep = await prisma.step.create({ data: stepCreateData(legacy, project.id, 0, false) });

    // A rubric of this track, for binding written answers to (7a.4).
    const rubric = await prisma.rubric.create({ data: { trackId } });
    await prisma.rubricVersion.create({
      data: {
        rubricId: rubric.id,
        version: 1,
        createdById: teacher.id,
        definition: Rubric.parse({
          id: rubric.id,
          title: t('Explaining your page'),
          criteria: [
            { id: 'clarity', label: t('Clear explanation'), maxPoints: 4, guidance: t('A newcomer could follow it.') },
            { id: 'accuracy', label: t('Correct terms'), maxPoints: 6, guidance: t('Uses HTML terms correctly.') },
          ],
        }),
      },
    });

    console.log(
      JSON.stringify({
        password: PASSWORD,
        teacher: teacher.email,
        learner: learner.email,
        trackId,
        projectId: project.id,
        legacyStepId: legacyStep.id,
        rubricId: rubric.id,
      }),
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e: unknown) => {
  console.error(e);
  process.exit(1);
});
