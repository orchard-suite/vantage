/** A project in one act (VAN-0007): a personal or team space has a task list and a work list from its first day (VAN-3133, VAN-3154), a task goes in from any page in one line, and New project writes the kinds behind it; nobody meets a kind file. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { PROJECT_STARTERS } from './project-starters.ts';
import { backfillLists, listsFor } from './projects.ts';
import { personCodes, teamCodes } from './codes.ts';
import { kindNamed } from './kinds.ts';
import { relayKinds } from './register.ts';
import { waitingOnMe } from './mine.ts';
import { find } from './read.ts';
import { silentLogger } from '../log.ts';

const people = world(async (t) => {
  const ada = await t.bearer('ada');
  const own = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { id: string; slug: string; kind: string }[]).find((w) => w.kind === 'personal')!;
  return { ada, own: { id: own.id, slug: own.slug } };
});

async function seeded(env?: Record<string, string>) {
  const t = await people(env ? { env } : {});
  const { ada, own } = t.made;
  const send = (method: string, path: string, body: unknown, key?: string) => t.json(path, { method, headers: { ...ada.headers, ...(key ? { 'idempotency-key': key } : {}) }, body: JSON.stringify(body) });
  /** The worker's space-lists jobs, run as the worker runs them. */
  const work = async () => {
    const jobs = await t.ctx.db.query<{ payload: { workspace: string } }>("select payload from jobs where kind = 'space-lists' and state = 'queued'");
    for (const j of jobs) await listsFor(t.ctx, j.payload.workspace);
    await t.ctx.db.query("delete from jobs where kind = 'space-lists'");
    return jobs.length;
  };
  return { t, ada, own, send, work };
}

describe('a task list', () => {
  test('a new personal space has one from its first day, offered first when a task goes in from any page in one line', async () => {
    const { t, ada, own, send, work } = await seeded();
    expect(await work()).toBe(1);
    const kind = (await kindNamed(t.ctx.db, ada.principal.orgId, `${own.slug}/tasks`))!;
    // The list ships with the hub: no kind document stands behind it (VAN-3144).
    expect([kind.document_id, kind.builtin]).toEqual([null, 'task']);
    expect([kind.name, kind.workspace_id, kind.definition.root]).toEqual(['Tasks', own.id, 'task']);
    // Beside it, a work list on the base for people's work, whose review is the check (VAN-3154).
    const listed = (await kindNamed(t.ctx.db, ada.principal.orgId, `${own.slug}/work`))!;
    expect([listed.name, listed.workspace_id, listed.definition.base]).toEqual(['Work', own.id, 'people-work']);
    expect(listed.definition.moves.find((m) => m.from === 'review' && m.to === 'done')?.step).toBe('check');
    // A second pass, or the backfill after a migration, makes nothing more.
    expect(await listsFor(t.ctx, own.id)).toEqual([]);
    expect(await backfillLists(t.ctx)).toBe(0);

    const made = await send('PUT', '/api/v1/items', { kind: `${own.slug}/tasks`, title: 'Call the bank', owner: 'me', labels: { due: '2026-12-11' } }, 'k1');
    // The key is the space's code, grown from the person's name, and the space's next number.
    expect(made.body['key']).toBe('ADA-1');
    for (const to of ['doing', 'done']) expect((await send('POST', '/api/v1/items/ADA-1/move', { to }, `m-${to}`)).status).toBe(200);
    // The space's other list counts on from the same series.
    expect((await send('PUT', '/api/v1/items', { kind: `${own.slug}/work`, title: 'Cache the prices', owner: 'me' }, 'k2')).body['key']).toBe('ADA-2');

    // No file for the list is in the library.
    expect(await t.ctx.db.query('select 1 from documents where workspace_id = $1', [own.id])).toEqual([]);
  });
});

