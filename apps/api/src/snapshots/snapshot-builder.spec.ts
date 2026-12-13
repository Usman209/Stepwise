import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { parseStep, Snapshot, type StepDefinition } from '@stepwise/schema';
import { FakeStorageProvider } from '../storage/fake-storage.provider';
import { inspectFile } from './file-inspect';
import { FakeGithubSource, HttpGithubSource, type GithubCommitPin } from './github-source';
import { DenyAllLinkFetcher } from './link-fetcher';
import { SnapshotBuilder, SnapshotInputError, SnapshotUnavailableError } from './snapshot-builder';

const t = (en: string) => ({ en });
const hex = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');

const step: StepDefinition = parseStep({
  schemaVersion: 1,
  id: '01938a00-0000-7000-8000-0000000e0001',
  type: 'graded',
  difficulty: 'beginner',
  aiMode: 'graded_hint',
  title: t('Every hand-in type'),
  instructions: t('Hand in one of each.'),
  passRule: { kind: 'teacher' },
  checks: [],
  handIn: [
    {
      id: 'quiz',
      type: 'multiple_choice',
      prompt: t('Answer'),
      questions: [
        {
          id: 'q1',
          prompt: t('One'),
          options: [
            { id: 'a', label: t('A') },
            { id: 'b', label: t('B') },
          ],
        },
        {
          id: 'q2',
          prompt: t('Many'),
          multiSelect: true,
          options: [
            { id: 'a', label: t('A') },
            { id: 'b', label: t('B') },
            { id: 'c', label: t('C') },
          ],
        },
      ],
    },
    { id: 'notes', type: 'short_written', prompt: t('Explain'), minWords: 2, maxWords: 10 },
    { id: 'output', type: 'pasted_output', prompt: t('Paste'), maxChars: 50, required: false },
    { id: 'site', type: 'link', prompt: t('URL') },
    { id: 'repo', type: 'github_repo', prompt: t('Repo'), branch: 'main' },
    {
      id: 'shots',
      type: 'file_upload',
      prompt: t('Files'),
      accept: ['png', 'txt'],
      maxFiles: 2,
      maxSizeBytes: 1024,
    },
  ],
});

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const PREFIX = 'tenants/t1/learners/l1/';
const PIN: GithubCommitPin = {
  commitSha: 'a'.repeat(40),
  treeSha: 'b'.repeat(40),
  pushedAt: '2026-12-01T10:00:00.000Z',
};
const NOW = new Date('2026-12-13T08:00:00.000Z');

async function setup(
  table: ConstructorParameters<typeof FakeGithubSource>[0] = { 'me/app@main': PIN },
) {
  const storage = new FakeStorageProvider();
  const put = (key: string, body: Buffer) =>
    storage.putObject(key, Readable.from([body]), {
      contentType: 'application/octet-stream',
      sizeBytes: body.length,
    });
  await put(`${PREFIX}shot.png`, PNG);
  await put(`${PREFIX}log.txt`, Buffer.from('server listening on 3000\n'));
  const github = new FakeGithubSource(table);
  const links = new DenyAllLinkFetcher();
  const builder = new SnapshotBuilder({ github, storage, links, now: () => NOW });
  return { storage, put, github, links, builder };
}

type Mc = {
  handInId: string;
  type: 'multiple_choice';
  answers: { questionId: string; selected: string[] }[];
};
type Text = { handInId: string; type: 'short_written'; text: string };
type Link = { handInId: string; type: 'link'; url: string };
type Repo = { handInId: string; type: 'github_repo'; repoUrl: string };
type Files = {
  handInId: string;
  type: 'file_upload';
  files: { storageKey: string; fileName: string }[];
};
type Answers = [Mc, Text, Link, Repo, Files];

const answers = (): Answers => [
  {
    handInId: 'quiz',
    type: 'multiple_choice',
    answers: [
      { questionId: 'q1', selected: ['b'] },
      { questionId: 'q2', selected: ['c', 'a'] },
    ],
  },
  { handInId: 'notes', type: 'short_written', text: 'It binds the port\r\nfirst.' },
  { handInId: 'site', type: 'link', url: ' https://my-app.example.com/health ' },
  { handInId: 'repo', type: 'github_repo', repoUrl: 'https://github.com/me/app' },
  {
    handInId: 'shots',
    type: 'file_upload',
    files: [
      { storageKey: `${PREFIX}shot.png`, fileName: 'shot.png' },
      { storageKey: `${PREFIX}log.txt`, fileName: 'log.txt' },
    ],
  },
];
const ctx = { uploadKeyPrefix: PREFIX };

