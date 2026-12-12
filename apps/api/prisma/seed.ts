/**
 * Idempotent seed: a platform admin and a demo institution.
 * Also seeds the "Deploy your first app" track as a draft awaiting teacher review.
 * Set SEED_AUTO_PUBLISH=true (development only) to publish it without review.
 * Run: npm run db:seed   (reads SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD from .env)
 */
import 'dotenv/config';
import 'reflect-metadata';
import * as argon2 from 'argon2';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import { seedDeployTrack } from './seed-data/seed-content';

async function main() {
  const url = process.env.DATABASE_URL;
  const email = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!url || !email || !password)
    throw new Error('DATABASE_URL, SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD are required');
  if (process.env.NODE_ENV === 'production' && password.length < 16) {
    throw new Error('Use a strong SEED_ADMIN_PASSWORD (16+ chars) in production');
  }

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  try {
    const admin = await prisma.user.upsert({
      where: { email },
      update: { isPlatformAdmin: true },
      create: {
        email,
        displayName: 'Platform Admin',
        passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
        isPlatformAdmin: true,
      },
      select: { id: true },
    });

    const inst = await prisma.institution.upsert({
      where: { slug: 'demo' },
      update: {},
      create: { name: 'Demo University', slug: 'demo' },
      select: { id: true },
    });

    await prisma.membership.createMany({
      data: [{ userId: admin.id, institutionId: inst.id, role: 'inst_admin' }],
      skipDuplicates: true,
    });

    const autoPublish = process.env.SEED_AUTO_PUBLISH === 'true';
    if (autoPublish && process.env.NODE_ENV === 'production') {
      throw new Error('SEED_AUTO_PUBLISH is not allowed in production');
    }
    const track = await seedDeployTrack(prisma, admin.id, { autoPublish });

    console.log(`Seed complete: platform admin and "Demo University" (institution id ${inst.id}).`);
    console.log(
      `Track "Deploy your first app": ${track.created ? 'created' : 'already present'} (${track.status}).`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
