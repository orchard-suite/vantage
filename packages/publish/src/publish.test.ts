import { expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, existsSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gitTargetOver } from './targets/git.ts';
import { ChecksFailed, defaultTargets, runPublication, PublicationSchema, type Artifact, type Logger, type Stamp } from './index.ts';

const quiet: Logger = { debug() {}, info() {}, warn() {}, error() {} };
const stamp: Stamp = { title: 'Harbor', version: 'v12', publishedAt: '2026-10-28T10:00:00Z', liveUrl: 'https://vantage.example/w/platform/harbor' };
const art = (filename: string, kind: Artifact['kind'] = 'png'): Artifact => ({ kind, filename, contentType: 'image/png', bytes: new TextEncoder().encode(`data for ${filename}`) as Uint8Array<ArrayBuffer>, stamp });
const ctx = (fetchImpl: typeof fetch = fetch) => ({ secrets: async (ref: string) => `secret-${ref}`, log: quiet, now: () => new Date('2026-10-28T10:00:00Z'), fetch: fetchImpl });

test('a folder target writes every artifact and replaces the whole folder at once, linking a file it already holds', async () => {
  // fs target writes every artifact and reports locations
  {
    const dir = mkdtempSync(join(tmpdir(), 'vantage-pub-'));
    const pub = PublicationSchema.parse({ id: 'p', document: 'harbor', formats: ['png'], target: 'fs', config: { path: dir } });
    const r = await runPublication(pub, stamp, async () => [art('harbor.context.png'), art('harbor.access.png')], defaultTargets(), ctx());
    expect(r.written.map((w) => w.artifact)).toEqual(['harbor.context.png', 'harbor.access.png']);
    expect(readFileSync(join(dir, 'harbor.context.png'), 'utf8')).toBe('data for harbor.context.png');
    expect(r.startedAt <= r.finishedAt).toBe(true);
  }
  // a send replaces the whole folder at once: a file it leaves out is gone, and a file it already holds is linked, not copied
  {
    const dir = join(mkdtempSync(join(tmpdir(), 'vantage-fs-site-')), 'site');
    const pub = PublicationSchema.parse({ id: 's', bundle: 'guides', formats: ['site'], site: { url: 'https://docs.example.com' }, audience: 'public', target: 'fs', config: { path: dir } });
    const page = (filename: string, text: string): Artifact => ({ kind: 'site', filename, contentType: 'text/html', bytes: new TextEncoder().encode(text) as Uint8Array<ArrayBuffer>, stamp });
    const ctx = { secrets: async () => '', log: quiet, now: () => new Date(), fetch };
    await runPublication(pub, stamp, async () => [page('index.html', 'home'), page('shop/map.html', 'map')], defaultTargets(), ctx);
    const home = statSync(join(dir, 'index.html')).ino;
    await runPublication(pub, stamp, async () => [page('index.html', 'home'), page('shop/guide.html', 'guide')], defaultTargets(), ctx);
    expect(existsSync(join(dir, 'shop/map.html'))).toBe(false);
    expect(readFileSync(join(dir, 'shop/guide.html'), 'utf8')).toBe('guide');
    expect(statSync(join(dir, 'index.html')).ino).toBe(home);
  }
});

