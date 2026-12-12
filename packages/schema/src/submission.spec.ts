import { advancedSubmission } from './fixtures/steps';
import { parseSubmission } from './parse';
import { SubmissionValidationError } from './errors';
import { SUBMISSION_STATES } from './submission';

const paths = (input: unknown) => {
  try {
    parseSubmission(input);
  } catch (e) {
    expect(e).toBeInstanceOf(SubmissionValidationError);
    return (e as SubmissionValidationError).issues.map((i) => i.path);
  }
  throw new Error('expected parseSubmission to throw');
};

describe('parseSubmission', () => {
  it('parses a pinned submission with its snapshot', () => {
    const s = parseSubmission(advancedSubmission);
    expect(s.snapshot.items.map((i) => i.type)).toEqual([
      'github_repo',
      'file_upload',
      'short_written',
    ]);
  });

  it('knows every canonical state', () => {
    expect(SUBMISSION_STATES).toEqual([
      'in_progress',
      'submitted',
      'evaluating',
      'passed',
      'changes_requested',
      'failed_checks',
      'under_appeal',
      'overridden',
    ]);
  });

  it('accepts link snapshots that were fetched or blocked', () => {
    const withLink = (result: object) => ({
      ...advancedSubmission,
      snapshot: {
        takenAt: '2026-12-12T10:00:00.000Z',
        items: [
          {
            handInId: 'app',
            type: 'link',
            url: 'https://example.org/health',
            fetchedAt: '2026-12-12T10:00:00.000Z',
            result,
          },
        ],
      },
    });
    expect(() =>
      parseSubmission(
        withLink({ outcome: 'fetched', status: 200, bodySha256: 'e'.repeat(64), snippet: 'ok' }),
      ),
    ).not.toThrow();
    expect(() =>
      parseSubmission(withLink({ outcome: 'blocked', reason: 'private address' })),
    ).not.toThrow();
    expect(
      paths(
        withLink({
          outcome: 'fetched',
          status: 200,
          bodySha256: 'e'.repeat(64),
          snippet: 'x'.repeat(2049),
        }),
      ),
    ).toContain('snapshot.items.0.result.snippet');
  });

  it.each<[string, (s: any) => void, string]>([
    ['unknown state', (s) => (s.state = 'approved'), 'state'],
    ['step version not pinned', (s) => delete s.stepVersionId, 'stepVersionId'],
    [
      'rubric version omitted (must be null when absent)',
      (s) => delete s.rubricVersionId,
      'rubricVersionId',
    ],
    [
      'short commit SHA',
      (s) => (s.snapshot.items[0].commitSha = 'abc123'),
      'snapshot.items.0.commitSha',
    ],
    [
      'bad file hash',
      (s) => (s.snapshot.items[1].files[0].sha256 = 'XYZ'),
      'snapshot.items.1.files.0.sha256',
    ],
    [
      'two items for one hand-in',
      (s) => (s.snapshot.items[2].handInId = 'fix'),
      'snapshot.items.2.handInId',
    ],
    [
      'non-http link',
      (s) =>
        s.snapshot.items.push({
          handInId: 'l',
          type: 'link',
          url: 'file:///etc/passwd',
          fetchedAt: s.snapshot.takenAt,
          result: { outcome: 'blocked', reason: 'scheme' },
        }),
      'snapshot.items.3.url',
    ],
  ])('%s → %s', (_n, change, path) => {
    const bad = structuredClone(advancedSubmission);
    change(bad);
    expect(paths(bad)).toContain(path);
  });
});