async function inputIssues(p: Promise<unknown>) {
  const e = await p.then(
    () => null,
    (err: unknown) => err,
  );
  expect(e).toBeInstanceOf(SnapshotInputError);
  return (e as SnapshotInputError).issues.map((i) => i.path);
}

describe('SnapshotBuilder', () => {
  it('freezes every hand-in type into a valid snapshot', async () => {
    const { builder } = await setup();
    const snap = await builder.build(step, answers(), ctx);
    expect(() => Snapshot.parse(snap)).not.toThrow();
    expect(snap).toEqual({
      takenAt: '2026-12-13T08:00:00.000Z',
      items: [
        {
          handInId: 'quiz',
          type: 'multiple_choice',
          answers: [
            { questionId: 'q1', selected: ['b'] },
            { questionId: 'q2', selected: ['a', 'c'] },
          ],
        },
        {
          handInId: 'notes',
          type: 'short_written',
          text: 'It binds the port\nfirst.',
          sha256: hex('It binds the port\nfirst.'),
        },
        {
          handInId: 'site',
          type: 'link',
          url: 'https://my-app.example.com/health',
          fetchedAt: '2026-12-13T08:00:00.000Z',
          result: { outcome: 'blocked', reason: 'Link fetching is not enabled yet' },
        },
        { handInId: 'repo', type: 'github_repo', owner: 'me', repo: 'app', branch: 'main', ...PIN },
        {
          handInId: 'shots',
          type: 'file_upload',
          files: [
            {
              storageKey: `${PREFIX}log.txt`,
              fileName: 'log.txt',
              kind: 'txt',
              sizeBytes: 25,
              sha256: hex('server listening on 3000\n'),
            },
            {
              storageKey: `${PREFIX}shot.png`,
              fileName: 'shot.png',
              kind: 'png',
              sizeBytes: PNG.length,
              sha256: hex(PNG),
            },
          ],
        },
      ],
    });
  });

  it('is deterministic: answer order, file order and option order do not matter', async () => {
    const { builder } = await setup();
    const first = JSON.stringify(await builder.build(step, answers(), ctx));
    const a = answers();
    a[4].files.reverse();
    a[0].answers.reverse();
    a[0].answers[0].selected.reverse();
    const shuffled = [...a].reverse();
    expect(JSON.stringify(await builder.build(step, shuffled, ctx))).toBe(first);
    expect(JSON.stringify(await builder.build(step, answers(), ctx))).toBe(first);
  });

  it('hashes text the same on every OS (CRLF, CR and LF; Unicode NFC)', async () => {
    const { builder } = await setup();
    const hashOf = async (text: string) => {
      const a = answers();
      a[1].text = text;
      const s = await builder.build(step, a, ctx);
      return (s.items[1] as { sha256: string }).sha256;
    };
    const lf = await hashOf('café ok\nfine');
    expect(await hashOf('café ok\r\nfine')).toBe(lf);
    expect(await hashOf('café ok\rfine')).toBe(lf);
    expect(await hashOf('café ok fine')).not.toBe(lf);
  });

  it('includes an optional hand-in only when given, and hashes pasted output', async () => {
    const { builder } = await setup();
    const a: unknown[] = answers();
    a.push({ handInId: 'output', type: 'pasted_output', text: 'ok\r\n' });
    const s = await builder.build(step, a, ctx);
    expect(s.items.map((i) => i.handInId)).toEqual([
      'quiz',
      'notes',
      'output',
      'site',
      'repo',
      'shots',
    ]);
    expect(s.items[2]).toEqual({
      handInId: 'output',
      type: 'pasted_output',
      text: 'ok\n',
      sha256: hex('ok\n'),
    });
  });

  it('never fetches links over the network (hard deny)', async () => {
    const spy = jest.spyOn(global, 'fetch').mockRejectedValue(new Error('network used'));
    try {
      const { builder, links } = await setup();
      await builder.build(step, answers(), ctx);
      expect(links.calls).toEqual(['https://my-app.example.com/health']);
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  describe('rejects answers that do not fit the step, listing every problem', () => {
    it.each<[string, (a: Answers) => unknown[], string[]]>([
      ['missing required hand-in', (a) => a.filter((x) => x.handInId !== 'notes'), ['notes']],
      [
        'unknown hand-in',
        (a) => [...a, { handInId: 'extra', type: 'link', url: 'https://x.example' }],
        ['extra'],
      ],
      [
        'wrong type',
        (a) => [
          ...a.filter((x) => x.handInId !== 'site'),
          { handInId: 'site', type: 'github_repo', repoUrl: 'https://github.com/me/app' },
        ],
        ['site.type'],
      ],
      ['same hand-in twice', (a) => [...a, a[1]], ['5.handInId']],
      [
        'two options on a single-choice question',
        (a) => ((a[0].answers[0].selected = ['a', 'b']), a),
        ['quiz.answers.0.selected'],
      ],
      [
        'unknown option and an unanswered question',
        (a) => ((a[0].answers = [{ questionId: 'q1', selected: ['z'] }]), a),
        ['quiz.answers.0.selected.0', 'quiz.answers'],
      ],
      ['too few words', (a) => ((a[1].text = 'One'), a), ['notes.text']],
      ['too many words', (a) => ((a[1].text = 'w '.repeat(11)), a), ['notes.text']],
      [
        'link with a password in it',
        (a) => ((a[2].url = 'https://me:secret@example.com'), a),
        ['site.url'],
      ],
      ['non-web link', (a) => ((a[2].url = 'file:///etc/passwd'), a), ['site.url']],
      [
        'not a GitHub link',
        (a) => ((a[3].repoUrl = 'https://gitlab.com/me/app'), a),
        ['repo.repoUrl'],
      ],
      [
        "another learner's upload",
        (a) => ((a[4].files[0].storageKey = 'tenants/t1/learners/l2/shot.png'), a),
        ['shots.files.0.storageKey'],
      ],
      [
        'path tricks in the key and the name',
        (a) => {
          const f = a[4].files[0];
          f.storageKey = `${PREFIX}../l2/shot.png`;
          f.fileName = '../shot.png';
          return a;
        },
        ['shots.files.0.storageKey', 'shots.files.0.fileName'],
      ],
    ])('%s', async (_name, change, paths) => {
      const { builder, github } = await setup();
      expect(await inputIssues(builder.build(step, change(answers()), ctx))).toEqual(paths);
      // Local mistakes are reported before anything external is called.
      expect(github.calls).toEqual([]);
    });
  });

  describe('GitHub', () => {
    it('pins the commit, tree and push time of the step branch', async () => {
      const { builder, github } = await setup();
      await builder.build(step, answers(), ctx);
      expect(github.calls).toEqual([{ owner: 'me', repo: 'app', branch: 'main' }]);
    });

    it.each(['REPO_NOT_FOUND', 'BRANCH_NOT_FOUND', 'REPO_NOT_PUBLIC'] as const)(
      '%s is the learner’s to fix',
      async (code) => {
        const { builder } = await setup({ 'me/app@main': code });
        expect(await inputIssues(builder.build(step, answers(), ctx))).toEqual(['repo.repoUrl']);
      },
    );

    it.each(['GITHUB_UNAVAILABLE', 'PUSH_TIME_UNKNOWN'] as const)(
      '%s means retry later',
      async (code) => {
        const { builder } = await setup({ 'me/app@main': code });
        await expect(builder.build(step, answers(), ctx)).rejects.toEqual(
          new SnapshotUnavailableError(code, 'repo'),
        );
      },
    );
  });

  describe('files', () => {
    const withFile = (key: string, name = 'x.png') => {
      const a = answers();
      a[4].files = [{ storageKey: key, fileName: name }];
      return a;
    };

    it('detects the kind from the bytes, not the name', async () => {
      const { builder, put } = await setup();
      await put(`${PREFIX}renamed.txt`, PNG);
      const s = await builder.build(step, withFile(`${PREFIX}renamed.txt`, 'renamed.txt'), ctx);
      expect((s.items[4] as { files: { kind: string }[] }).files[0].kind).toBe('png');
    });

    it.each<[string, Buffer]>([
      ['a PDF where only png/txt are accepted', Buffer.from('%PDF-1.7 ...')],
      ['a program disguised as an image', Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03])],
      ['binary that is not valid UTF-8', Buffer.from([0x68, 0x69, 0xff, 0xfe])],
      ['an empty file', Buffer.alloc(0)],
      ['a file over the size cap', Buffer.alloc(1025, 0x61)],
    ])('rejects %s', async (_name, body) => {
      const { builder, put } = await setup();
      await put(`${PREFIX}bad.png`, body);
      expect(await inputIssues(builder.build(step, withFile(`${PREFIX}bad.png`), ctx))).toEqual([
        'shots.files.0',
      ]);
    });

    it('rejects a missing upload and too many files', async () => {
      const { builder } = await setup();
      expect(await inputIssues(builder.build(step, withFile(`${PREFIX}gone.png`), ctx))).toEqual([
        'shots.files.0',
      ]);
      const a = answers();
      a[4].files.push({ storageKey: `${PREFIX}third.png`, fileName: 't.png' });
      expect(await inputIssues(builder.build(step, a, ctx))).toEqual(['shots.files']);
    });
  });
});

describe('inspectFile', () => {
  const run = (chunks: Buffer[], max = 1024) => inspectFile(Readable.from(chunks), max);

  it('accepts UTF-8 text even when a character is split across chunks', async () => {
    const bytes = Buffer.from('سلام دنیا');
    const r = await run([bytes.subarray(0, 1), bytes.subarray(1)]);
    expect(r).toEqual({ kind: 'txt', sizeBytes: bytes.length, sha256: hex(bytes) });
  });

  it('refuses text with NUL bytes or a truncated character', async () => {
    expect((await run([Buffer.from('a\u0000b')])).kind).toBeNull();
    expect((await run([Buffer.from('سلام').subarray(0, 3)])).kind).toBeNull();
  });

  it.each<[string, number[]]>([
    ['png', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
    ['jpeg', [0xff, 0xd8, 0xff, 0xe0]],
    ['pdf', [0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]],
    ['zip', [0x50, 0x4b, 0x03, 0x04]],
  ])('recognises %s', async (kind, bytes) => {
    expect((await run([Buffer.from(bytes)])).kind).toBe(kind);
  });
});

describe('HttpGithubSource (no network: scripted responses)', () => {
  const SHA = 'c'.repeat(40);
  const TREE = 'd'.repeat(40);
  const script = (routes: Record<string, [number, unknown]>) => {
    const seen: string[] = [];
    const fetchImpl = ((url: string) => {
      const path = url.replace('https://api.test', '');
      seen.push(path);
      const [status, json] = routes[path.split('?')[0]] ?? [404, null];
      return Promise.resolve(new Response(JSON.stringify(json), { status }));
    }) as unknown as typeof fetch;
    return { source: new HttpGithubSource({ apiUrl: 'https://api.test', fetchImpl }), seen };
  };
  const ok = {
    '/repos/me/app': [200, { private: false }],
    '/repos/me/app/branches/main': [200, { commit: { sha: SHA, commit: { tree: { sha: TREE } } } }],
    '/repos/me/app/activity': [
      200,
      [
        { after: 'e'.repeat(40), timestamp: '2026-12-02T00:00:00Z' },
        { after: SHA, timestamp: '2026-12-01T09:30:00Z' },
      ],
    ],
  } as Record<string, [number, unknown]>;

  it('pins the branch head and its push time', async () => {
    const { source, seen } = script(ok);
    await expect(source.pin({ owner: 'me', repo: 'app', branch: 'main' })).resolves.toEqual({
      commitSha: SHA,
      treeSha: TREE,
      pushedAt: '2026-12-01T09:30:00.000Z',
    });
    expect(seen[2]).toBe(
      '/repos/me/app/activity?ref=refs%2Fheads%2Fmain&activity_type=push&per_page=30',
    );
  });

  it.each<[string, Record<string, [number, unknown]>, string]>([
    ['repo missing', { ...ok, '/repos/me/app': [404, null] }, 'REPO_NOT_FOUND'],
    ['private repo', { ...ok, '/repos/me/app': [200, { private: true }] }, 'REPO_NOT_PUBLIC'],
    ['branch missing', { ...ok, '/repos/me/app/branches/main': [404, null] }, 'BRANCH_NOT_FOUND'],
    ['rate limited', { ...ok, '/repos/me/app/branches/main': [403, null] }, 'GITHUB_UNAVAILABLE'],
    [
      'push not in the activity feed yet',
      { ...ok, '/repos/me/app/activity': [200, []] },
      'PUSH_TIME_UNKNOWN',
    ],
  ])('%s → %s', async (_name, routes, code) => {
    const { source } = script(routes);
    await expect(source.pin({ owner: 'me', repo: 'app', branch: 'main' })).rejects.toMatchObject({
      code,
    });
  });
});