test('blob, SharePoint, and Teams targets send each artifact the way their service takes it', async () => {
  // azure blob target PUTs block blobs with the SAS and the version metadata
  {
    const calls: { url: string; headers: Record<string, string> }[] = [];
    const fake: typeof fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), headers: Object.fromEntries(Object.entries((init?.headers as Record<string, string>) ?? {})) });
      return new Response('', { status: 201 });
    }) as unknown as typeof fetch;
    const pub = PublicationSchema.parse({ id: 'p', document: 'harbor', formats: ['html'], target: 'azure-blob', config: { account: 'acct', container: '$web', prefix: 'diagrams', secret: 'sas' } });
    const r = await runPublication(pub, stamp, async () => [art('harbor.html', 'html')], defaultTargets(), ctx(fake));
    expect(r.written).toHaveLength(1);
    expect(calls[0]!.url).toBe('https://acct.blob.core.windows.net/$web/diagrams/harbor.html?secret-sas');
    expect(calls[0]!.headers['x-ms-blob-type']).toBe('BlockBlob');
    expect(calls[0]!.headers['x-ms-meta-vantage-version']).toBe('v12');
    expect(calls[0]!.headers['x-ms-blob-cache-control']).toBe('no-cache');
  }
  // sharepoint target uploads through graph drive paths
  {
    const urls: string[] = [];
    const fake: typeof fetch = (async (url: string | URL | Request) => {
      urls.push(String(url));
      return new Response(JSON.stringify({ webUrl: 'https://tenant.sharepoint.com/sites/x/Diagrams/a.png' }), { status: 201 });
    }) as unknown as typeof fetch;
    const pub = PublicationSchema.parse({ id: 'p', document: 'harbor', formats: ['png'], target: 'sharepoint', config: { drive: 'sites/abc/drive', path: 'Diagrams/Harbor' } });
    const r = await runPublication(pub, stamp, async () => [art('a.png')], defaultTargets(), ctx(fake));
    expect(urls[0]).toBe('https://graph.microsoft.com/v1.0/sites/abc/drive/root:/Diagrams/Harbor/a.png:/content');
    expect(r.written[0]!.location).toContain('sharepoint.com');
  }
  // teams target posts one adaptive card with the live link
  {
    let body = '';
    const fake: typeof fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      body = String(init?.body);
      return new Response('1', { status: 200 });
    }) as unknown as typeof fetch;
    const pub = PublicationSchema.parse({ id: 'p', document: 'harbor', formats: ['png'], target: 'teams', config: { webhook: 'hook' } });
    await runPublication(pub, stamp, async () => [art('a.png')], defaultTargets(), { ...ctx(fake), secrets: async () => 'https://hooks.example/shop' });
    expect(body).toContain('Open live diagram');
    expect(body).toContain('v12');
  }
});

test('an unknown target or a bad config fails loudly, and a rejection is reported as skipped, never thrown', async () => {
  // webhook target reports a rejection as skipped, not thrown
  {
    const fake: typeof fetch = (async () => new Response("nope", { status: 403 })) as unknown as typeof fetch;
    const pub = PublicationSchema.parse({ id: 'p', document: 'harbor', formats: ['svg'], target: 'webhook', config: { url: 'https://hook.example/x' } });
    const r = await runPublication(pub, stamp, async () => [art('a.svg', 'svg')], defaultTargets(), ctx(fake));
    expect(r.written).toEqual([]);
    expect(r.skipped[0]!.reason).toBe('403');
  }
  // unknown target fails loudly and config is validated
  {
    const pub = PublicationSchema.parse({ id: 'p', document: 'd', formats: ['png'], target: 'nope', config: {} });
    await expect(runPublication(pub, stamp, async () => [], defaultTargets(), ctx())).rejects.toThrow('unknown target nope');
    const bad = PublicationSchema.parse({ id: 'p', document: 'd', formats: ['png'], target: 'fs', config: {} });
    await expect(runPublication(bad, stamp, async () => [], defaultTargets(), ctx())).rejects.toThrow();
    expect(existsSync('/nonexistent-vantage')).toBe(false);
  }
  // a refused token deploys nothing and reports every file skipped with the reason
  {
    const { calls, fake } = recorder({ jwt: 'x', buckets: [] }, { refuse: true });
    const r = await runPublication(pub, stamp, async () => site(), defaultTargets(), ctx(fake));
    expect(calls).toHaveLength(1);
    expect(r.written).toEqual([]);
    expect(r.skipped.map((s) => s.reason)).toEqual(['upload session: 403 10000 Authentication error', 'upload session: 403 10000 Authentication error']);
  }
});

