import { describe, expect, test } from 'bun:test';
import { drain, fixtureFetch, fixtureContext } from '../../testing.ts';
import { keptStore } from '../../kept.ts';
import type { FetchLike } from '../../connector.ts';
import { BatchSchema, splitBatch, type Batch } from '../../batch.ts';
import { confluenceMirrorConnector, ConfluenceMirrorConfigSchema, PAGES_PER_RUN } from './confluence-mirror.ts';

const dir = `${import.meta.dir}/fixtures`;
const config = ConfluenceMirrorConfigSchema.parse({ url: 'https://example.atlassian.net', space: 'PAY', email: 'bot@example.com', token: 'vault:t' });
type Route = Parameters<typeof fixtureFetch>[1][number];

/** The recorded space: two pages of the page list, a folder, the bodies, and one page's files; routes given first answer first. */
const space = (first: readonly Route[] = []) =>
  fixtureFetch(dir, [
    ...first,
    { match: '/spaces?keys=PAY', file: 'confluence-space.json' },
    { match: 'cursor=c2', file: 'confluence-pages-2.json' },
    { match: '/spaces/4242/pages', file: 'confluence-pages-1.json' },
    { match: /restriction-state/, json: { state: 'OPEN' } },
    { match: '/folders/1006', file: 'confluence-folder-1006.json' },
    { match: '/pages?id=', file: 'confluence-bodies.json' },
    { match: '/pages/1003/attachments', file: 'confluence-attachments-1003.json' },
    { match: /\/attachments\?/, json: { results: [] } },
    { match: '/download/', json: 'bytes' },
    { match: '/users-bulk', file: 'confluence-users.json' },
  ]);

const run = async (fetch: FetchLike, kept = keptStore(), over: Partial<typeof config> = {}): Promise<Batch> => {
  const ctx = { ...fixtureContext({ ...config, ...over }, fetch, { 'vault:t': 't' }), kept, files: { put: async () => 'c'.repeat(64) } };
  const [b] = await drain(confluenceMirrorConnector.discover(ctx));
  return b!;
};

