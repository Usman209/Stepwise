import { HandInAnswers } from './hand-in-answer';

const ok = [
  { handInId: 'notes', type: 'short_written', text: 'hello there' },
  { handInId: 'repo', type: 'github_repo', repoUrl: 'https://github.com/me/app' },
  { handInId: 'shots', type: 'file_upload', files: [{ storageKey: 'k/a.png', fileName: 'a.png' }] },
];

const paths = (v: unknown) => {
  const r = HandInAnswers.safeParse(v);
  return r.success ? [] : r.error.issues.map((i) => i.path.join('.'));
};

describe('HandInAnswers', () => {
  it('accepts well-formed answers', () => {
    expect(paths(ok)).toEqual([]);
  });

  it.each<[string, unknown, string]>([
    ['same hand-in twice', [...ok, ok[0]], '3.handInId'],
    ['unknown answer type', [{ handInId: 'x', type: 'video', url: 'u' }], '0.type'],
    ['extra field (no silent extras)', [{ ...ok[0], score: 10 }], '0'],
    ['no files', [{ ...ok[2], files: [] }], '0.files'],
    [
      'a question with nothing selected',
      [{ handInId: 'q', type: 'multiple_choice', answers: [{ questionId: 'q1', selected: [] }] }],
      '0.answers.0.selected',
    ],
  ])('rejects %s', (_n, v, path) => {
    expect(paths(v)).toContain(path);
  });
});