test('a git publication cannot run a command, name a place outside its repository, or write through a link that leads out', async () => {
  const schema = defaultTargets().get('git')!.configSchema;
  const good = { url: 'https://git.example/shop/docs.git', workdir: '/tmp/x' };
  expect(schema.safeParse(good).success).toBe(true);
  for (const bad of [{ url: '--upload-pack=touch /tmp/owned' }, { url: 'ext::sh -c id' }, { url: 'file:///srv/repo' }, { url: 'https://me:key@git.example/x' }, { branch: '--force' }, { branch: 'a..b' }, { branch: '+main:other' }, { path: '../up' }, { path: '/etc' }, { path: 'docs/.git/hooks' }]) {
    expect([bad, schema.safeParse({ ...good, ...bad }).success]).toEqual([bad, false]);
  }

  const dir = mkdtempSync(join(tmpdir(), 'vantage-git-'));
  const git = (cwd: string, ...args: string[]): string => {
    const r = Bun.spawnSync(['git', '-c', 'user.name=shop', '-c', 'user.email=shop@example.com', ...args], { cwd });
    if (r.exitCode !== 0) throw new Error(r.stderr.toString());
    return r.stdout.toString();
  };
  git(dir, 'init', '-q', '--bare', '-b', 'main', 'remote.git');
  git(dir, 'init', '-q', '-b', 'main', 'seed');
  const outside = mkdtempSync(join(tmpdir(), 'vantage-out-'));
  writeFileSync(join(dir, 'seed/readme.md'), 'docs');
  symlinkSync(outside, join(dir, 'seed/linked'));
  git(join(dir, 'seed'), 'add', '-A');
  git(join(dir, 'seed'), 'commit', '-q', '-m', 'docs: start');
  git(join(dir, 'seed'), 'push', '-q', join(dir, 'remote.git'), 'main');

  const target = gitTargetOver(['file']);
  const send = (path: string, files: Artifact[]) => target.publish({ ...ctx(), config: target.configSchema.parse({ url: `file://${dir}/remote.git`, workdir: join(dir, 'work'), path }) }, files);
  expect((await send('diagrams', [art('harbor.context.png')])).written).toHaveLength(1);
  expect(git(join(dir, 'remote.git'), 'show', 'main:diagrams/harbor.context.png')).toBe('data for harbor.context.png');
  expect((await send('diagrams', [art('harbor.context.png')])).skipped).toEqual([{ artifact: 'harbor.context.png', reason: 'unchanged' }]);
  await expect(send('linked', [art('harbor.context.png')])).rejects.toThrow('leads out of the repository');
  expect(existsSync(join(outside, 'harbor.context.png'))).toBe(false);
});

type Call = { url: string; method: string; auth: string; body: unknown; metadata?: { assets: { config: Record<string, string> } } };
const json = (result: unknown, status = 200) => new Response(JSON.stringify({ success: status < 400, errors: status < 400 ? [] : [{ code: 10000, message: 'Authentication error' }], result }), { status });
const recorder = (session: { jwt: string; buckets: string[][] }, opts: { refuse?: boolean } = {}) => {
  const calls: Call[] = [];
  const fake = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    const auth = String((init?.headers as Record<string, string> | undefined)?.['authorization'] ?? '');
    const body = init?.body instanceof FormData ? [...init.body.keys()] : init?.body ? JSON.parse(String(init.body)) : undefined;
    const meta = init?.body instanceof FormData ? init.body.get('metadata') : null;
    calls.push({ url: u, method: init?.method ?? 'GET', auth, body, ...(meta instanceof Blob ? { metadata: JSON.parse(await meta.text()) } : {}) });
    if (opts.refuse) return json(null, 403);
    if (u.endsWith('/assets-upload-session')) return json(session);
    if (u.includes('/workers/assets/upload')) return json({ jwt: 'done-jwt' }, 201);
    return json({ id: 'site' });
  }) as unknown as typeof fetch;
  return { calls, fake };
};
const site = (): Artifact[] => [
  { kind: 'html', filename: 'index.html', contentType: 'text/html', bytes: new TextEncoder().encode('<h1>home</h1>') as Uint8Array<ArrayBuffer>, stamp },
  { kind: 'html', filename: 'orrery/index.html', contentType: 'text/html', bytes: new TextEncoder().encode('<h1>orrery</h1>') as Uint8Array<ArrayBuffer>, stamp },
];
const pub = PublicationSchema.parse({ id: 'p', document: 'harbor', formats: ['html'], target: 'cloudflare', config: { account: 'acct', script: 'docs-site', endpoint: 'https://cf.example/v4' } });

