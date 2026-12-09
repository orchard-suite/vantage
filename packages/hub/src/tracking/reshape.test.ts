/** Reshaping work (VAN-0007): a criterion to a part and back, a split, and a merge, each one act through the gate, and each a change a proposal carries. */
import { afterEach, describe, expect, test } from 'bun:test';
import { testApp, type TestApp } from '../testing.ts';
import { runAction } from '../mcp/item-tools.ts';
import { itemPart } from '../text/items.ts';
import { findItem } from './access.ts';
import { refusal, SHAPED } from './footing-kit.ts';
import { claim } from './work.ts';
import { link, move, note, put } from './write.ts';

const opened: TestApp[] = [];
afterEach(async () => {
  for (const t of opened.splice(0)) await t.ctx.db.close();
});

const KINDS = [
  'title: Team work\nkind: { prefix: TW, name: Team work, base: agentic-work, parts: [TW] }\nviews: []\n',
  'title: Team proposals\nkind: { prefix: PROP, name: Team proposals, base: proposal }\nviews: []\n',
];

const TWO = '## Done when\n\n- A price shows in a second.\n- The cache empties when a price changes,\n  within a minute.\n';

/** ADA-1 with two criteria, and the act each test makes on it. */
async function world() {
  const t = await testApp();
  opened.push(t);
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of KINDS) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const p = ada.principal;
  await put(t.ctx, p, { kind: 'TW', title: 'Prices load fast', owner: 'me', body: TWO }, 'w1');
  const act = (a: Parameters<typeof runAction>[2]) => runAction(t.ctx, p, a);
  const item = async (key: string) => (await findItem(t.ctx, p, key)).item;
  const part = async (key: string, name: string) => (await itemPart(t.ctx, p, key, name))!;
  /** An item under ADA-1, shaped and approved to build. */
  const approved = async (title: string, k: string) => {
    const key = (await put(t.ctx, p, { kind: 'TW', title, owner: 'me', parent: 'ADA-1', labels: { size: 'small' }, body: SHAPED }, `a-${k}`)).key;
    await move(t.ctx, p, key, { to: 'shaping' }, `s-${k}`);
    await move(t.ctx, p, key, { to: 'ready' }, `r-${k}`);
    return key;
  };
  return { t, p, act, item, part, approved };
}

describe('a criterion and a part', () => {
  test('a criterion becomes a part in one act, and a part with no work of its own becomes a criterion again', async () => {
    const { t, p, act, item, part } = await world();
    expect((await act({ item: 'ADA-1', promote: { criterion: 2 } })).line).toBe("ADA-1's criterion 2 is now ADA-2, a part of it");
    const two = await item('ADA-2');
    expect(two.title).toBe('The cache empties when a price changes, within a minute.');
    expect(two.links).toContainEqual({ rel: 'part-of', target: (await item('ADA-1')).id });
    expect(await part('ADA-1', 'criteria')).toBe('ADA-1 criteria: 0 of 1 met\n1. [ ] A price shows in a second.');

    expect((await act({ item: 'ADA-2', demote: {} })).line).toBe('ADA-2 is now a criterion of ADA-1: The cache empties when a price changes, within a minute.');
    expect(await part('ADA-1', 'criteria')).toContain('2. [ ] The cache empties when a price changes, within a minute.');
    expect((await item('ADA-2')).class).toBe('parked');

    // A part someone works stays a part.
    await act({ item: 'ADA-1', promote: { criterion: 'A price shows in a second.' } });
    await claim(t.ctx, p, 'ADA-3', undefined, 'c1');
    expect((await refusal(act({ item: 'ADA-3', demote: {} }))).message).toContain('ADA-3 has work of its own (someone holds it)');
  });
});

describe('a split', () => {
  test('makes new pieces under the same parent, each marked split from its source with the links chosen, and closes the source', async () => {
    const { t, p, act, item, part, approved } = await world();
    const source = await approved('Cache the prices', 'one');
    await put(t.ctx, p, { kind: 'TW', title: 'Pick a cache', owner: 'me', parent: 'ADA-1' }, 'w3');
    await link(t.ctx, p, source, { rel: 'waits-on', target: 'ADA-3' }, 'l1');
    const bad = await refusal(act({ item: source, split: { into: [{ title: 'One' }, { title: 'Two', links: [{ rel: 'waits-on', target: 'ADA-1' }] }] } }));
    expect(bad.message).toContain('a piece keeps only links ADA-2 holds');

    const r = await act({ item: source, split: { into: [{ title: 'Cache the list prices', links: [{ rel: 'waits-on', target: 'ADA-3' }] }, { title: 'Cache the sale prices', labels: { size: 'small' } }], note: 'Two kinds of price change apart.' } });
    expect(r.line).toBe('ADA-2 split into ADA-4, ADA-5; it is closed, and each piece starts as new work');
    const [one, other, parent, src] = [await item('ADA-4'), await item('ADA-5'), await item('ADA-1'), await item('ADA-2')];
    // A piece of approved work starts as new work, so it is approved again.
    expect([one.state, one.footing, other.labels['size']]).toEqual(['triage', null, 'small']);
    expect(one.links.map((l) => l.rel).sort()).toEqual(['came-from', 'part-of', 'waits-on']);
    expect(other.links).toEqual([{ rel: 'came-from', target: src.id }, { rel: 'part-of', target: parent.id }]);
    expect(src.class).toBe('parked');
    expect(await part('ADA-4', 'history')).toContain('split it off from ADA-2, with 2 of its links');
    expect(await part('ADA-2', 'notes')).toContain('split into ADA-4, ADA-5: Two kinds of price change apart.');
  });
});

