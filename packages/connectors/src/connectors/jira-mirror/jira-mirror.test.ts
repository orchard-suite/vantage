import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { drain, fixtureFetch, fixtureContext, TEST_NOW } from '../../testing.ts';
import { keptStore } from '../../kept.ts';
import { memoryLogger, type FetchLike } from '../../connector.ts';
import { hubFiles } from '../../runner.ts';
import { BatchSchema, splitBatch, WARNINGS_MAX, type Batch } from '../../batch.ts';
import type { Ticket } from '../../trackers/ticket.ts';
import { jiraMirrorConnector, JiraMirrorConfigSchema, OVERLAP_MINUTES } from './jira-mirror.ts';
import { setupRoutes } from '../../trackers/jira-setup.test.ts';

const dir = `${import.meta.dir}/../../trackers/fixtures`;
const config = JiraMirrorConfigSchema.parse({ url: 'https://example.atlassian.net', project: 'BCN', email: 'ada@example.com', token: 'https://vault.example.com/secrets/jira' });

const [BCN1] = (JSON.parse(readFileSync(`${dir}/jira-search.json`, 'utf8')) as { issues: unknown[] }).issues;

/** The site; `setup` is the status its project's statuses answer, `changed: false` answers a search with nothing, `file` is the status the attachment's download answers, `issue` the status BCN-1 answers by key, in bulk and alone. */
function site(o: { changed?: boolean; file?: number; issue?: number; setup?: number } = {}) {
  return fixtureFetch(dir, [
    ...setupRoutes(o.setup ? { refused: o.setup } : {}),
    { match: /\/issue\/bulkfetch$/, json: { issues: o.issue === 404 ? [] : [BCN1], issueErrors: [] } },
    o.changed === false ? { match: /\/search\/jql$/, json: { issues: [], isLast: true } } : { match: /\/search\/jql$/, file: 'jira-search.json' },
    { match: /\/comment\?startAt=1/, json: { comments: [] } },
    { match: /\/attachment\/content\/20$/, json: 'png!', status: o.file ?? 200 },
    { match: /\/issue\/BCN-1\?fields=/, json: o.issue === 404 ? { errorMessages: ['Issue does not exist'] } : BCN1, status: o.issue ?? 200 },
  ]);
}

function run(kept = keptStore(), files: Uint8Array[] = [], o: Parameters<typeof site>[0] = {}, read = config) {
  const f = site(o);
  const ctx = { ...fixtureContext(read, f.fetch, { 'https://vault.example.com/secrets/jira': 't' }), kept, files: { put: async (body: ReadableStream<Uint8Array>) => (files.push(new Uint8Array(await new Response(body).arrayBuffer())), 'b'.repeat(64)) } };
  return { f, kept, files, batches: drain(jiraMirrorConnector.discover(ctx)) };
}

test('the project\'s setup rides in every run and first in a split push, and a setup Jira refuses is a warning, never lost tickets (VAN-3052)', async () => {
  // every run carries the project's setup after its tickets; a setup Jira refuses is a warning, and the tickets still go (VAN-3052)
  {
    const [batch] = await run().batches;
    expect(batch!.setup!.statuses).toHaveLength(7);
    expect(batch!.setup!.boards.map((b) => b.name)).toEqual(['BCN board', "Ada's BCN board", "Bob's BCN board", 'Client view']);
    expect(BatchSchema.parse(batch).setup).toEqual(batch!.setup!);
    const [refused] = await run(keptStore(), [], { setup: 403 }).batches;
    expect(refused!.setup).toBeUndefined();
    expect(refused!.tickets!.map((t) => t.key)).toEqual(['BCN-1', 'BCN-2']);
    expect(refused!.warnings!.some((w) => w.startsWith("the project's statuses and boards were not read"))).toBe(true);
  }
  // a batch too big for one push sends its setup first, so the hub writes every ticket by the mapping it makes
  {
    const [batch] = await run().batches;
    const pushes = splitBatch({ ...batch!, tickets: Array.from({ length: 30 }, (_, i) => ({ ...batch!.tickets![0]!, key: `BCN-${i + 10}` })) }, 20_000);
    expect(pushes.length).toBeGreaterThan(2);
    expect(pushes[0]!.setup).toEqual(batch!.setup!);
    expect(pushes.slice(1).every((p) => p.setup === undefined)).toBe(true);
  }
  // a batch of many tickets goes as partial slices, each under the push size
  {
    const t = (key: string): Ticket => ({ key, url: `https://example.atlassian.net/browse/${key}`, title: key, body: 'x'.repeat(400), created: '2026-01-01T00:00:00.000Z', fields: {}, links: [], comments: [], attachments: [] });
    const batch: Batch = { source: 'jira', observed: '2026-01-01T00:00:00.000Z', entities: [], relations: [], tickets: Array.from({ length: 30 }, (_, i) => t(`BCN-${i + 1}`)) };
    const out = splitBatch(batch, 4_000);
    expect(out.length).toBeGreaterThan(2);
    expect(out.flatMap((b) => b.tickets ?? []).map((x) => x.key)).toEqual(batch.tickets!.map((x) => x.key));
    expect(out.slice(0, -1).every((b) => b.partial && Buffer.byteLength(JSON.stringify(b)) <= 4_000)).toBe(true);
  }
});