test('a Cloudflare deploy uploads only what changed, drops a file left out, and keeps header rules in its settings', async () => {
  // a first deploy sends the manifest, uploads what Cloudflare asks for, and deploys with the completion token
  {
    const files = site();
    const probe = recorder({ jwt: 'x', buckets: [] });
    await runPublication(pub, stamp, async () => files, defaultTargets(), ctx(probe.fake));
    const manifest = (probe.calls[0]!.body as { manifest: Record<string, { hash: string; size: number }> }).manifest;
    expect(Object.keys(manifest)).toEqual(['/index.html', '/orrery/index.html']);
    expect(manifest['/index.html']!.hash).toMatch(/^[0-9a-f]{32}$/);
    expect(manifest['/index.html']!.size).toBe(13);
    const hashes = Object.values(manifest).map((m) => m.hash);

    const { calls, fake } = recorder({ jwt: 'upload-jwt', buckets: [hashes] });
    const r = await runPublication(pub, stamp, async () => files, defaultTargets(), ctx(fake));
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'POST https://cf.example/v4/accounts/acct/workers/scripts/docs-site/assets-upload-session',
      'POST https://cf.example/v4/accounts/acct/workers/assets/upload?base64=true',
      'PUT https://cf.example/v4/accounts/acct/workers/scripts/docs-site',
    ]);
    expect(calls[0]!.auth).toBe('Bearer secret-token');
    expect(calls[1]!.auth).toBe('Bearer upload-jwt');
    expect(calls[1]!.body).toEqual(hashes);
    expect(calls[2]!.auth).toBe('Bearer secret-token');
    expect(calls[2]!.body).toEqual(['metadata']);
    expect(r.written.map((w) => w.location)).toEqual(['docs-site/index.html', 'docs-site/orrery/index.html']);
    expect(r.skipped).toEqual([]);
  }
  // a deploy with nothing new uploads nothing and deploys with the session token
  {
    const { calls, fake } = recorder({ jwt: 'complete-already', buckets: [] });
    const r = await runPublication(pub, stamp, async () => site(), defaultTargets(), ctx(fake));
    expect(calls.map((c) => c.method)).toEqual(['POST', 'PUT']);
    expect(r.written).toHaveLength(2);
  }
  // a deploy with one changed file uploads that file alone
  {
    const before = recorder({ jwt: 'x', buckets: [] });
    await runPublication(pub, stamp, async () => site(), defaultTargets(), ctx(before.fake));
    const was = (before.calls[0]!.body as { manifest: Record<string, { hash: string }> }).manifest;
    const changed = site().map((a) => (a.filename === 'orrery/index.html' ? { ...a, bytes: new TextEncoder().encode('<h1>orrery, changed</h1>') as Uint8Array<ArrayBuffer> } : a));
    const look = recorder({ jwt: 'x', buckets: [] });
    await runPublication(pub, stamp, async () => changed, defaultTargets(), ctx(look.fake));
    const now = (look.calls[0]!.body as { manifest: Record<string, { hash: string }> }).manifest;
    expect(now['/index.html']!.hash).toBe(was['/index.html']!.hash);
    expect(now['/orrery/index.html']!.hash).not.toBe(was['/orrery/index.html']!.hash);
    // Cloudflare asks only for the hash it lacks, and only that file goes up.
    const { calls, fake } = recorder({ jwt: 'upload-jwt', buckets: [[now['/orrery/index.html']!.hash]] });
    const r = await runPublication(pub, stamp, async () => changed, defaultTargets(), ctx(fake));
    expect(calls.filter((c) => c.url.includes('/workers/assets/upload')).map((c) => c.body)).toEqual([[now['/orrery/index.html']!.hash]]);
    expect(r.written).toHaveLength(2);
  }
  // a file left out of the artifacts is left out of the manifest, so it leaves the site
  {
    const { calls, fake } = recorder({ jwt: 'complete-already', buckets: [] });
    await runPublication(pub, stamp, async () => site().slice(0, 1), defaultTargets(), ctx(fake));
    expect(Object.keys((calls[0]!.body as { manifest: object }).manifest)).toEqual(['/index.html']);
  }
  // a site's header rules go in the deploy's settings, never among its files
  {
    const { calls, fake } = recorder({ jwt: 'complete-already', buckets: [] });
    const rules = '/_v/*\n  Cache-Control: public, max-age=31536000, immutable\n';
    const headers: Artifact = { kind: 'site', filename: '_headers', contentType: 'text/plain', bytes: new TextEncoder().encode(rules) as Uint8Array<ArrayBuffer>, stamp };
    const r = await runPublication(pub, stamp, async () => [...site(), headers], defaultTargets(), ctx(fake));
    expect(Object.keys((calls[0]!.body as { manifest: object }).manifest)).toEqual(['/index.html', '/orrery/index.html']);
    expect(calls[1]!.metadata!.assets.config).toEqual({ html_handling: 'auto-trailing-slash', not_found_handling: '404-page', _headers: rules });
    expect(r.written.map((w) => w.location)).toEqual(['docs-site/index.html', 'docs-site/orrery/index.html', 'docs-site settings']);
  }
});

