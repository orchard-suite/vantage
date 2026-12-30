/** What the palette finds as a person types: each kind, by the first letters of a key or a word anywhere, and nothing the reader may not open. */
import { beforeAll, describe, expect, test } from 'bun:test';
import { bare, SAMPLE_YAML, type TestApp } from '../testing.ts';
import type { PaletteAnswer } from './search.ts';
import { normalAddress } from '../auth/address.ts';
import { writePrefs } from '../prefs/repo.ts';

describe('the palette search', () => {
  let t: TestApp;
  let ada: { headers: Record<string, string> };
  let sam: { headers: Record<string, string> };
  const ask = async (q: string, headers = ada.headers): Promise<PaletteAnswer> => (await t.json(`/api/v1/palette?q=${encodeURIComponent(q)}`, { headers })).body as unknown as PaletteAnswer;
  /** The documents answered from the reader's spaces. Vantage's own guide is everyone's to open, and its words change with every page. */
  const docsOf = (a: PaletteAnswer): string[] => a.docs.filter((d) => d.where !== 'Vantage guide').map((d) => d.title);
  const write = async (headers: Record<string, string>, method: string, path: string, body: unknown): Promise<Record<string, unknown>> => {
    const r = await t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...headers }, body: JSON.stringify(body) });
    if (r.status >= 300) throw new Error(`${path}: ${JSON.stringify(r.body)}`);
    return r.body;
  };

  beforeAll(async () => {
    t = await bare();
    ada = await t.bearer('ada');
    sam = await t.bearer('sam');
    await t.ctx.db.query("update users set display_name = 'Sam Sample' where subject = 'sam'");
    await write(ada.headers, 'POST', '/workspaces', { name: 'Beacon' });
    await write(sam.headers, 'POST', '/workspaces', { name: 'Hidden lab' });
    await write(ada.headers, 'POST', '/workspaces/beacon/documents', { name: 'Beacon map', yaml: 'title: Beacon map\nkind: { prefix: BCN, name: Beacon roadmap, base: work-item }\nviews: []\n' });
    await write(ada.headers, 'PUT', '/items', { kind: 'BCN', title: 'A reader sees what waits on them' });
    for (let i = 0; i < 11; i++) await write(ada.headers, 'PUT', '/items', { kind: 'BCN', title: `Filler work number ${i}` });
    await write(ada.headers, 'POST', '/workspaces/beacon/registries', { prefix: 'BEA', name: 'Beacon decisions' });
    await write(ada.headers, 'POST', '/registries/BEA/decisions', { title: 'Only the change feed leaves the hub', category: 3, decidedOn: '2026-11-20', context: '', decision: 'Nothing else leaves.', consequences: '' });
    await write(ada.headers, 'POST', '/workspaces/beacon/documents', { name: 'Shop picture', yaml: SAMPLE_YAML });
    await write(sam.headers, 'POST', '/workspaces/hidden-lab/documents', { name: 'Secret shop picture', yaml: SAMPLE_YAML });
  }, 30_000);

  test('a key matches as it begins, and a word anywhere in a title', async () => {
    const byKey = await ask('BCN-1');
    expect(byKey.items.map((i) => i.key)).toContain('BCN-1');
    expect(byKey.items.map((i) => i.key)).toContain('BCN-10');
    expect(byKey.items.every((i) => i.key!.startsWith('BCN-1'))).toBe(true);
    const byWord = await ask('waits on');
    expect(byWord.items[0]).toMatchObject({ key: 'BCN-1', title: 'A reader sees what waits on them', href: '/w/beacon/work/BCN-1', where: 'Beacon', mark: { ring: 'not-started' } });
    // An item says its state in its kind's words, and narrows a work list to what sits under it.
    expect(byWord.items[0]!.state).toMatch(/^[A-Z]/);
    expect(byWord.items[0]!.filter).toBe('under: BCN-1');
  });

  test('finds spaces, records, documents, and people, a few of each', async () => {
    const a = await ask('bea');
    expect(a.spaces.map((s) => s.title)).toEqual(['Beacon']);
    expect(a.records[0]).toMatchObject({ key: 'BEA-3001', href: '/w/beacon/decisions/BEA-3001', filter: 'rests-on: BEA-3001', mark: { seal: 'accepted' } });
    expect(a.spaces[0]!.filter).toBe('workspace: beacon');
    // A kind's setup is never a document (VAN-3068).
    expect(a.docs.map((d) => d.title)).not.toContain('Beacon map');
    expect(docsOf(await ask('picture'))).toEqual(['Shop picture']);
    expect((await ask('filler')).items.length).toBe(5);
    expect((await ask('feed')).records.map((r) => r.key)).toEqual(['BEA-3001']);
    const people = await ask('sample');
    expect(people.people.map((p) => p.title)).toEqual(['Sam Sample']);
    expect(people.people[0]!.mark).toEqual({ person: normalAddress('sam@example.com')! });
  });

  test('a name typed from its start does not lead, or a topic does not find who to ask', async () => {
    const id = (await t.ctx.db.query<{ id: string }>("select id from users where subject = 'sam'"))[0]!.id;
    await writePrefs(t.ctx.db, id, { 'profile.about': { text: '', ask: ['Refunds'] } });
    for (const [q, first, where] of [['sa', true, undefined], ['sample', true, undefined], ['ampl', undefined, undefined], ['refund', undefined, 'Ask about Refunds']] as const) {
      const hit = (await ask(q)).people.find((h) => h.title === 'Sam Sample');
      expect([q, hit?.href, hit?.first, hit?.where]).toEqual([q, `/people/${id}`, first, where]);
    }
  });

  test('never answers what the reader may not open', async () => {
    const a = await ask('shop picture');
    expect(docsOf(a)).toEqual(['Shop picture']);
    expect((await ask('hidden')).spaces).toEqual([]);
    expect(docsOf(await ask('secret', sam.headers))).toEqual(['Secret shop picture']);
  });

  test('nothing typed answers nothing, and a percent sign matches only itself', async () => {
    const empty = await ask('  ');
    expect([empty.spaces, empty.items, empty.records, empty.docs, empty.people].every((l) => l.length === 0)).toBe(true);
    const pct = await ask('%');
    expect(pct.items.length + pct.docs.length + pct.records.length).toBe(0);
  });
});
