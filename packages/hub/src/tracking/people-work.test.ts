/** The base for people's work (VAN-3154): a new space opens on a list a tracker's user knows, any card goes anywhere, and review is opt-in by the space's check. */
import { describe, expect, test } from 'bun:test';
import { gitConnector, type Connector, type Ticket } from '@vantage/connectors';
import { world, type TestApp } from '../testing.ts';
import { silentLogger } from '../log.ts';
import { runAction } from '../mcp/item-tools.ts';
import { itemThing, kindOutline } from '../text/items.ts';
import { patch } from '../text/change.ts';
import { findItem } from './access.ts';
import { runImport } from './import-verb.ts';
import { builtinDef, kindNamed } from './kinds.ts';
import { backfillLists, listsFor } from './projects.ts';
import { relayKinds } from './register.ts';
import { hold, move, put, release } from './write.ts';

/** Ada runs the Shop space and Bob writes it; `person` turns on the person check. */
const shop = (check?: 'person') => world(async (t) => {
  const ada = await t.bearer('ada', { admin: true });
  const bob = await t.bearer('bob');
  const made = (await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop' }) })).body as { slug: string; id: string };
  expect((await t.json(`/api/v1/workspaces/${made.slug}/members`, { method: 'PUT', headers: ada.headers, body: JSON.stringify({ members: [{ who: 'bob@example.com', role: 'author' }] }) })).status).toBe(200);
  if (check) expect((await t.json(`/api/v1/workspaces/${made.slug}`, { method: 'PATCH', headers: ada.headers, body: JSON.stringify({ settings: { steps: { check } } }) })).status).toBe(200);
  await lists(t);
  return { ada, bob, ws: made.slug, wsId: made.id };
}, { connectors: [gitConnector as Connector] });
const shops = { plain: shop(), person: shop('person') };

/** The worker's space-lists jobs, run as the worker runs them; answers the lists they made. */
async function lists(t: TestApp): Promise<string[]> {
  const jobs = await t.ctx.db.query<{ payload: { workspace: string } }>("select payload from jobs where kind = 'space-lists' and state = 'queued'");
  await t.ctx.db.query("delete from jobs where kind = 'space-lists'");
  const out: string[] = [];
  for (const j of jobs) out.push(...(await listsFor(t.ctx, j.payload.workspace)));
  return out;
}

async function seeded(check?: 'person') {
  const t = await shops[check ?? 'plain']();
  const { ada } = t.made;
  const work = () => lists(t);
  const card = async (key: string) => (await findItem(t.ctx, ada.principal, key)).item;
  return { t, ...t.made, work, card };
}

describe("a new space opens on people's work", () => {
  test('a team space has Work and Tasks from its first day, and gets an agentic list when it connects a repository', async () => {
    const { t, ada, ws, work } = await seeded();
    const listed = (await kindNamed(t.ctx.db, ada.principal.orgId, `${ws}/work`))!;
    expect([listed.name, listed.builtin, listed.definition.base]).toEqual(['Work', 'people-work', 'people-work']);
    expect((await kindNamed(t.ctx.db, ada.principal.orgId, `${ws}/tasks`))?.name).toBe('Tasks');
    expect(await kindNamed(t.ctx.db, ada.principal.orgId, `${ws}/agentic-work`)).toBeUndefined();
    const git = { name: 'Shop code', slug: 'code', connector: 'git', config: { repositories: ['shop/web'] }, clientId: 'git-shop', enabled: false };
    expect((await t.json(`/api/v1/workspaces/${ws}/connectors`, { method: 'POST', headers: ada.headers, body: JSON.stringify(git) })).status).toBe(201);
    expect(await work()).toEqual([`${ws}/agentic-work`]);
    expect((await kindNamed(t.ctx.db, ada.principal.orgId, `${ws}/agentic-work`))?.definition.base).toBe('agentic-work');
    expect(await backfillLists(t.ctx)).toBe(0);
  });

  test('an empty first-day agentic list in a space with no repository moves onto people-work; one that holds items stays', async () => {
    const { t, ada, ws } = await seeded();
    expect((await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Harbor' }) })).status).toBe(201);
    await listsFor(t.ctx, (await kindNamed(t.ctx.db, ada.principal.orgId, `${ws}/work`))!.workspace_id);
    // Both spaces were made before VAN-3154: their Work list is on the agentic base, and Harbor's holds an item.
    await listsFor(t.ctx, String((await t.ctx.db.query<{ id: string }>("select id from workspaces where slug = 'harbor'"))[0]!.id));
    const old = JSON.stringify(builtinDef('agentic-work', 'Work'));
    await t.ctx.db.query("update item_kinds set builtin = 'agentic-work', definition = $1::jsonb where address = any($2::text[])", [old, [`${ws}/work`, 'harbor/work']]);
    await put(t.ctx, ada.principal, { kind: 'harbor/work', title: 'Paint the hulls', owner: 'me' }, 'p1');
    await backfillLists(t.ctx);
    expect((await kindNamed(t.ctx.db, ada.principal.orgId, `${ws}/work`))?.definition.base).toBe('people-work');
    expect((await kindNamed(t.ctx.db, ada.principal.orgId, 'harbor/work'))?.definition.base).toBe('agentic-work');
  });
});

describe('what code does to a list the hub ships (VAN-3170)', () => {
  test('it only shows until a lead turns moving on, and the choice holds when a release writes the list again', async () => {
    const { t, ada, bob, ws, card } = await seeded();
    const def = async () => (await kindNamed(t.ctx.db, ada.principal.orgId, `${ws}/work`))!.definition;
    const set = (headers: Record<string, string>, proof: string) => t.json(`/api/v1/kinds/${ws}:work/proof`, { method: 'PUT', headers, body: JSON.stringify({ proof }) });
    expect((await def()).proof).toBe('shows');
    // Every line of a card met moves it nowhere: its people move it.
    const { key } = await put(t.ctx, ada.principal, { kind: `${ws}/work`, title: 'Cache the prices', owner: 'me', body: '## Done when\n\n- Prices answer from the cache.\n' }, 'p1');
    await move(t.ctx, ada.principal, key, { to: 'in-progress' }, 'm1');
    await runAction(t.ctx, ada.principal, { item: key, tick: { criterion: 1, note: 'seen on the page' } });
    const met = await card(key);
    expect([met.state, met.ticks.length]).toEqual(['in-progress', 1]);
    expect((await set(bob.headers, 'moves')).status).toBe(403);
    expect((await set(ada.headers, 'moves')).body).toEqual({ status: 'saved' });
    expect((await set(ada.headers, 'moves')).body).toEqual({ status: 'unchanged' });
    await t.ctx.db.query("update item_kinds set definition = jsonb_set(definition, '{states,0,text}', '\"From an older release\"'::jsonb) where address = $1", [`${ws}/work`]);
    await relayKinds(t.ctx.db, silentLogger);
    const kept = await def();
    expect([kept.proof, kept.states[0]!.text, !!kept.movesSince]).toEqual([undefined, 'Backlog', true]);
    await set(ada.headers, 'shows');
    expect((await def()).proof).toBe('shows');
  });
});

describe('any card goes anywhere', () => {
  test('anyone who writes the space moves a card from any state to any other, with no note, and done is attested', async () => {
    const { t, bob, ws, card } = await seeded();
    const { key } = await put(t.ctx, bob.principal, { kind: `${ws}/work`, title: 'Cache the prices' }, 'p1');
    expect((await card(key)).state).toBe('backlog');
    for (const [to, n] of [['done', 1], ['backlog', 2], ['in-progress', 3], ['todo', 4], ['canceled', 5], ['in-progress', 6]] as const) await move(t.ctx, bob.principal, key, { to }, `m${n}`);
    await move(t.ctx, bob.principal, key, { to: 'done' }, 'm7');
    const done = await card(key);
    expect([done.state, done.grade]).toEqual(['done', 'attested']);
  });

  test('a card in progress that nobody holds stays there', async () => {
    const { t, ada, ws, card } = await seeded();
    const { key } = await put(t.ctx, ada.principal, { kind: `${ws}/work`, title: 'Cache the prices', owner: 'me' }, 'p1');
    await hold(t.ctx, ada.principal, key, 'me', 'h1');
    await move(t.ctx, ada.principal, key, { to: 'in-progress' }, 'm1');
    await release(t.ctx, ada.principal, key, 'me', 'r1');
    expect((await card(key)).state).toBe('in-progress');
  });

  test('at proof, no move goes to In review', async () => {
    const { t, ada, ws } = await seeded();
    const { key } = await put(t.ctx, ada.principal, { kind: `${ws}/work`, title: 'Cache the prices', owner: 'me' }, 'p1');
    await move(t.ctx, ada.principal, key, { to: 'in-progress' }, 'm1');
    await expect(move(t.ctx, ada.principal, key, { to: 'review' }, 'm2')).rejects.toThrow('draws no move from in-progress to review');
  });

  test('at person, Done is reached only by approve from In review, by someone who did not work it', async () => {
    const { t, ada, bob, ws, wsId, card } = await seeded('person');
    // The worker approves their own work where self approval is on (VAN-2031); this space turns it off.
    await t.ctx.db.query(`update workspaces set settings = jsonb_set(settings, '{approvals}', '{"self_approve": false}'::jsonb) where id = $1`, [wsId]);
    const { key } = await put(t.ctx, bob.principal, { kind: `${ws}/work`, title: 'Cache the prices', owner: 'ada@example.com' }, 'p1');
    await hold(t.ctx, bob.principal, key, 'me', 'h1');
    await move(t.ctx, bob.principal, key, { to: 'in-progress' }, 'm1');
    await expect(move(t.ctx, bob.principal, key, { to: 'done' }, 'm2')).rejects.toThrow('draws no move from in-progress to done');
    await move(t.ctx, bob.principal, key, { to: 'review' }, 'm3');
    await expect(move(t.ctx, bob.principal, key, { to: 'done' }, 'm4')).rejects.toThrow('turns self approval off');
    await move(t.ctx, ada.principal, key, { to: 'done' }, 'm5');
    expect((await card(key)).state).toBe('done');
  });
});

describe('a tracker’s words', () => {
  test('the owner is the Assignee and the asker the Reporter, in the item text, the outline, and a write', async () => {
    const { t, ada, bob, ws } = await seeded();
    const { key } = await put(t.ctx, bob.principal, { kind: `${ws}/work`, title: 'Cache the prices', owner: 'ada@example.com' }, 'p1');
    const text = (await itemThing(t.ctx, ada.principal, key)).text;
    expect(text).toContain('reporter: bob@example.com');
    expect(text).toContain('assignee: ada@example.com');
    expect(text).not.toMatch(/^owner:/m);
    expect((await patch(t.ctx, ada.principal, [{ address: key, old: 'assignee: ada@example.com', new: 'assignee: bob@example.com' }], { surface: 'mcp' }))[0]!.status).toBe('saved');
    expect((await findItem(t.ctx, ada.principal, key)).item.owner).toMatchObject({ kind: 'user', id: bob.principal.userId });
    const outline = await kindOutline(t.ctx, ada.principal, `${ws}/work`, undefined);
    expect(outline).toContain('any other state to any other, by anyone who writes the space, with no note (free, VAN-3154)');
    expect(outline).toContain('priority (choice: highest, high, medium, low, lowest)');
    expect(outline).toContain('type (choice: story, bug, task; every new item needs it)');
  });
});

describe('a plain import', () => {
  const ticket = (key: string, status: string, type = 'Task', priority = 'Medium'): Ticket => ({ key, url: `https://tracker.example.com/browse/${key}`, title: `Ticket ${key}`, body: '', created: '2026-01-01T00:00:00.000Z', comments: [], attachments: [], links: [], fields: { Status: { type: 'choice', values: [status] }, 'Issue Type': { type: 'choice', values: [type] }, Priority: { type: 'choice', values: [priority] }, Labels: { type: 'choice', values: ['dock', 'night'] } } });

  test('tickets with no mapping land on people-work by their words; another kind still needs its mapping', async () => {
    const { t, ada, ws } = await seeded();
    const tickets = [ticket('SHOP-1', 'To Do', 'Bug', 'Urgent'), ticket('SHOP-2', 'In Progress', 'Story', 'Minor'), ticket('SHOP-3', 'Done'), ticket('SHOP-4', "Won't Do", 'Epic')];
    const ran = await runImport(t.ctx, ada.principal, { kind: `${ws}/work`, reader: 'jira', tickets, phase: 'items', dryRun: false });
    expect('counts' in ran && ran.counts.create).toBe(4);
    const states = await t.ctx.db.query<{ ref: string; state: string }>('select ref, state from items where ref is not null order by ref');
    expect(states.map((r) => [r.ref, r.state])).toEqual([['SHOP-1', 'todo'], ['SHOP-2', 'in-progress'], ['SHOP-3', 'done'], ['SHOP-4', 'canceled']]);
    const labels = await t.ctx.db.query<{ ref: string; labels: Record<string, string> }>('select ref, labels from items where ref is not null order by ref');
    expect(labels.map((r) => [r.labels.type, r.labels.priority, r.labels.tags])).toEqual([['bug', 'highest', 'dock, night'], ['story', 'low', 'dock, night'], ['task', 'medium', 'dock, night'], ['task', 'medium', 'dock, night']]);
    await t.ctx.db.query("update item_kinds set builtin = 'task', definition = $1::jsonb where address = $2", [JSON.stringify(builtinDef('task', 'Tasks')), `${ws}/tasks`]);
    await expect(runImport(t.ctx, ada.principal, { kind: `${ws}/tasks`, reader: 'jira', tickets, phase: 'items', dryRun: false })).rejects.toThrow('a real run needs its mapping file, unless its kind is on people-work');
  });
});
