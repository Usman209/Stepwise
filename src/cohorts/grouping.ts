import { GroupRole } from '../generated/prisma/client';

/**
 * How many groups to make for `n` learners so every group has between min and max members.
 * Prefers the largest groups that still fit (fewer groups to manage); a lone learner gets 1 group.
 */
export function groupCount(n: number, min: number, max: number): number {
  if (n <= 0) return 0;
  if (n <= max) return 1;
  for (let k = Math.ceil(n / max); k <= Math.floor(n / min); k++) {
    if (Math.ceil(n / k) <= max && Math.floor(n / k) >= min) return k;
  }
  // Sizes can't all be honoured (e.g. n=7, min=4, max=5): fall back to groups of about max.
  return Math.ceil(n / max);
}

/**
 * Mixed-ability groups (A8): rank learners by pre-test score, then deal them out like a snake
 * draft (1..k, k..1, ...) so each group gets a spread of strong and weaker learners.
 * Learners without a score go last, in the given order.
 */
export function snakeDraft<T extends { id: string; score: number | null }>(
  learners: T[],
  k: number,
): T[][] {
  const groups: T[][] = Array.from({ length: k }, () => []);
  if (k === 0) return groups;
  const ranked = [...learners].sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
  ranked.forEach((l, i) => {
    const round = Math.floor(i / k);
    const pos = i % k;
    groups[round % 2 === 0 ? pos : k - 1 - pos].push(l);
  });
  return groups;
}

const ROLES: GroupRole[] = ['builder', 'reviewer', 'fixer'];

/** Rotates builder/reviewer/fixer across projects so each member takes each role in turn. */
export function rotateRoles(
  memberIds: string[],
  projectIds: string[],
): { projectId: string; enrollmentId: string; role: GroupRole }[] {
  return projectIds.flatMap((projectId, p) =>
    memberIds.map((enrollmentId, m) => ({
      projectId,
      enrollmentId,
      role: ROLES[(m + p) % ROLES.length],
    })),
  );
}
