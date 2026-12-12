import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { isBlockedAddress, safeFetch } from './safe-fetch';
import { GithubCache, gradeQuiz, parseGithubRepo, runGithubCheck, runUrlCheck } from './validators';

describe('isBlockedAddress', () => {
  it.each([
    '127.0.0.1',
    '10.1.2.3',
    '172.16.0.1',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '224.0.0.1',
    '::1',
    '::',
    'fc00::1',
    'fe80::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    'not-an-ip',
  ])('blocks %s', (ip) => expect(isBlockedAddress(ip)).toBe(true));

  it.each(['8.8.8.8', '104.16.1.1', '2606:4700::1111'])('allows public %s', (ip) =>
    expect(isBlockedAddress(ip)).toBe(false),
  );
});

describe('safeFetch / runUrlCheck', () => {
  let server: http.Server;
  let port: number;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      if (req.url === '/health') return res.end('{"status":"ok"}');
      if (req.url === '/hop') {
        res.writeHead(302, { location: '/health' });
        return res.end();
      }
      if (req.url === '/loop') {
        res.writeHead(302, { location: '/loop' });
        return res.end();
      }
      if (req.url === '/meta') {
        res.writeHead(302, { location: 'http://169.254.169.254/latest/meta-data' });
        return res.end();
      }
      if (req.url === '/big') return res.end('x'.repeat(200_000));
      res.statusCode = 404;
      res.end('nope');
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => new Promise((r) => server.close(r)));

  const local = () => ({ allowedPorts: [port], allowPrivate: true });

  it('blocks loopback unless private addresses are explicitly allowed (tests only)', async () => {
    await expect(
      safeFetch(`http://127.0.0.1:${port}/health`, { allowedPorts: [port] }),
    ).rejects.toMatchObject({
      reason: 'BLOCKED_ADDRESS',
    });
    await expect(
      safeFetch(`http://localhost:${port}/health`, { allowedPorts: [port] }),
    ).rejects.toMatchObject({
      reason: 'BLOCKED_ADDRESS',
    });
  });

  it('rejects ports that are not allow-listed, other schemes and embedded credentials', async () => {
    await expect(
      safeFetch(`http://127.0.0.1:${port}/`, { allowedPorts: [80] }),
    ).rejects.toMatchObject({
      reason: 'PORT_NOT_ALLOWED',
    });
    await expect(safeFetch('file:///etc/passwd', local())).rejects.toMatchObject({
      reason: 'BAD_URL',
    });
    await expect(safeFetch(`http://u:p@127.0.0.1:${port}/`, local())).rejects.toMatchObject({
      reason: 'BAD_URL',
    });
  });

  it('follows redirects and re-validates each hop', async () => {
    const ok = await safeFetch(`http://127.0.0.1:${port}/hop`, local());
    expect(ok).toMatchObject({ status: 200, redirects: 1 });
    await expect(safeFetch(`http://127.0.0.1:${port}/loop`, local())).rejects.toMatchObject({
      reason: 'TOO_MANY_REDIRECTS',
    });
    // Even with private targets allowed for the test server, the port allow-list still applies.
    await expect(safeFetch(`http://127.0.0.1:${port}/meta`, local())).rejects.toMatchObject({
      reason: 'PORT_NOT_ALLOWED',
    });
  });

  it('caps the body size', async () => {
    const res = await safeFetch(`http://127.0.0.1:${port}/big`, { ...local(), maxBytes: 1024 });
    expect(res.body.length).toBeLessThanOrEqual(1024);
  });

  it('passes when status and body match, appending pathHint to a bare base URL', async () => {
    const r = await runUrlCheck(
      { expectStatus: 200, expectBodyContains: '"status":"ok"', pathHint: '/health' },
      `http://127.0.0.1:${port}`,
      local(),
    );
    expect(r.outcome).toBe('passed');
  });

  it('fails without leaking the response body', async () => {
    const r = await runUrlCheck({ expectStatus: 200 }, `http://127.0.0.1:${port}/missing`, local());
    expect(r.outcome).toBe('failed');
    expect(JSON.stringify(r.summary)).not.toContain('nope');
  });
});

describe('gradeQuiz', () => {
  const config = {
    passMark: 0.5,
    questions: [
      { prompt: { en: 'q1' }, options: [{ en: 'a' }, { en: 'b' }], correct: [1] },
      { prompt: { en: 'q2' }, options: [{ en: 'a' }, { en: 'b' }, { en: 'c' }], correct: [0, 2] },
    ],
  };
  it('requires the exact set of correct options', () => {
    expect(gradeQuiz(config, [[1], [0]]).summary.correct).toEqual([true, false]);
    expect(gradeQuiz(config, [[1], [2, 0]]).outcome).toBe('passed');
    expect(gradeQuiz(config, [[0], [0]]).outcome).toBe('failed');
  });
  it('never returns the correct options', () => {
    expect(JSON.stringify(gradeQuiz(config, [[0], [0]]))).not.toContain('"correct":[1]');
  });
});