test('a run reads every ticket the first time, only what changed after, and every ticket again when asked or when its state predates owed files, never sending a file twice (VAN-3078)', async () => {
  // its first run reads every issue and sends each attachment once, naming it by hash
  {
    const r = run();
    const [batch] = await r.batches;
    expect(JSON.parse(r.f.calls.find((c) => c.url.endsWith('/search/jql'))!.body!).jql).toBe('project = "BCN" ORDER BY key ASC');
    expect(batch!.entities).toEqual([]);
    expect(batch!.tickets!.map((t) => t.key)).toEqual(['BCN-1', 'BCN-2']);
    expect(batch!.tickets![0]!.attachments[0]).toMatchObject({ id: '20', sha256: 'b'.repeat(64) });
    expect(r.files.map((b) => new TextDecoder().decode(b))).toEqual(['"png!"']);
    expect(r.kept.get('jira-mirror:since')).toBe(new Date(TEST_NOW).toISOString());
  }
  // a later run reads only what Jira changed since the last, with overlap, and never sends a file twice
  {
    const before = new Date(Date.parse(new Date(TEST_NOW).toISOString()) - 60 * 60_000).toISOString();
    const r = run(keptStore({ 'jira-mirror:since': before, 'jira-mirror:files': { '20': 'c'.repeat(64) }, 'jira-mirror:owed': {} }));
    const [batch] = await r.batches;
    expect(JSON.parse(r.f.calls.find((c) => c.url.endsWith('/search/jql'))!.body!).jql).toBe(`project = "BCN" AND updated >= -${60 + OVERLAP_MINUTES}m ORDER BY key ASC`);
    expect(r.files).toEqual([]);
    expect(batch!.tickets![0]!.attachments[0]!.sha256).toBe('c'.repeat(64));
    expect(batch!.full).toBeUndefined();
  }
  // a run the hub asks to read all reads every ticket again, says so, and still sends no file twice (VAN-3078)
  {
    const before = new Date(Date.parse(TEST_NOW) - 60 * 60_000).toISOString();
    const r = run(keptStore({ 'jira-mirror:since': before, 'jira-mirror:files': { '20': 'c'.repeat(64) }, 'jira-mirror:owed': {} }), [], {}, jiraMirrorConnector.readAll!(config));
    const [batch] = await r.batches;
    expect(JSON.parse(r.f.calls.find((c) => c.url.endsWith('/search/jql'))!.body!).jql).toBe('project = "BCN" ORDER BY key ASC');
    expect(r.files).toEqual([]);
    expect(batch).toMatchObject({ full: true, complete: true });
  }
  // state kept before files were owed reads every ticket once more, so a file it lost is found and sent
  {
    const before = new Date(Date.parse(TEST_NOW) - 60 * 60_000).toISOString();
    const r = run(keptStore({ 'jira-mirror:since': before, 'jira-mirror:files': {} }));
    const [batch] = await r.batches;
    expect(JSON.parse(r.f.calls.find((c) => c.url.endsWith('/search/jql'))!.body!).jql).toBe('project = "BCN" ORDER BY key ASC');
    expect(r.files.length).toBe(1);
    expect(r.kept.get('jira-mirror:owed')).toEqual({});
    expect(batch!.complete).toBe(true);
  }
});

