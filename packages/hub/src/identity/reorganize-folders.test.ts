import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import { agent } from '../mcp/testing.ts';
import { folderPaths, foldersOf } from '../documents/folders.ts';

const DOC = (title: string) => `title: ${title}\nnodes:\n  - name: Orders API\n    type: api\n`;

type Report = { id: string | null; moves: { kind: string; from: string; to: string }[]; inverse: { steps: Record<string, unknown>[] } };

async function setup() {
  const t = await testApp();
  const me = await t.bearer('author');
  const a = await agent(t, me.headers);
  const home = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string; id: string }[])[0]!;
  for (const slug of ['orders', 'prices', 'stock']) await a.call('vantage_write', { writes: [{ address: `${home.slug}/${slug}`, text: DOC(slug) }] });
  /** Where each document sits, as `slug: Folder / Path`, and every folder's path. */
  const where = async (): Promise<{ docs: Record<string, string>; folders: string[] }> => {
    const paths = folderPaths(await foldersOf(t.ctx.db, home.id));
    const rows = await t.ctx.db.query<{ slug: string; folder_id: string | null }>('select slug, folder_id from documents where workspace_id = $1 order by slug', [home.id]);
    return { docs: Object.fromEntries(rows.map((r) => [r.slug, r.folder_id ? paths.get(r.folder_id)!.join(' / ') : ''])), folders: [...paths.values()].map((p) => p.join(' / ')).sort() };
  };
  const ids = async (): Promise<string[]> => (await t.ctx.db.query<{ id: string }>('select id from documents where workspace_id = $1 order by slug', [home.id])).map((r) => r.id);
  return { t, me, a, home: home.slug, where, ids };
}

describe('a plan files documents and moves folders, and an agent applies it (VAN-3045)', () => {
  test('an agent files documents into new folders in one act, each keeps its id and address, and undo puts them back and drops what it made', async () => {
    const { t, a, me, home, where, ids } = await setup();
    const before = await ids();
    const plan = [
      { thing: `${home}/orders`, folder: 'Sales / Orders' },
      { thing: `${home}/prices`, folder: 'Sales' },
    ];
    const dry = await a.call('vantage_move', { plan, dryRun: true });
    expect(dry).toContain(`${home}/orders in the top -> ${home}/orders in Sales / Orders`);
    expect((await where()).folders).toEqual([]);

    const done = await a.call('vantage_move', { plan, message: 'File the sales pages' });
    expect(done).toContain('moved 2 things');
    expect(await where()).toEqual({ docs: { orders: 'Sales / Orders', prices: 'Sales', stock: '' }, folders: ['Sales', 'Sales / Orders'] });
    expect(await ids()).toEqual(before);
    expect((await t.json(`/api/v1/text/read?address=${encodeURIComponent(`${home}/orders`)}`, { headers: me.headers })).status).toBe(200);

    const act = /reorganization (\S+) moved/.exec(done)![1]!;
    await a.call('vantage_move', { undo: act });
    expect(await where()).toEqual({ docs: { orders: '', prices: '', stock: '' }, folders: [] });
    await t.ctx.db.close();
  });

  test('a folder renames and moves with what it holds, a folder the plan empties drops, and undo restores both', async () => {
    const { t, a, home, where } = await setup();
    await a.call('vantage_move', { plan: [{ thing: `${home}/orders`, folder: 'netsuite-kb' }, { thing: `${home}/prices`, folder: 'netsuite-quote' }, { thing: `${home}/stock`, folder: 'one-off' }] });
    const plan = [
      { thing: home, from: 'netsuite-kb', folder: 'NetSuite / Knowledge' },
      { thing: home, from: 'netsuite-quote', folder: 'NetSuite / Quote to order' },
      { thing: `${home}/stock`, folder: 'NetSuite' },
      { thing: home, from: 'one-off', drop: true },
    ];
    const done = await a.call('vantage_move', { plan });
    expect(done).toContain(`${home} folder netsuite-kb -> ${home} folder NetSuite / Knowledge`);
    expect(done).toContain(`${home} folder one-off -> dropped`);
    expect(await where()).toEqual({ docs: { orders: 'NetSuite / Knowledge', prices: 'NetSuite / Quote to order', stock: 'NetSuite' }, folders: ['NetSuite', 'NetSuite / Knowledge', 'NetSuite / Quote to order'] });

    await a.call('vantage_move', { undo: /reorganization (\S+) moved/.exec(done)![1]! });
    expect(await where()).toEqual({ docs: { orders: 'netsuite-kb', prices: 'netsuite-quote', stock: 'one-off' }, folders: ['netsuite-kb', 'netsuite-quote', 'one-off'] });
    await t.ctx.db.close();
  });

  test('a plan refuses a folder into itself, a taken name, a drop of a full folder, and an agent changing an address', async () => {
    const { t, a, home, where } = await setup();
    await a.call('vantage_move', { plan: [{ thing: `${home}/orders`, folder: 'Sales / Orders' }, { thing: `${home}/prices`, folder: 'Ops' }] });
    const refused = async (plan: unknown[]): Promise<string> => (await a.attempt('vantage_move', { plan })).text;
    expect(await refused([{ thing: home, from: 'Sales', folder: 'Sales / Orders / Sales' }])).toContain('cannot go inside itself');
    expect(await refused([{ thing: home, from: 'Ops', folder: 'sales' }])).toContain('is taken');
    expect(await refused([{ thing: home, from: 'Ops', drop: true }])).toContain('is not empty');
    expect(await refused([{ thing: home, from: 'Nowhere', folder: 'Here' }])).toContain('Nowhere');
    expect(await refused([{ thing: `${home}/stock`, slug: 'stock-2' }])).toContain('a person applies it');
    expect((await where()).folders).toEqual(['Ops', 'Sales', 'Sales / Orders']);
    await t.ctx.db.close();
  });

  test('the Library route renames a nested folder by its own name, moves it under another, and refuses one into itself', async () => {
    const { t, a, me, home, where } = await setup();
    await a.call('vantage_move', { plan: [{ thing: `${home}/orders`, folder: 'Sales / Orders' }, { thing: home, folder: 'Archive' }] });
    const list = (await t.json(`/api/v1/workspaces/${home}/folders`, { headers: me.headers })).body['folders'] as { id: string; name: string }[];
    const id = (name: string): string => list.find((f) => f.name === name)!.id;
    const patch = (folder: string, body: unknown) => t.json(`/api/v1/workspaces/${home}/folders/${folder}`, { method: 'PATCH', headers: me.headers, body: JSON.stringify(body) });

    expect((await patch(id('Orders'), { name: 'Order book' })).status).toBe(200);
    expect((await where()).folders).toEqual(['Archive', 'Sales', 'Sales / Order book']);
    const moved = await patch(id('Sales'), { parent: id('Archive') });
    expect(moved.status).toBe(200);
    expect(moved.body['path']).toBe('Archive / Sales');
    expect(await where()).toEqual({ docs: { orders: 'Archive / Sales / Order book', prices: '', stock: '' }, folders: ['Archive', 'Archive / Sales', 'Archive / Sales / Order book'] });
    expect((await patch(id('Archive'), { parent: id('Orders') })).status).toBe(400);
    expect((await patch(id('Sales'), { parent: null })).status).toBe(200);
    expect((await patch(id('Archive'), { name: 'sales' })).status).toBe(409);
    expect((await patch(id('Archive'), { name: 'A/B' })).status).toBe(400);
    await t.ctx.db.close();
  });
});