describe('GitHub checks', () => {
  it('parses only github.com repo URLs', () => {
    expect(parseGithubRepo('https://github.com/ali/app.git')).toEqual({
      owner: 'ali',
      repo: 'app',
    });
    expect(parseGithubRepo('https://github.com/ali/app/tree/main')).toEqual({
      owner: 'ali',
      repo: 'app',
    });
    expect(parseGithubRepo('https://evil.com/ali/app')).toBeNull();
    expect(parseGithubRepo('http://github.com/ali/app')).toBeNull();
    expect(parseGithubRepo('https://github.com/ali/..')).toBeNull();
  });

  const fakeGithub =
    (routes: Record<string, number | object>): typeof fetch =>
    async (input: string | URL | Request) => {
      const href =
        typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const path = href.replace('https://api.test', '');
      const hit = routes[path];
      if (hit === undefined) return new Response('{}', { status: 404 });
      if (typeof hit === 'number') return new Response('{}', { status: hit });
      return Response.json(hit);
    };

  const config = {
    rules: [
      { kind: 'file_exists' as const, path: 'Dockerfile' },
      { kind: 'file_absent' as const, path: '.env' },
      { kind: 'workflow_passed' as const, workflowFile: '.github/workflows/ci.yml' },
    ],
  };
  const repo = 'https://github.com/ali/app';
  const base = '/repos/ali/app';

  it('passes when every rule holds', async () => {
    const r = await runGithubCheck(config, repo, {
      apiUrl: 'https://api.test',
      fetchImpl: fakeGithub({
        [base]: {},
        [`${base}/contents/Dockerfile`]: {},
        [`${base}/actions/workflows/ci.yml/runs?per_page=1&status=completed`]: {
          workflow_runs: [{ conclusion: 'success' }],
        },
      }),
    });
    expect(r.outcome).toBe('passed');
  });

  it('fails when a committed .env exists', async () => {
    const r = await runGithubCheck(config, repo, {
      apiUrl: 'https://api.test',
      fetchImpl: fakeGithub({
        [base]: {},
        [`${base}/contents/Dockerfile`]: {},
        [`${base}/contents/.env`]: {},
      }),
    });
    expect(r.outcome).toBe('failed');
    expect(r.summary.rules).toContainEqual({ kind: 'file_absent', path: '.env', ok: false });
  });

  it('reports rate limits as a platform error, not a learner failure', async () => {
    const r = await runGithubCheck(config, repo, {
      apiUrl: 'https://api.test',
      fetchImpl: fakeGithub({ [base]: 403 }),
    });
    expect(r.outcome).toBe('error');
  });

  it('retries a 503 with backoff, then succeeds', async () => {
    let calls = 0;
    const waits: number[] = [];
    const r = await runGithubCheck({ rules: [{ kind: 'repo_exists' as const }] }, repo, {
      apiUrl: 'https://api.test',
      sleep: (ms) => (waits.push(ms), Promise.resolve()),
      fetchImpl: () => {
        calls++;
        return Promise.resolve(calls < 3 ? new Response('{}', { status: 503 }) : Response.json({}));
      },
    });
    expect(r.outcome).toBe('passed');
    expect(calls).toBe(3);
    expect(waits).toEqual([500, 1000]);
  });

  it('does not retry a 403 (rate limit exhausted) and never caches errors', async () => {
    let calls = 0;
    const cache = new GithubCache();
    const o = {
      apiUrl: 'https://api.test',
      cache,
      sleep: () => Promise.resolve(),
      fetchImpl: () => (calls++, Promise.resolve(new Response('{}', { status: 403 }))),
    };
    await runGithubCheck(config, repo, o);
    await runGithubCheck(config, repo, o);
    expect(calls).toBe(2);
  });

  it('caches definitive answers briefly so a class at a deadline makes fewer API calls', async () => {
    let calls = 0;
    let now = 0;
    const cache = new GithubCache(20_000, 100, () => now);
    const o = {
      apiUrl: 'https://api.test',
      cache,
      fetchImpl: () => (calls++, Promise.resolve(Response.json({}))),
    };
    const rules = { rules: [{ kind: 'repo_exists' as const }] };
    await runGithubCheck(rules, repo, o);
    await runGithubCheck(rules, repo, o);
    expect(calls).toBe(1);
    now = 25_000;
    await runGithubCheck(rules, repo, o);
    expect(calls).toBe(2);
  });
});
