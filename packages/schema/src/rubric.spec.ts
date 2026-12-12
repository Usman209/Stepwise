import { deployRubric } from './fixtures/steps';
import { parseRubric } from './parse';
import { RubricValidationError } from './errors';
import { rubricMaxPoints } from './rubric';

describe('parseRubric', () => {
  it('parses a rubric and totals its points', () => {
    expect(rubricMaxPoints(parseRubric(deployRubric))).toBe(10);
  });

  it.each<[string, (r: any) => void, string]>([
    ['no criteria', (r) => (r.criteria = []), 'criteria'],
    ['zero points', (r) => (r.criteria[0].maxPoints = 0), 'criteria.0.maxPoints'],
    ['fractional points', (r) => (r.criteria[0].maxPoints = 1.5), 'criteria.0.maxPoints'],
    ['missing guidance', (r) => delete r.criteria[1].guidance, 'criteria.1.guidance'],
    ['duplicate criterion id', (r) => (r.criteria[2].id = 'fix'), 'criteria.2.id'],
  ])('%s → %s', (_n, change, path) => {
    const bad = structuredClone(deployRubric);
    change(bad);
    try {
      parseRubric(bad);
      throw new Error('expected a RubricValidationError');
    } catch (e) {
      expect(e).toBeInstanceOf(RubricValidationError);
      expect((e as RubricValidationError).entity).toBe('rubric');
      expect((e as RubricValidationError).issues.map((i) => i.path)).toContain(path);
    }
  });
});