describe('a Confluence mirror reads its space (VAN-3202)', () => {
  test('a restricted page, its children, and a page whose restriction cannot be read carry nothing: no title, no text, no files', async () => {
    const f = space([
      { match: '/pages/1007/restriction-state', json: { state: 'VIEW_RESTRICTED' } },
      { match: '/pages/1004/restriction-state', status: 403, json: { message: 'no' } },
    ]);
    const b = await run(f.fetch);
    const hidden = b.wiki!.tree!.filter((n) => n.restricted).map((n) => [n.id, n.title]);
    expect(hidden.sort()).toEqual([
      ['1004', ''],
      ['1007', ''],
      ['1008', ''],
    ]);
    expect(b.wiki!.pages!.map((p) => p.id).sort()).toEqual(['1001', '1002', '1003', '1005']);
    // Neither its text nor its files are ever asked for.
    const asked = f.calls.flatMap((c) => [/[?&]id=([\d,]+)/.exec(c.url)?.[1]?.split(',') ?? [], /\/pages\/(\d+)\/attachments/.exec(c.url)?.[1] ?? []].flat());
    expect(asked.filter((id) => ['1004', '1007', '1008'].includes(id))).toEqual([]);
    expect(JSON.stringify(b.wiki)).not.toContain('Salar');
  });

  test('a page names its maker and the writer of its version as Atlassian accounts with their names, so the hub never credits the mirror\'s owner', async () => {
    const f = space();
    const b = await run(f.fetch);
    const page = (id: string) => b.wiki!.pages!.find((p) => p.id === id)!;
    // Every push the runner makes of it is one the hub takes: Confluence answers a folder's time in milliseconds, a page's as text.
    for (const push of splitBatch({ ...b, source: 'wiki' })) expect(BatchSchema.safeParse(JSON.parse(JSON.stringify(push))).error?.issues ?? []).toEqual([]);
    expect(b.wiki!.tree!.find((n) => n.id === '1006')!.created).toBe('2026-03-01T09:00:00.000Z');
    // A Confluence app account is never a person.
    expect(page('1002').editor).toEqual({ login: 'acct-bot', name: 'Automation for Confluence', system: true });
    expect(page('1001').author).toEqual({ login: 'acct-ada', email: 'ada@example.com', name: 'Ada Example' });
    expect(page('1001').editor).toEqual(page('1001').author);
    expect(page('1005').author).toEqual({ login: 'acct-bob', name: 'Bob Example' });
    // An account the lookup does not answer still names its writer, by its id.
    expect(page('1003').editor).toEqual({ login: 'acct-cy' });
    expect(page('1003').updated).toBe('2026-03-05T09:00:00.000Z');
    const asked = f.calls.filter((c) => c.url.includes('/users-bulk'));
    expect(asked.map((c) => c.method)).toEqual(['POST']);
    expect((JSON.parse(asked[0]!.body!) as { accountIds: string[] }).accountIds.sort()).toEqual(['acct-ada', 'acct-bob', 'acct-bot', 'acct-cy']);
  });

  test('a file that was not sent is read again on the next run, and the space is complete only once it is', async () => {
    const kept = keptStore();
    const first = await run(space([{ match: '/download/attachments/1003/refund%20screen', status: 403, json: { message: 'no' } }]).fetch, kept);
    expect(first.complete).toBeUndefined();
    expect(first.wiki!.pages!.find((p) => p.id === '1003')!.attachments.find((a) => a.id === 'att2001')!.sha256).toBeUndefined();
    const next = await run(space().fetch, kept);
    expect(next.wiki!.pages!.map((p) => p.id)).toEqual(['1003']);
    expect(next.wiki!.pages![0]!.attachments.every((a) => a.sha256)).toBe(true);
    expect(next.complete).toBe(true);
  });

  test('a large space is read a share at a time, and only the run that reads the last page says it read them all', async () => {
    const n = PAGES_PER_RUN + 50;
    const pages = Array.from({ length: n }, (_, i) => ({ id: String(5000 + i), title: `Page ${i}`, parentId: '4999', parentType: 'page', position: i, version: { number: 1 } }));
    const fetch: FetchLike = async (input) => {
      const url = String(input);
      const json = (v: unknown): Response => new Response(JSON.stringify(v), { headers: { 'content-type': 'application/json' } });
      if (url.includes('/spaces?keys=')) return json({ results: [{ id: '4242', key: 'PAY', name: 'Payments', homepageId: '4999' }] });
      if (url.includes('/spaces/4242/pages')) return json({ results: [{ id: '4999', title: 'Payments', version: { number: 1 } }, ...pages] });
      if (url.includes('restriction-state')) return json({ state: 'OPEN' });
      if (url.includes('/pages?id=')) return json({ results: /id=([\d,]+)/.exec(url)![1]!.split(',').map((id) => ({ id, title: `Page ${id}`, version: { number: 1 }, body: { atlas_doc_format: { value: '{"type":"doc","content":[]}' } } })) });
      return json({ results: [] });
    };
    const kept = keptStore();
    const one = await run(fetch, kept);
    expect(one.wiki!.pages!.length).toBe(PAGES_PER_RUN);
    expect(one.full).toBeUndefined();
    expect(one.warnings?.[0]).toContain('51 pages wait for the next run');
    const two = await run(fetch, kept);
    expect(two.wiki!.pages!.length).toBe(51);
    expect(two.full).toBe(true);
    expect(two.complete).toBe(true);
    // A page the hub could not save is read again on its own, and first, even in a run full of a pass.
    expect((await run(fetch, kept, { again: ['5003'] })).wiki!.pages!.map((p) => p.id)).toEqual(['5003']);
    const pass = await run(fetch, kept, { readAll: true, again: [String(5000 + n - 1)] });
    expect(pass.wiki!.pages![0]!.id).toBe(String(5000 + n - 1));
  });
});
