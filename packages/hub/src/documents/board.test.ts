/** Whiteboards (VAN-3056): two people's acts both stay, an agent writes one as text, notes become work once, and a settled board becomes a diagram it then draws. */
import { describe, expect, test } from 'bun:test';
import type { EmbedAnswer } from '../embeds/read.ts';
import { agent } from '../mcp/testing.ts';
import { findItem } from '../tracking/access.ts';
import { tellFeed } from '../tracking/feed-teller.ts';
import { world } from '../testing.ts';
import { createWorker } from '../worker/loop.ts';
import { boardOf } from './board.ts';

const BOARD = `title: Checkout sketch
views:
  - id: board
    kind: board
    title: Checkout sketch
    # Agreed on the first day.
    marks:
      - { id: slow, note: Checkout waits nine seconds for prices., at: [0, 0] }
      - { id: cache, note: Keep prices beside the cart., at: [260, 0], color: green }
      - { id: store, shape: cylinder, text: Price cache, at: [520, 0] }
      - { id: rates, embed: shop/map#shop-api, at: [0, 240] }
    arrows:
      - { from: slow, to: cache, label: fixed by }
      - { from: cache, to: store, label: reads }
`;
const MAP = `title: Map\nnodes:\n  - { id: shop-api, name: Shop API, description: Takes orders }\n  - { id: shop-db, name: Shop DB }\nviews:\n  - id: overview\n    title: Overview\n    relations:\n      - { from: shop-api, to: shop-db, label: writes }\n`;

const shop = world(async (t) => {
  const ada = await t.bearer('ada', { admin: true });
  const bo = await t.bearer('bo', { admin: true });
  const post = (path: string, body: unknown) => t.json(`/api/v1${path}`, { method: 'POST', headers: ada.headers, body: JSON.stringify(body) });
  expect((await post('/workspaces', { name: 'Shop', slug: 'shop' })).status).toBe(201);
  expect((await post('/workspaces/shop/documents', { yaml: 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n' })).status).toBe(201);
  expect((await post('/workspaces/shop/documents', { yaml: MAP, name: 'Map' })).status).toBe(201);
  const made = await post('/workspaces/shop/documents', { yaml: BOARD });
  expect(made.status).toBe(201);
  return { ada, bo, id: (made.body['document'] as { id: string }).id };
});

async function seeded() {
  const t = await shop();
  const { ada, bo, id } = t.made;
  const act = (path: string, body: unknown, who = ada) => t.json(`/api/v1/documents/${id}${path}`, { method: 'POST', headers: who.headers, body: JSON.stringify(body) });
  const yaml = async (): Promise<string> => (await t.ctx.db.query<{ yaml: string }>('select v.yaml from versions v join documents d on d.head_version_id = v.id where d.id = $1', [id]))[0]!.yaml;
  return { t, ada, bo, id, act, yaml };
}

describe('whiteboards', () => {
  test('two people who move and write on one board at once both keep their change, and what breaks the board is refused whole', async () => {
    const { act, yaml, bo } = await seeded();
    const [a, b] = await Promise.all([
      act('/board', { view: 'board', ops: [{ op: 'set', id: 'slow', to: { at: [40, 60] } }] }),
      act('/board', { view: 'board', ops: [{ op: 'set', id: 'slow', to: { color: 'red' } }, { op: 'add', mark: { id: 'who', note: 'Who owns prices?', at: [0, 420] } }] }, bo),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    const after = await yaml();
    expect(boardOf(after, {}, 'board').marks.map((m) => [m.id, m.at, m.color])).toEqual([['slow', [40, 60], 'red'], ['cache', [260, 0], 'green'], ['store', [520, 0], undefined], ['rates', [0, 240], undefined], ['who', [0, 420], undefined]]);
    expect(after).toContain('# Agreed on the first day.');
    // A mark that went takes its arrows, and one act that breaks the board saves nothing.
    expect((await act('/board', { ops: [{ op: 'drop', ids: ['cache'] }] })).status).toBe(200);
    expect(await yaml()).not.toContain('to: cache');
    const now = await yaml();
    expect((await act('/board', { ops: [{ op: 'arrow', arrow: { id: 'x', from: 'slow', to: 'nowhere' } }, { op: 'add', mark: { id: 'two words', note: 'a', at: [0, 0] } }] })).status).toBeGreaterThanOrEqual(400);
    expect(await yaml()).toBe(now);
  });

  test('chosen notes become items once, each linked both ways, and a second press files none again', async () => {
    const { t, ada, act, yaml } = await seeded();
    const first = await act('/board/items', { notes: ['slow', 'cache'], kind: 'shop/shop-work' });
    expect(first.status).toBe(200);
    const items = first.body['items'] as { note: string; key: string; title: string }[];
    expect(items.map((i) => [i.note, i.title])).toEqual([['slow', 'Checkout waits nine seconds for prices'], ['cache', 'Keep prices beside the cart']]);
    expect(await yaml()).toContain(`item: ${items[0]!.key}`);
    const found = await findItem(t.ctx, ada.principal, items[0]!.key);
    expect(found.item.title).toBe('Checkout waits nine seconds for prices');
    const links = await t.ctx.db.query<{ target: string }>('select l.target from item_links l join items i on i.id = l.item_id where i.key = $1', [items[0]!.key]);
    expect(links.map((l) => l.target)).toEqual([expect.stringContaining('slow')]);
    const again = await act('/board/items', { notes: ['slow'], kind: 'shop/shop-work' });
    expect(again.body).toMatchObject({ items: [], already: [items[0]!.key] });
    expect((await act('/board/items', { notes: ['store'], kind: 'shop/shop-work' })).status).toBe(400);
    // An open board hears one of them move, by the code its key starts with.
    await tellFeed(t.ctx.db);
    const closed = new AbortController();
    const reader = (await t.app.request(`/api/events?file=shop/checkout-sketch&codes=${items[0]!.key.split('-')[0]}`, { headers: ada.headers, signal: closed.signal })).body!.getReader();
    const move = await t.json(`/api/v1/items/${items[0]!.key}/move`, { method: 'POST', headers: { ...ada.headers, 'idempotency-key': 'start' }, body: JSON.stringify({ to: 'doing' }) });
    expect(move.status).toBe(200);
    await tellFeed(t.ctx.db);
    let heard = '';
    while (!heard.includes('event: items')) heard += new TextDecoder().decode((await reader.read()).value);
    closed.abort();
  });

  test('an agent makes a diagram of a board with one tool, the board then draws it, and it draws one box by its address', async () => {
    const { t, ada, id, yaml } = await seeded();
    const a = await agent(t, ada.headers);
    expect(await a.call('vantage_board', { board: 'shop/checkout-sketch', do: 'diagram', title: 'Checkout prices' })).toContain('shop/checkout-prices made: 3 boxes, 2 relations');
    expect(await a.call('vantage_read', { addresses: ['shop/checkout-prices'] })).toContain('name: Price cache');
    expect(await yaml()).toContain('embed: shop/checkout-prices#overview');
    await createWorker(t.ctx).drain();
    const addresses = ['shop/checkout-prices#overview', 'shop/map#shop-api'];
    const got = (await t.json(`/api/v1/documents/${id}/embeds`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ addresses }) })).body['embeds'] as EmbedAnswer[];
    expect(got.map((e) => e.status === 'ok' && [e.kind, e.title])).toEqual([['view', 'Checkout prices'], ['box', 'Shop API']]);
  });
});