test('a file that fails is owed until it reaches the hub, and the copy says complete only once nothing is owed', async () => {
  // a file that fails is owed: the copy does not say complete, and the next run sends it first though its ticket did not change
  {
    const r1 = run(keptStore(), [], { file: 500 });
    const [b1] = await r1.batches;
    expect(b1!.complete).toBeUndefined();
    expect(b1!.tickets![0]!.attachments[0]!.sha256).toBeUndefined();
    expect(r1.kept.get('jira-mirror:owed')).toEqual({ 'BCN-1': ['20'] });
    const r2 = run(keptStore(r1.kept.entries()), [], { changed: false });
    const [b2] = await r2.batches;
    expect(JSON.parse(r2.f.calls.find((c) => c.url.endsWith('/search/jql'))!.body!).jql).toContain('AND updated >=');
    expect(JSON.parse(r2.f.calls.find((c) => c.url.endsWith('/issue/bulkfetch'))!.body!).issueIdsOrKeys).toEqual(['BCN-1']);
    expect(r2.f.calls.some((c) => c.url.includes('/issue/BCN-1?fields='))).toBe(false);
    expect(r2.files.map((b) => new TextDecoder().decode(b))).toEqual(['"png!"']);
    expect(b2!.tickets!.map((t) => [t.key, t.attachments[0]?.sha256])).toEqual([['BCN-1', 'b'.repeat(64)]]);
    expect(r2.kept.get('jira-mirror:owed')).toEqual({});
    expect(b2!.complete).toBe(true);
  }
  // an owed file whose ticket Jira no longer answers is let go, and the copy completes
  {
    const before = new Date(Date.parse(TEST_NOW) - 60 * 60_000).toISOString();
    const r = run(keptStore({ 'jira-mirror:since': before, 'jira-mirror:files': {}, 'jira-mirror:owed': { 'BCN-1': ['20'] } }), [], { changed: false, issue: 404 });
    const [batch] = await r.batches;
    const asked = r.f.calls.map((c) => c.url.replace('https://example.atlassian.net/rest/api/3', ''));
    const from = asked.indexOf('/search/jql');
    expect(asked.slice(from, from + 3)).toEqual(['/search/jql', '/issue/bulkfetch', '/issue/BCN-1?fields=' + JSON.parse(r.f.calls[from + 1]!.body!).fields.join(',')]);
    expect(batch!.tickets).toEqual([]);
    expect(r.kept.get('jira-mirror:owed')).toEqual({});
    expect(batch!.complete).toBe(true);
  }
  // a ticket that owes a file and that the search read anyway is not read again
  {
    const before = new Date(Date.parse(TEST_NOW) - 60 * 60_000).toISOString();
    const r = run(keptStore({ 'jira-mirror:since': before, 'jira-mirror:files': {}, 'jira-mirror:owed': { 'BCN-1': ['20'] } }));
    const [batch] = await r.batches;
    expect(r.f.calls.some((c) => c.url.endsWith('/bulkfetch') || c.url.includes('?fields='))).toBe(false);
    expect(batch!.tickets!.map((t) => t.key)).toEqual(['BCN-1', 'BCN-2']);
    expect(r.files.length).toBe(1);
    expect(batch!.complete).toBe(true);
  }
  // a mail attachment, typed with its folded MIME header and holding no bytes, still reaches the hub and is owed no more
  {
    const fields = (BCN1 as { fields: Record<string, unknown> }).fields;
    const mailed = { ...(BCN1 as object), fields: { ...fields, attachment: [{ id: '21', filename: 'image1.jpeg', content: 'https://example.atlassian.net/rest/api/3/attachment/content/21', size: 0, mimeType: 'image/jpeg;\r\n\tname=image1.jpeg;\r\n\tx-apple-part-url=516F0000-AAAA' }] } };
    const f = fixtureFetch(dir, [
      ...setupRoutes(),
      { match: /\/search\/jql$/, json: { issues: [mailed], isLast: true } },
      { match: /\/comment\?startAt=1/, json: { comments: [] } },
    ]);
    const jira: FetchLike = async (input, init) => (String(input).endsWith('/attachment/content/21') ? new Response(new Uint8Array()) : f.fetch(input, init));
    const got: { type: string | null; bytes: number }[] = [];
    const hub = Bun.serve({
      port: 0,
      async fetch(req) {
        if (req.method === 'HEAD') return new Response(null, { status: 404 });
        got.push({ type: req.headers.get('content-type'), bytes: (await req.arrayBuffer()).byteLength });
        return new Response(null, { status: 204 });
      },
    });
    try {
      const kept = keptStore();
      const files = hubFiles((url, init) => fetch(url, init), `http://127.0.0.1:${hub.port}/files`, memoryLogger());
      const ctx = { ...fixtureContext(config, jira, { 'https://vault.example.com/secrets/jira': 't' }), kept, files };
      const [batch] = await drain(jiraMirrorConnector.discover(ctx));
      expect(got).toEqual([{ type: 'image/jpeg', bytes: 0 }]);
      expect(batch!.tickets![0]!.attachments[0]).toMatchObject({ id: '21', contentType: 'image/jpeg', size: 0, sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' });
      expect(kept.get('jira-mirror:owed')).toEqual({});
      expect(batch!.complete).toBe(true);
    } finally {
      hub.stop(true);
    }
  }
});

test('a run that stops partway keeps the files it sent and those owed, never the time it read from', async () => {
  // a run that fails partway holds the files it sent and those still owed, never the time it read from, so a copy asked to read all reads all again
  {
    const before = new Date(Date.parse(TEST_NOW) - 60 * 60_000).toISOString();
    const start = { 'jira-mirror:since': before, 'jira-mirror:files': {}, 'jira-mirror:owed': { 'BCN-7': ['70'] } };
    const r = run(keptStore(start), [], {}, jiraMirrorConnector.readAll!(config));
    await r.batches;
    // The batch never landed: the runner stores only what the run held.
    const held = r.kept.held()!;
    expect(held['jira-mirror:since']).toBe(before);
    expect(held['jira-mirror:files']).toEqual({ '20': 'b'.repeat(64) });
    expect(held['jira-mirror:owed']).toEqual({ 'BCN-7': ['70'] });
    const again = run(keptStore(held), [], {}, jiraMirrorConnector.readAll!(config));
    const [batch] = await again.batches;
    expect(JSON.parse(again.f.calls.find((c) => c.url.endsWith('/search/jql'))!.body!).jql).toBe('project = "BCN" ORDER BY key ASC');
    expect(again.files).toEqual([]);
    expect(batch).toMatchObject({ full: true, complete: true });
  }
  // a run stopped while it sends a file stops, instead of owing every file after it
  {
    const stop = new AbortController();
    const f = site();
    const kept = keptStore();
    const ctx = { ...fixtureContext(config, f.fetch, { 'https://vault.example.com/secrets/jira': 't' }), signal: stop.signal, kept, files: { put: async () => { stop.abort(new Error('connector run exceeded 7200s')); throw new Error('aborted'); } } };
    await expect(drain(jiraMirrorConnector.discover(ctx))).rejects.toThrow('aborted');
    expect(kept.held()).toBeUndefined();
  }
});

test('a busy site is waited out, as it names, and the run goes on', async () => {
  const f = site();
  let busy = 2;
  const fetch: typeof f.fetch = async (input, init) => {
    if (String(input).endsWith('/search/jql') && busy-- > 0) return new Response('{"errorMessages":["The request has been rate-limited."]}', { status: 429, headers: { 'retry-after': '0', 'ratelimit-reason': 'jira-burst-based' } });
    return f.fetch(input, init);
  };
  const ctx = { ...fixtureContext(config, fetch, { 'https://vault.example.com/secrets/jira': 't' }), kept: keptStore(), files: { put: async () => 'b'.repeat(64) } };
  const [batch] = await drain(jiraMirrorConnector.discover(ctx));
  expect(batch!.tickets!.map((t) => t.key)).toEqual(['BCN-1', 'BCN-2']);
  expect(ctx.log.records.filter((l) => l.message === 'site busy, waiting').map((l) => l.fields?.['status'])).toEqual([429, 429]);
});

test('the mapping\'s fields are resolved once a run and read by every search and bulk read; a field the site lacks is a warning, never a failure', async () => {
  // the mapping's fields are resolved once a run and read by every search and bulk read; one the site lacks is a warning, not a failure
  {
    const before = new Date(Date.parse(TEST_NOW) - 60 * 60_000).toISOString();
    const named = jiraMirrorConnector.readFields!(config, ['Status', 'Project Number', 'Client Programme']);
    expect(named.fields).toEqual(['Status', 'Project Number', 'Client Programme']);
    expect(jiraMirrorConnector.readFields!(named, ['Status', 'Story Points']).fields).toEqual(['Status', 'Project Number', 'Client Programme', 'Story Points']);
    const f = fixtureFetch(dir, [
      ...setupRoutes(),
      { match: /\/rest\/api\/3\/field$/, file: 'jira-fields.json' },
      { match: /\/issue\/bulkfetch$/, json: { issues: [{ ...(BCN1 as object), fields: { ...(BCN1 as { fields: object }).fields, customfield_10042: '4417' } }] } },
      { match: /\/search\/jql$/, json: { issues: [], isLast: true } },
      { match: /\/comment\?startAt=1/, json: { comments: [] } },
    ]);
    const ctx = { ...fixtureContext(named, f.fetch, { 'https://vault.example.com/secrets/jira': 't' }), kept: keptStore({ 'jira-mirror:since': before, 'jira-mirror:files': { '20': 'c'.repeat(64) }, 'jira-mirror:owed': { 'BCN-1': ['21'] } }), files: { put: async () => 'b'.repeat(64) } };
    const [batch] = await drain(jiraMirrorConnector.discover(ctx));
    expect(f.calls.filter((c) => c.url.endsWith('/rest/api/3/field')).length).toBe(1);
    expect(JSON.parse(f.calls.find((c) => c.url.endsWith('/search/jql'))!.body!).fields).toContain('customfield_10042');
    expect(JSON.parse(f.calls.find((c) => c.url.endsWith('/bulkfetch'))!.body!).fields).toContain('customfield_10042');
    expect(batch!.tickets![0]!.fields['Project Number']).toEqual({ type: 'text', value: '4417' });
    expect(batch!.warnings).toEqual(['the mapping names Jira field Client Programme: the site has no such field']);
  }
  // a mapping that names hundreds of fields, many the site lacks, still reads and sends a batch the hub takes
  {
    const names = [...Array.from({ length: 190 }, (_, i) => `customfield_${20000 + i}`), ...Array.from({ length: 60 }, (_, i) => `Retired field ${i} ${'x'.repeat(500)}`)];
    const named = JiraMirrorConfigSchema.parse(jiraMirrorConnector.readFields!(config, names));
    const fields = names.slice(0, 190).map((id) => ({ id, name: id, custom: true, schema: { type: 'string' } }));
    const f = fixtureFetch(dir, [
      ...setupRoutes(),
      { match: /\/rest\/api\/3\/field$/, json: fields },
      { match: /\/search\/jql$/, json: { issues: [], isLast: true } },
    ]);
    const ctx = { ...fixtureContext(named, f.fetch, { 'https://vault.example.com/secrets/jira': 't' }), kept: keptStore({ 'jira-mirror:since': new Date(Date.parse(TEST_NOW) - 60_000).toISOString(), 'jira-mirror:files': {}, 'jira-mirror:owed': {} }), files: { put: async () => 'b'.repeat(64) } };
    const [batch] = await drain(jiraMirrorConnector.discover(ctx));
    expect(JSON.parse(f.calls.find((c) => c.url.endsWith('/search/jql'))!.body!).fields).toContain('customfield_20189');
    expect(BatchSchema.safeParse(batch).success).toBe(true);
    expect(batch!.warnings!.length).toBe(WARNINGS_MAX);
    expect(batch!.warnings!.at(-1)).toBe('and 11 more warnings');
  }
  // a run whose mapping names only the usual fields reads no field list and warns of nothing
  {
    const r = run(keptStore(), [], {}, jiraMirrorConnector.readFields!(config, ['Status', 'Issue Type', 'Assignee']));
    const [batch] = await r.batches;
    expect(r.f.calls.some((c) => c.url.endsWith('/rest/api/3/field'))).toBe(false);
    expect(batch!.warnings).toBeUndefined();
  }
});

test('a run between nets reads only the tickets the tracker\'s events named; a net reads what changed and the named tickets the search missed', async () => {
  // a run between nets reads only the tickets the tracker's events named, by key, and keeps its mark of what changed
  {
    const before = new Date(Date.parse(TEST_NOW) - 60 * 60_000).toISOString();
    const named = jiraMirrorConnector.readKeys!(config, ['BCN-1'], false);
    const r = run(keptStore({ 'jira-mirror:since': before, 'jira-mirror:files': { '20': 'c'.repeat(64) }, 'jira-mirror:owed': {} }), [], {}, named);
    const [batch] = await r.batches;
    expect(r.f.calls.some((c) => c.url.endsWith('/search/jql'))).toBe(false);
    expect(JSON.parse(r.f.calls.find((c) => c.url.endsWith('/issue/bulkfetch'))!.body!).issueIdsOrKeys).toEqual(['BCN-1']);
    expect(batch!.tickets!.map((t) => t.key)).toEqual(['BCN-1']);
    expect(batch!.setup).toBeUndefined();
    expect(batch!.complete).toBeUndefined();
    expect(r.kept.entries()['jira-mirror:since']).toBe(before);
  }
  // a net reads what changed since its mark and the named tickets the search did not find; with nothing named it is the run of today
  {
    const before = new Date(Date.parse(TEST_NOW) - 60 * 60_000).toISOString();
    expect(jiraMirrorConnector.readKeys!(config, [], true)).toEqual(config);
    const r = run(keptStore({ 'jira-mirror:since': before, 'jira-mirror:files': { '20': 'c'.repeat(64) }, 'jira-mirror:owed': {} }), [], {}, jiraMirrorConnector.readKeys!(config, ['BCN-1', 'BCN-9'], true));
    const [batch] = await r.batches;
    expect(JSON.parse(r.f.calls.find((c) => c.url.endsWith('/search/jql'))!.body!).jql).toBe(`project = "BCN" AND updated >= -${60 + OVERLAP_MINUTES}m ORDER BY key ASC`);
    expect(JSON.parse(r.f.calls.find((c) => c.url.endsWith('/issue/bulkfetch'))!.body!).issueIdsOrKeys).toEqual(['BCN-9']);
    expect(batch!.setup).toBeDefined();
    expect(r.kept.entries()['jira-mirror:since']).toBe(new Date(TEST_NOW).toISOString());
  }
});


test('what the team uses in Jira is read about once a day, never by a run that reads every ticket, and a run between nets keeps its mark', async () => {
  const at = (hours: number): string => new Date(Date.parse(TEST_NOW) - hours * 3_600_000).toISOString();
  const from = (uses?: string) => keptStore({ 'jira-mirror:since': at(1), 'jira-mirror:files': {}, 'jira-mirror:owed': {}, ...(uses ? { 'jira-mirror:uses': uses } : {}) });
  const uses = async (r: ReturnType<typeof run>) => (await r.batches)[0]!.setup?.uses?.read;
  expect(await uses(run())).toBeUndefined();
  const first = run(from());
  expect(await uses(first)).toBe(TEST_NOW);
  expect(first.kept.entries()['jira-mirror:uses']).toBe(TEST_NOW);
  const again = run(from(at(2)));
  expect(await uses(again)).toBeUndefined();
  expect(again.kept.entries()['jira-mirror:uses']).toBe(at(2));
  expect(await uses(run(from(at(24))))).toBe(TEST_NOW);
  const between = run(from(at(2)), [], {}, { ...config, keys: ['BCN-1'], keysOnly: true });
  await between.batches;
  expect(between.kept.entries()['jira-mirror:uses']).toBe(at(2));
});

test('a service desk\'s requests say their type, whom staff filed them for, who approves them, and which comments the customer sees, and its setup says what it promises; a plain project says none of it (VAN-3155)', async () => {
  const sd = 'com.atlassian.servicedesk';
  const custom = (n: number, name: string, schema: Record<string, string>) => ({ id: `customfield_${n}`, name, custom: true, schema });
  const bob = { accountId: 'acct-bob', emailAddress: 'bob@example.com', displayName: 'Bob Example' };
  const at = (iso: string) => ({ epochMillis: Date.parse(iso) });
  const HOUR = 3_600_000;
  const fields = (over: Record<string, unknown>) => ({ ...(BCN1 as { fields: Record<string, unknown> }).fields, ...over });
  const cycle = (start: string, stop: string, goal: number, elapsed: number) => ({ startTime: at(start), stopTime: at(stop), goalDuration: { millis: goal * HOUR }, elapsedTime: { millis: elapsed * HOUR } });
  const issues = [
    {
      ...(BCN1 as object),
      fields: fields({
        customfield_1: { requestType: { id: '7', name: 'Get a laptop' } },
        customfield_2: [{ finalDecision: 'approved', approvers: [{ approver: { accountId: 'acct-old' } }] }, { finalDecision: 'pending', approvers: [{ approver: bob }] }],
        customfield_3: 'Grace Caller',
        customfield_4: 'grace@example.com',
        comment: { total: 2, comments: [{ id: 'c1', author: bob, body: 'Seen by all', created: '2026-01-02T00:00:00.000Z', jsdPublic: true }, { id: 'c2', author: bob, body: 'Ours', created: '2026-01-02T00:00:00.000Z', jsdPublic: false }] },
        attachment: [],
        // Two working days on a clock that sleeps, and a week on one that does not.
        customfield_5: { name: 'Time to resolution', completedCycles: [cycle('2026-10-05T14:00:00Z', '2026-10-07T14:00:00Z', 16, 16)] },
        customfield_6: { name: 'Time to first response', completedCycles: [], ongoingCycle: { startTime: at('2026-10-05T00:00:00Z'), breachTime: at('2026-10-06T00:00:00Z'), goalDuration: { millis: 24 * HOUR } } },
        customfield_7: { name: 'Time to approve normal change', completedCycles: [cycle('2026-10-05T14:00:00Z', '2026-10-05T15:00:00Z', 4, 1)] },
      }),
    },
  ];
  const desk = (type: string) => {
    const f = fixtureFetch(dir, [
      { match: /\/project\/BCN$/, json: { id: '10000', key: 'BCN', name: 'Beacon', projectTypeKey: type } },
      { match: /\/api\/3\/field$/, json: [custom(1, 'Request Type', { type: 'sd-customerrequesttype', custom: `${sd}:vp-origin` }), custom(2, 'Approvals', { type: 'sd-approvals', custom: `${sd}.approvals-plugin:sd-approvals` }), custom(3, 'Caller', { type: 'string' }), custom(4, 'Caller Email', { type: 'string' }), ...['Time to resolution', 'Time to first response', 'Time to approve normal change'].map((n, i) => custom(5 + i, n, { type: 'sd-servicelevelagreement', custom: `${sd}:sd-sla-field` }))] },
      { match: /\/servicedesk\/BCN\/requesttype\?/, json: { isLastPage: true, values: [{ id: 7, name: 'Get a laptop', description: 'New or a swap', issueTypeId: '1' }] } },
      { match: /\/servicedesk\/BCN\/queue\?/, json: { errorMessage: 'no' }, status: 403 },
      { match: /\/search\/jql$/, json: { issues, isLast: true } },
      ...setupRoutes(),
    ]);
    return drain(jiraMirrorConnector.discover({ ...fixtureContext(config, f.fetch, { 'https://vault.example.com/secrets/jira': 't' }), kept: keptStore() }));
  };
  const [batch] = await desk('service_desk');
  BatchSchema.parse(batch);
  const [t] = batch!.tickets!;
  expect(t!.desk).toEqual({ type: 'Get a laptop', caller: { email: 'grace@example.com', name: 'Grace Caller' }, approvers: [{ login: 'acct-bob', email: 'bob@example.com', name: 'Bob Example' }] });
  expect(t!.comments.map((c) => c.audience)).toEqual(['public', 'team']);
  expect(batch!.setup!.desk).toEqual({
    types: [{ id: '7', name: 'Get a laptop', about: 'New or a swap', of: 'Task' }],
    queues: [],
    targets: [
      { name: 'Time to resolution', minutes: 960, tickets: 1, measures: 'resolve' },
      { name: 'Time to first response', minutes: 1440, tickets: 1, measures: 'answer', around: true },
      { name: 'Time to approve normal change', minutes: 240, tickets: 1 },
    ],
    unread: [{ part: 'queues', why: "Jira answered 403 to the mirror's sign-in", reach: 'Service Desk Team, on this project' }],
  });
  const [plain] = await desk('software');
  expect(plain!.tickets![0]!.desk).toBeUndefined();
  expect(plain!.tickets![0]!.comments.every((c) => c.audience === undefined)).toBe(true);
  expect(plain!.setup!.desk).toBeUndefined();
});