test('a token stays out of every log line, and a site a check finds a secret in ships nothing', async () => {
  // the token goes only in the authorization header, never in a log line
  {
    const lines: string[] = [];
    const keep = (m: string, d?: Record<string, unknown>): void => void lines.push(`${m} ${JSON.stringify(d ?? {})}`);
    const log: Logger = { debug: keep, info: keep, warn: keep, error: keep };
    for (const refuse of [false, true]) {
      const { fake } = recorder({ jwt: 'x', buckets: [] }, { refuse });
      await runPublication(pub, stamp, async () => site(), defaultTargets(), { ...ctx(fake), log });
    }
    expect(lines.length).toBeGreaterThan(4);
    expect(lines.filter((l) => l.includes('secret-token'))).toEqual([]);
  }
  // a site a check finds anything in ships nothing, and says what and where
  {
    const sitePub = PublicationSchema.parse({ id: 's', bundle: 'guides', formats: ['site'], site: { url: 'https://docs.example.com' }, audience: 'public', target: 'cloudflare', config: pub.config });
    const leak: Artifact = { kind: 'site', filename: 'orrery/leak.html', contentType: 'text/html', bytes: new TextEncoder().encode('<a href="https://hub.example.com/w/x">x</a>') as Uint8Array<ArrayBuffer>, stamp };
    const ran: string[] = [];
    const own = { id: 'own', description: 'an estate check', run: async () => (ran.push('own'), []) };
    const { calls, fake } = recorder({ jwt: 'x', buckets: [] });
    const failed = runPublication(sitePub, stamp, async () => [...site(), leak], defaultTargets(), { ...ctx(fake), hub: 'https://hub.example.com', checks: [own] });
    await expect(failed).rejects.toBeInstanceOf(ChecksFailed);
    await expect(failed).rejects.toThrow('outside: orrery/leak.html: names the hub (https://hub.example.com)');
    expect(calls).toEqual([]);
    expect(ran).toEqual(['own']);
    const clean = recorder({ jwt: 'complete-already', buckets: [] });
    expect((await runPublication(sitePub, stamp, async () => site(), defaultTargets(), { ...ctx(clean.fake), hub: 'https://hub.example.com' })).written).toHaveLength(2);
  }
});