describe('a dropped task', () => {
  test('a list made before the state takes it when the hub starts; a drop needs its why, leaves every open list, never counts as done, and comes back with a note', async () => {
    const { t, ada, own, send, work } = await seeded();
    await work();
    // As a list made by an older release stands: its lifecycle has no dropped state.
    const address = `${own.slug}/tasks`;
    const { definition: now } = (await kindNamed(t.ctx.db, ada.principal.orgId, address))!;
    const old = { ...now, states: now.states.filter((s) => s.id !== 'dropped'), moves: now.moves.filter((m) => m.from !== 'dropped' && m.to !== 'dropped') };
    await t.ctx.db.query('update item_kinds set definition = $2 where address = $1', [address, JSON.stringify(old)]);
    await send('PUT', '/api/v1/items', { kind: address, title: 'Call the bank', owner: 'me', labels: { due: '2026-01-05' } }, 'k1');
    let n = 0;
    /** The HTTP status of a move, and what refused it. */
    const go = async (to: string, note?: string) => {
      const r = await send('POST', '/api/v1/items/ADA-1/move', { to, ...(note ? { note } : {}) }, `m${n++}`);
      return [r.status, String(r.body['error'] ?? '')];
    };
    expect(await go('dropped', 'The bank called back.')).toEqual([409, expect.stringContaining('dropped')]);
    expect(await relayKinds(t.ctx.db, silentLogger)).toBe(1);
    expect((await kindNamed(t.ctx.db, ada.principal.orgId, address))!.definition).toEqual(now);

    const listed = async () => ({
      waits: (await waitingOnMe(t.ctx, ada.principal, 20)).keys,
      late: (await find(t.ctx, ada.principal, { kinds: [address], due: 'overdue' })).rows.map((r) => r.key),
      open: (await find(t.ctx, ada.principal, { kinds: [address], open: true })).rows.map((r) => r.key),
      done: (await find(t.ctx, ada.principal, { kinds: [address], classes: ['done'] })).rows.map((r) => r.key),
    });
    expect(await listed()).toEqual({ waits: ['ADA-1'], late: ['ADA-1'], open: ['ADA-1'], done: [] });
    expect(await go('dropped')).toEqual([409, expect.stringContaining('note')]);
    expect(await go('dropped', 'The bank called back.')).toEqual([200, '']);
    expect(await listed()).toEqual({ waits: [], late: [], open: [], done: [] });
    expect(await go('todo')).toEqual([409, expect.stringContaining('note')]);
    expect(await go('todo', 'They never called.')).toEqual([200, '']);
    expect(await listed()).toEqual({ waits: ['ADA-1'], late: ['ADA-1'], open: ['ADA-1'], done: [] });
  });
});

describe("a team space's task list", () => {
  test('a new team space has one from its first day, named for the space, where its members file work', async () => {
    const { t, ada, send, work } = await seeded();
    await work();
    expect((await send('POST', '/api/v1/workspaces', { name: 'Systems Engineering' }, 'w1')).status).toBe(201);
    expect(await work()).toBe(1);
    const kind = (await kindNamed(t.ctx.db, ada.principal.orgId, 'systems-engineering/tasks'))!;
    const space = (await t.ctx.db.query<{ id: string }>("select id from workspaces where slug = 'systems-engineering'"))[0]!.id;
    expect([kind.name, kind.workspace_id, kind.definition.root]).toEqual(['Tasks', space, 'task']);
    expect((await send('PUT', '/api/v1/items', { kind: 'systems-engineering/tasks', title: 'Move the build agents', owner: 'me' }, 'k1')).body['key']).toBe('SE-1');
  });

  test('a project in a new space brings its own kinds and gets no second list', async () => {
    const { t, send, work } = await seeded();
    await work();
    expect((await send('POST', '/api/v1/projects', { name: 'Store opening', starter: 'tasks' })).status).toBe(201);
    expect(await work()).toBe(0);
    expect((await t.ctx.db.query("select k.address from item_kinds k join workspaces w on w.id = k.workspace_id where w.slug = 'store-opening'")).length).toBe(1);
  });

  test('spaces made before the lists get each they lack when the worker starts; a restricted area and a space with both get none', async () => {
    const { t, ada, send, work } = await seeded();
    await work();
    expect((await send('POST', '/api/v1/workspaces', { name: 'Harbor' }, 'w1')).status).toBe(201);
    // The space was made before team spaces got lists: its job never ran, and the space has no owner.
    await t.ctx.db.query("delete from jobs where kind = 'space-lists'");
    await t.ctx.db.query("update workspaces set owner_user_id = null where slug = 'harbor'");
    await t.ctx.db.query("insert into workspaces (id, org_id, kind, name, slug, owner_user_id, level, area_of, area_name) select 'area1', org_id, 'area', 'Harbor (restricted)', 'harbor-restricted', $1, 'restricted', id, 'Restricted' from workspaces where slug = 'harbor'", [ada.principal.userId]);
    expect(await backfillLists(t.ctx)).toBe(2);
    expect((await kindNamed(t.ctx.db, ada.principal.orgId, 'harbor/tasks'))?.name).toBe('Tasks');
    expect((await kindNamed(t.ctx.db, ada.principal.orgId, 'harbor/work'))?.name).toBe('Work');
    expect(await backfillLists(t.ctx)).toBe(0);
    expect(await listsFor(t.ctx, 'area1')).toEqual([]);
  });
});