describe('a merge', () => {
  test("carries the other's notes and links over, parks it with a link, and sends approved work back to be approved again", async () => {
    const { t, p, act, item, part, approved } = await world();
    const kept = await approved('Cache the prices', 'one');
    await put(t.ctx, p, { kind: 'TW', title: 'Cache the sale prices', owner: 'me', parent: 'ADA-1' }, 'w3');
    await note(t.ctx, p, 'ADA-3', 'Sales change prices every hour.', 'n1');
    await link(t.ctx, p, 'ADA-3', { rel: 'relates', target: 'ADA-1' }, 'l1');
    expect((await refusal(act({ item: 'ADA-3', merge: { into: 'ADA-3' } }))).message).toContain('cannot merge into itself');

    const r = await act({ item: 'ADA-3', merge: { into: kept, note: 'One cache holds both.' } });
    expect(r.line).toBe('ADA-3 merged into ADA-2, with its 1 note and 1 link; it went back to shaping, to be approved again');
    const [k, other] = [await item('ADA-2'), await item('ADA-3')];
    expect(k.state).toBe('shaping');
    expect(k.links).toContainEqual({ rel: 'relates', target: (await item('ADA-1')).id });
    expect(await part('ADA-2', 'notes')).toContain('Sales change prices every hour.');
    expect(other.class).toBe('parked');
    expect(other.links).toContainEqual({ rel: 'duplicates', target: k.id });
    expect(await part('ADA-2', 'history')).toContain('took in ADA-3, with its 1 note and 1 link');
    // It builds only once it is approved again.
    expect((await refusal(move(t.ctx, p, 'ADA-2', { to: 'building' }, 'b1'))).message).toContain('no move from shaping to building');
    expect((await move(t.ctx, p, 'ADA-2', { to: 'ready' }, 'r2')).line).toContain('shaping → ready');
  });
});

describe('a proposal', () => {
  test('carries a split and a merge, shown in its diff, each landing as its events naming the proposal when its owner accepts', async () => {
    const { t, p, act, item, part, approved } = await world();
    await approved('Cache the prices', 'one');
    await put(t.ctx, p, { kind: 'TW', title: 'Warm the cache', owner: 'me', parent: 'ADA-1' }, 'w3');
    await put(t.ctx, p, { kind: 'TW', title: 'Warm the cache at night', owner: 'me', parent: 'ADA-1' }, 'w4');
    const body = 'Reshape the cache work.\n\n```proposal\nreason: The cache work is two pieces, and warming it is one.\nchanges:\n  - { id: c1, do: split, item: ADA-2, into: [{ title: Cache the list prices }, { title: Cache the sale prices }] }\n  - { id: c2, do: merge, item: ADA-4, into: ADA-3 }\n```\n';
    await put(t.ctx, p, { kind: 'PROP', title: 'Reshape the cache work', owner: 'me', body }, 'p1');
    const diff = await part('ADA-5', 'diff');
    expect(diff).toContain('c1  ADA-2 splits into 2: Cache the list prices; Cache the sale prices');
    expect(diff).toContain('c2  ADA-4 merges into ADA-3, and is dropped');
    expect((await act({ item: 'ADA-5', accept: true })).line).toContain('made ADA-6, ADA-7');
    expect([(await item('ADA-2')).class, (await item('ADA-4')).class, (await item('ADA-6')).title]).toEqual(['parked', 'parked', 'Cache the list prices']);
    const named = await t.ctx.db.query<{ type: string }>("select e.type from item_events e join items i on i.id = e.item_id where e.proposal = (select id from items where key = 'ADA-5') and e.type in ('split', 'merged') order by e.position");
    expect(named.map((e) => e.type).sort()).toEqual(['merged', 'split', 'split']);
  });
});
