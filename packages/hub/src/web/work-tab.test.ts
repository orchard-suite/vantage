/** The Work tab: its filter chips, and who may share a saved view (VAN-5044). */
import { describe, expect, test } from 'bun:test';
import { bare } from '../testing.ts';
import { movedWork } from './space-work.ts';
import { queryPieces } from './work-bulk.ts';

describe('the Work tab', () => {
  test('a query splits into one chip per clause, word, group, and order; one that does not parse, or carries a change, stays one chip as typed', () => {
    expect(queryPieces('state: doing -owner: me basket (label: size=S or label: size=M) sort: -age').map((p) => p.text)).toEqual(['state: doing', '-owner: me', 'basket', '(label: size=S or label: size=M)', 'sort: -age']);
    expect(queryPieces('state: doing -owner: me')[1]).toMatchObject({ field: 'owner', value: 'me', not: true });
    // A query that asks for columns still splits into chips, the columns one of them.
    expect(queryPieces('ref: PEW-* state: open columns: ref,duplicates').map((p) => p.text)).toEqual(['ref: PEW-*', 'state: open', 'columns: ref,duplicates']);
    for (const typed of ['colour: red', 'state: (doing', 'kind: SW | move: done']) expect(queryPieces(typed).map((p) => p.text)).toEqual([typed]);
    expect(queryPieces('  ')).toEqual([]);
  });

  test('a link from before the lists were one opens the same rows, and a link of its own is left alone', () => {
    const to = (q: Record<string, string>, kind?: string) => {
      const at = movedWork({ slug: 'shop' }, q, kind);
      return at && Object.fromEntries(new URL(at, 'http://hub').searchParams);
    };
    expect(to({ kind: 'work' }, 'shop/work')).toMatchObject({ view: 'list', query: 'kind: shop/work state: open' });
    expect(to({ look: 'lineup' })).toMatchObject({ sort: 'lineup' });
    expect(to({ look: 'board', query: 'owner: me' })).toMatchObject({ view: 'board', query: 'owner: me' });
    expect(to({ query: 'saved: late' })).toMatchObject({ view: 'late' });
    expect(to({ label: 'area:web', owner: 'me' })).toEqual({ view: 'list', query: 'owner: me label: area=web' });
    expect(to({ query: '' })).toMatchObject({ view: 'all' });
    for (const own of [{ view: 'mine' }, { query: 'owner: me' }, { sort: 'lineup' }, { view: 'board' }]) expect(to(own)).toBeUndefined();
  });

  test("a view is shared into a space only by a person who writes it; a reader saves only their own", async () => {
    const t = await bare();
    const ada = await t.bearer('ada');
    const grace = await t.bearer('grace');
    const ws = (await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop' }) })).body['slug'] as string;
    await t.json(`/api/v1/workspaces/${ws}/grants`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ role: 'viewer', subjectKind: 'user', subjectId: grace.principal.userId }) });
    const save = (who: { headers: Record<string, string> }, slug: string, body: unknown) => t.json(`/api/v1/queries/${slug}`, { method: 'PUT', headers: who.headers, body: JSON.stringify(body) });
    expect((await save(grace, 'graces-web', { name: 'Web', query: 'label: area=web', space: ws })).status).toBe(403);
    expect((await save(grace, 'graces-own', { name: 'Mine to see', query: 'label: area=web' })).status).toBe(201);
    expect((await save(ada, 'web-work', { name: 'Web work', query: 'label: area=web', space: ws })).status).toBe(201);
    const listed = async (who: { headers: Record<string, string> }) => ((await t.json('/api/v1/queries', { headers: who.headers })).body['queries'] as { slug: string }[]).map((q) => q.slug).sort();
    expect(await listed(grace)).toEqual(['graces-own', 'web-work']);
  });
});
