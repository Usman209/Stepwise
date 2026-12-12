import { assertSeedContentValid } from '../../prisma/seed-data/seed-content';
import { deployProjects, deployTrack } from '../../prisma/seed-data/deploy-first-app';
import { readinessIssues, TrackForReview } from './content-policy';

/** Content lint for the seed track: it must pass the same rules teachers' content does. */
describe('seed track "Deploy your first app"', () => {
  const steps = deployProjects.flatMap((p) => p.steps);

  it('passes API validation', () => {
    expect(() => assertSeedContentValid()).not.toThrow();
  });

  it('has 6-8 steps, each with at most 2 planted problems (at least 1)', () => {
    expect(steps.length).toBeGreaterThanOrEqual(6);
    expect(steps.length).toBeLessThanOrEqual(8);
    for (const s of steps) {
      expect(s.plantedProblems?.length).toBeGreaterThanOrEqual(1);
      expect(s.plantedProblems?.length).toBeLessThanOrEqual(2);
    }
  });

  it('is ready for review once a human has confirmed every step', () => {
    const shape: TrackForReview = {
      ...deployTrack,
      projects: deployProjects.map((p, pi) => ({
        id: `p${pi}`,
        title: p.title,
        goal: p.goal,
        steps: p.steps.map((s, si) => ({
          id: `s${pi}.${si}`,
          title: s.title,
          task: s.task,
          why: s.why,
          plantedProblems: s.plantedProblems ?? [],
          hints: s.hints ?? [],
          maxHints: s.maxHints ?? 3,
          toolLevel: s.toolLevel,
          toolNotes: s.toolNotes ?? {},
          aiMode: s.aiMode ?? null,
          checkType: s.checkType,
          checkConfig: s.checkConfig,
          aiGenerated: true,
          humanReviewedAt: new Date(),
        })),
      })),
    };
    expect(readinessIssues(shape)).toEqual([]);
  });

  it('can be completed with free tools, with a no-card path for every cloud step', () => {
    for (const s of steps.filter((x) => x.toolLevel === 'L3')) {
      expect(s.toolNotes?.noCardOption?.en).toMatch(/no card/i);
      expect(s.toolNotes?.safetyRules?.length).toBeGreaterThan(0);
    }
    expect(steps.some((s) => s.toolLevel === 'L4')).toBe(false);
  });

  it('never puts a solution marker inside a learner-visible hint, task or planted problem', () => {
    for (const s of steps) {
      const visible = [
        s.task.en,
        ...(s.hints ?? []).map((h) => h.text.en),
        ...(s.plantedProblems ?? []).map((p) => `${p.symptom.en} ${p.title.en}`),
      ]
        .join('\n')
        .toLowerCase();
      for (const marker of s.solutionMarkers ?? [])
        expect(visible).not.toContain(marker.toLowerCase());
    }
  });

  it('ends with an individual no-AI test', () => {
    const last = steps[steps.length - 1];
    expect(last.checkType).toBe('no_ai_test');
    expect(last.aiMode).toBe('no_ai');
    expect(last.maxHints).toBe(0);
  });
});
