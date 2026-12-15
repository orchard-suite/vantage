/** A space's leads (VAN-3179 point 2): its owner names them, only they change its kinds and boards, and another author's change is kept as a proposal a lead accepts or declines. */
import { describe, expect, test } from 'bun:test';
import { pageModel, world } from './testing.ts';
import { runAction } from './mcp/item-tools.ts';
import { parseProposal } from './tracking/proposal.ts';
import { bodyOf } from './tracking/read.ts';
import { findItem } from './tracking/access.ts';

const KIND = (prefix: string, name: string): string => `title: ${name}\nkind: { prefix: ${prefix}, name: ${name}, base: task }\nviews: []\n`;

const shop = world(async (t) => {
  const ada = await t.bearer('ada', { admin: false });
  const bo = await t.bearer('bo', { admin: false });
  const cy = await t.bearer('cy', { admin: false });
  expect((await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop' }) })).status).toBe(201);
  expect((await t.json('/api/v1/workspaces/shop/members', { method: 'PUT', headers: ada.headers, body: JSON.stringify({ members: [{ who: 'bo@example.com', role: 'author' }, { who: 'cy@example.com', role: 'author' }] }) })).status).toBe(200);
  return { ada, bo, cy };
});

async function seeded() {
  const t = await shop();
  const { ada, bo, cy } = t.made;
  const leads = (headers: Record<string, string>, body: Record<string, unknown>) => t.json('/api/v1/workspaces/shop/leads', { method: 'PUT', headers, body: JSON.stringify(body) });
  const saveDoc = (headers: Record<string, string>, yaml: string) => t.json('/api/v1/workspaces/shop/documents', { method: 'POST', headers, body: JSON.stringify({ yaml }) });
  const view = (headers: Record<string, string>, id: string, body: Record<string, unknown>) => t.json(`/api/v1/workspaces/shop/boards/all/views/${id}`, { method: 'PUT', headers, body: JSON.stringify(body) });
  return { t, ada, bo, cy, leads, saveDoc, view };
}

describe('naming leads', () => {
  test('the owner names and removes leads; the space answers them, owner first', async () => {
    const { t, ada, bo, leads } = await seeded();
    expect((await t.json('/api/v1/workspaces/shop', { headers: bo.headers })).body['leads']).toEqual(['ada@example.com']);
    const named = await leads(ada.headers, { add: ['CY@example.com'] });
    expect(named.status).toBe(200);
    expect(named.body['added']).toEqual(['cy@example.com']);
    expect((await t.json('/api/v1/workspaces/shop', { headers: bo.headers })).body['leads']).toEqual(['ada@example.com', 'cy@example.com']);
    const removed = await leads(ada.headers, { remove: ['cy@example.com'] });
    expect(removed.body['removed']).toEqual(['cy@example.com']);
    expect((await t.json('/api/v1/workspaces/shop', { headers: bo.headers })).body['leads']).toEqual(['ada@example.com']);
  });

  test('only the owner names leads; a lead has signed in; the owner leads while they own it', async () => {
    const { ada, bo, leads } = await seeded();
    const refused = await leads(bo.headers, { add: ['bo@example.com'] });
    expect(refused.status).toBe(403);
    expect(String(refused.body['error'])).toContain('only the owner of shop');
    expect(String((await leads(ada.headers, { add: ['nobody@example.com'] })).body['error'])).toContain('has not signed in here yet');
    expect(String((await leads(ada.headers, { remove: ['ada@example.com'] })).body['error'])).toContain('owns shop and leads it while they own it');
  });
});

describe('a kind changes only by a lead', () => {
  test("another author's kind is refused, naming the leads, and kept as a proposal the owner accepts", async () => {
    const { t, ada, bo, saveDoc } = await seeded();
    const refused = await saveDoc(bo.headers, KIND('ERR', 'Errands'));
    expect(refused.status).toBe(403);
    const why = String(refused.body['error']);
    expect(why).toContain('only the leads of shop change its kinds (VAN-3179): ada@example.com');
    const key = String((refused.body['details'] as { proposal: string }).proposal);
    expect(why).toContain(`your change is kept as ${key}`);
    expect(await t.ctx.db.query("select 1 from item_kinds where address like 'shop/%' and name = 'Errands'")).toEqual([]);
    // The proposal holds the kind whole, owned by the space's owner.
    const f = await findItem(t.ctx, ada.principal, key);
    expect(f.item.owner).toEqual({ kind: 'user', id: ada.principal.userId });
    const block = parseProposal(await bodyOf(t.ctx, f.item));
    expect(block.changes[0]).toMatchObject({ do: 'kind', space: 'shop', base: null });
    // The author cannot accept it; the owner, a lead, does, and it saves as their change.
    const notHers = await runAction(t.ctx, bo.principal, { item: key, accept: true }).then(() => undefined, (e: unknown) => e as Error);
    expect(notHers?.message).toContain('accept');
    const done = await runAction(t.ctx, ada.principal, { item: key, accept: true });
    expect(done.line).toContain('saved as version');
    const [kind] = await t.ctx.db.query<{ author: string }>("select v.author_user_id as author from item_kinds k join versions v on v.id = k.version_id where k.name = 'Errands'");
    expect(kind?.author).toBe(ada.principal.userId);
  });

  test('a named lead saves a kind; a document with no kind block saves for any author', async () => {
    const { ada, bo, cy, leads, saveDoc } = await seeded();
    expect((await saveDoc(cy.headers, KIND('ERR', 'Errands'))).status).toBe(403);
    await leads(ada.headers, { add: ['cy@example.com'] });
    expect((await saveDoc(cy.headers, KIND('ERR', 'Errands'))).status).toBe(201);
    expect((await saveDoc(bo.headers, 'title: Floor plan\nviews:\n  - { id: context, kind: relation, title: Context }\n')).status).toBe(201);
  });

  test('a change to a kind is proposed against the version it was written on, and merges with what changed since', async () => {
    const { t, ada, bo, saveDoc } = await seeded();
    const yaml = 'title: Errands\nkind: { prefix: ERR, name: Errands, base: task }\nviews: []\ndescription: What the shop runs out for.\n';
    const made = await saveDoc(ada.headers, yaml);
    expect(made.status).toBe(201);
    const id = (made.body['document'] as { id: string }).id;
    const v1 = (made.body['version'] as { id: string }).id;
    const source = (headers: Record<string, string>, text: string, expectedVersion: string) => t.json(`/api/v1/documents/${id}/source`, { method: 'POST', headers, body: JSON.stringify({ yaml: text, expectedVersion }) });
    const refused = await source(bo.headers, yaml.replace('title: Errands', 'title: Errands to run'), v1);
    expect(refused.status).toBe(403);
    const key = String((refused.body['details'] as { proposal: string }).proposal);
    // The owner changes another line before accepting; the proposal merges over it.
    expect((await source(ada.headers, yaml.replace('runs out for', 'drives to'), v1)).status).toBe(200);
    const done = await runAction(t.ctx, ada.principal, { item: key, accept: true });
    expect(done.line).toContain('saved as version');
    const [row] = await t.ctx.db.query<{ yaml: string }>('select v.yaml from documents d join versions v on v.id = d.head_version_id where d.id = $1', [id]);
    expect(row?.yaml).toContain('title: Errands to run');
    expect(row?.yaml).toContain('drives to');
  });
});

describe('a board changes only by a lead', () => {
  test("another author's view is refused and proposed; the owner accepts it, and it is kept", async () => {
    const { t, ada, bo, view } = await seeded();
    const refused = await view(bo.headers, 'mine', { name: 'Mine', query: 'is: mine' });
    expect(refused.status).toBe(403);
    expect(String(refused.body['error'])).toContain('only the leads of shop change its boards');
    const key = String((refused.body['details'] as { proposal: string }).proposal);
    expect((await t.json('/api/v1/workspaces/shop/boards/all', { headers: bo.headers })).body['views']).toEqual([]);
    await runAction(t.ctx, ada.principal, { item: key, accept: true });
    expect(((await t.json('/api/v1/workspaces/shop/boards/all', { headers: bo.headers })).body['views'] as { id: string }[]).map((v) => v.id)).toEqual(['mine']);
    expect((await view(ada.headers, 'mine', { name: 'Mine, renamed', query: 'is: mine' })).status).toBe(200);
  });
});

describe('the flow page', () => {
  test('shows the editor to a lead, and to another author who the leads are', async () => {
    const { t, ada, bo, saveDoc } = await seeded();
    const made = await saveDoc(ada.headers, KIND('ERR', 'Errands'));
    expect(made.status).toBe(201);
    const lead = (await pageModel(t, '/w/shop/flow/ERR', ada.headers, 'flow')).view;
    expect(lead.editor).toBeDefined();
    expect(lead.leads).toBeUndefined();
    const other = (await pageModel(t, '/w/shop/flow/ERR', bo.headers, 'flow')).view;
    expect(other.editor).toBeUndefined();
    expect(other.leads).toContain('ada@example.com');
  });
});
