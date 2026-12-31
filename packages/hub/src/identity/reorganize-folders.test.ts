import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { agent } from '../mcp/testing.ts';
import { folderPaths, foldersOf } from '../documents/folders.ts';

const DOC = (title: string) => `title: ${title}\nnodes:\n  - name: Orders API\n    type: api\n`;

/** Ada's own space with three documents at its top. */
const shop = world(async (t) => {
  const me = (await t.bearer('ada')).headers;
  const a = await agent(t, me);
  const home = ((await t.json('/api/v1/workspaces', { headers: me })).body['workspaces'] as { slug: string; id: string }[])[0]!;
  for (const slug of ['orders', 'prices', 'stock']) await a.call('vantage_write', { writes: [{ address: `${home.slug}/${slug}`, text: DOC(slug) }] });
  return { me, home: { slug: home.slug, id: home.id } };
});

async function setup() {
  const t = await shop();
  const { home } = t.made;
  /** Where each document sits, as `slug: Folder / Path`, and every folder's path. */
  const where = async (): Promise<{ docs: Record<string, string>; folders: string[] }> => {
    const paths = folderPaths(await foldersOf(t.ctx.db, home.id));
    const rows = await t.ctx.db.query<{ slug: string; folder_id: string | null }>('select slug, folder_id from documents where workspace_id = $1 order by slug', [home.id]);
    return { docs: Object.fromEntries(rows.map((r) => [r.slug, r.folder_id ? paths.get(r.folder_id)!.join(' / ') : ''])), folders: [...paths.values()].map((p) => p.join(' / ')).sort() };
  };
  const ids = async (): Promise<string[]> => (await t.ctx.db.query<{ id: string }>('select id from documents where workspace_id = $1 order by slug', [home.id])).map((r) => r.id);
  return { t, me: { headers: t.made.me }, a: await agent(t, t.made.me), home: home.slug, where, ids };
}

describe('a plan files documents and moves folders, and an agent applies it (VAN-3045)', () => {
  test('an agent files documents into new folders in one act, each keeps its id and address, and undo puts them back and drops what it made', async () => {
    const { t, a, me, home, where, ids } = await setup();
    const before = await ids();
    const plan = [
      { thing: `${home}/orders`, folder: 'Sales / Orders' },
      { thing: `${home}/prices`, folder: 'Sales' },
    ];
    await a.call('vantage_move', { plan, dryRun: true });
    expect((await where()).folders).toEqual([]);

    const done = await a.call('vantage_move', { plan, message: 'File the sales pages' });
    expect(await where()).toEqual({ docs: { orders: 'Sales / Orders', prices: 'Sales', stock: '' }, folders: ['Sales', 'Sales / Orders'] });
    expect(await ids()).toEqual(before);
    expect((await t.json(`/api/v1/text/read?address=${encodeURIComponent(`${home}/orders`)}`, { headers: me.headers })).status).toBe(200);

    const act = /reorganization (\S+) moved/.exec(done)![1]!;
    await a.call('vantage_move', { undo: act });
    expect(await where()).toEqual({ docs: { orders: '', prices: '', stock: '' }, folders: [] });
  });

  test('a folder renames and moves with what it holds, a folder the plan empties drops, and undo restores both', async () => {
    const { t, a, home, where } = await setup();
    await a.call('vantage_move', { plan: [{ thing: `${home}/orders`, folder: 'harbor-kb' }, { thing: `${home}/prices`, folder: 'harbor-quote' }, { thing: `${home}/stock`, folder: 'one-off' }] });
    const plan: { thing: string; from?: string; folder?: string; drop?: boolean; template?: string }[] = [
      { thing: home, from: 'harbor-kb', folder: 'Harbor / Knowledge' },
      { thing: home, from: 'harbor-quote', folder: 'Harbor / Quote to order' },
      { thing: `${home}/stock`, folder: 'Harbor' },
      { thing: home, from: 'one-off', drop: true },
    ];
    // A folder's page template goes back too: the pages under it take their fields from it.
    const templates = async (): Promise<unknown> => (await t.ctx.db.query('select name, template from folders where template is not null order by name')).map((r) => ({ ...r }));
    await a.call('vantage_move', { plan: [{ thing: home, from: 'harbor-kb', template: 'runbook' }] });
    plan[0] = { ...plan[0]!, template: 'meeting-notes' };
    const done = await a.call('vantage_move', { plan });
    expect(await templates()).toEqual([{ name: 'Knowledge', template: 'meeting-notes' }]);
    expect(await where()).toEqual({ docs: { orders: 'Harbor / Knowledge', prices: 'Harbor / Quote to order', stock: 'Harbor' }, folders: ['Harbor', 'Harbor / Knowledge', 'Harbor / Quote to order'] });

    await a.call('vantage_move', { undo: /reorganization (\S+) moved/.exec(done)![1]! });
    expect(await where()).toEqual({ docs: { orders: 'harbor-kb', prices: 'harbor-quote', stock: 'one-off' }, folders: ['harbor-kb', 'harbor-quote', 'one-off'] });
    expect(await templates()).toEqual([{ name: 'harbor-kb', template: 'runbook' }]);
  });

  test('a plan refuses a folder into itself, a taken name, a drop of a full folder, and an agent changing an address', async () => {
    const { t, a, home, where } = await setup();
    await a.call('vantage_move', { plan: [{ thing: `${home}/orders`, folder: 'Sales / Orders' }, { thing: `${home}/prices`, folder: 'Ops' }] });
    const refused = async (plan: unknown[]): Promise<boolean> => (await a.attempt('vantage_move', { plan })).isError;
    expect(await refused([{ thing: home, from: 'Sales', folder: 'Sales / Orders / Sales' }])).toBe(true);
    expect(await refused([{ thing: home, from: 'Ops', folder: 'sales' }])).toBe(true);
    expect(await refused([{ thing: home, from: 'Ops', drop: true }])).toBe(true);
    expect(await refused([{ thing: home, from: 'Nowhere', folder: 'Here' }])).toBe(true);
    expect(await refused([{ thing: `${home}/stock`, slug: 'stock-2' }])).toBe(true);
    expect((await where()).folders).toEqual(['Ops', 'Sales', 'Sales / Orders']);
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
  });
});