describe('New project', () => {
  test('a plan in a new space: initiatives with tasks under them, and no Unknowns list (VAN-3201), with no file written by hand', async () => {
    const { t, ada, send, work } = await seeded();
    await work();
    expect(PROJECT_STARTERS.map((s) => s.id)).toEqual(['tasks', 'plan']);

    const r = await send('POST', '/api/v1/projects', { name: 'Store opening', starter: 'plan' });
    expect(r.status).toBe(201);
    expect(r.body['kinds']).toEqual([{ kind: 'store-opening/store-opening', name: 'Store opening' }, { kind: 'store-opening/store-opening-tasks', name: 'Store opening tasks' }]);
    const space = String(r.body['space']);
    expect(space).toBe('store-opening');
    const outcomes = (await kindNamed(t.ctx.db, ada.principal.orgId, 'store-opening/store-opening'))!;
    expect(outcomes.definition.parts).toEqual(['store-opening-tasks']);
    expect(outcomes.definition.partIds).toEqual([(await kindNamed(t.ctx.db, ada.principal.orgId, 'store-opening/store-opening-tasks'))!.id, outcomes.id]);
    await send('PUT', '/api/v1/items', { kind: 'store-opening/store-opening', title: 'The store opens on the first of the month', owner: 'me' }, 'o1');
    // The outcome and the task under it share the space's code and its one counter.
    expect((await send('PUT', '/api/v1/items', { kind: 'store-opening/store-opening-tasks', title: 'Sign the lease', owner: 'me', parent: 'SO-1' }, 't1')).body['key']).toBe('SO-2');
  });

  test('blank, in a space the person writes, is one task list named for it; a space they only read refuses it', async () => {
    const { t, own, send } = await seeded();
    const r = await send('POST', '/api/v1/projects', { name: 'Errands', starter: 'tasks', space: own.slug });
    expect([r.status, r.body['kinds']]).toEqual([201, [{ kind: `${own.slug}/errands`, name: 'Errands' }]]);
    // A second project of the same name takes the next free slug.
    expect((await send('POST', '/api/v1/projects', { name: 'Errands', starter: 'tasks', space: own.slug })).body['kinds']).toEqual([{ kind: `${own.slug}/errands-2`, name: 'Errands' }]);
    const ben = await t.bearer('ben');
    const refused = await t.json('/api/v1/projects', { method: 'POST', headers: ben.headers, body: JSON.stringify({ name: 'Mine', starter: 'tasks', space: own.slug }) });
    expect(refused.status).toBe(403);
  });

  test('where only some people make spaces, anyone else starts a project in a space they write, never a new one', async () => {
    const { t } = await seeded({ TEAM_WORKSPACES: 'granted' });
    const ben = await t.bearer('ben', { admin: false });
    const mine = ((await t.json('/api/v1/workspaces', { headers: ben.headers })).body['workspaces'] as { slug: string; kind: string }[]).find((w) => w.kind === 'personal')!;
    const start = (body: unknown) => t.json('/api/v1/projects', { method: 'POST', headers: ben.headers, body: JSON.stringify(body) });
    expect((await start({ name: 'Store opening', starter: 'plan' })).status).toBe(403);
    expect(await t.ctx.db.query("select 1 from workspaces where kind = 'team'")).toEqual([]);
    expect((await start({ name: 'Store opening', starter: 'plan', space: mine.slug })).status).toBe(201);
  });

  test("a space's code grows from its name: a team's from its words, a person's from their first and last", () => {
    expect([teamCodes('Store opening'), teamCodes('Errands'), teamCodes('Q4 close'), teamCodes('Économie')].map((c) => c[0])).toEqual(['SO', 'ERRA', 'QC', 'ECON']);
    expect(teamCodes('Store opening').slice(0, 3)).toEqual(['SO', 'SOP', 'SOPE']);
    expect(personCodes('Ada Lovelace').slice(0, 3)).toEqual(['ALOV', 'ALOVE', 'ALOVEL']);
    expect(personCodes('ada')).toEqual(['ADA']);
    expect(teamCodes('A')).toEqual([]);
  });
});
