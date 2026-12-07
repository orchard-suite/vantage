/** A project in one act (VAN-0007): a personal or team space has a task list and a work list from its first day (VAN-3133, VAN-3135), a task goes in from any page in one line, and New project writes the kinds behind it; nobody meets a kind file. */
import { afterEach, describe, expect, test } from 'bun:test';
import { bootOf, pageModel, testApp, type TestApp } from '../testing.ts';
import { createSpaces, type CreateSpace } from '../web/create-model.ts';
import { PROJECT_STARTERS } from './project-starters.ts';
import { backfillLists, listsFor, stemOf } from './projects.ts';
import { kindByPrefix } from './kinds.ts';

const opened: TestApp[] = [];
afterEach(async () => {
  for (const t of opened.splice(0)) await t.ctx.db.close();
});

async function world(env?: Record<string, string>) {
  const t = await testApp(env ? { env } : {});
  opened.push(t);
  const ada = await t.bearer('ada');
  const own = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { id: string; slug: string; kind: string }[]).find((w) => w.kind === 'personal')!;
  const send = (method: string, path: string, body: unknown, key?: string) => t.json(path, { method, headers: { ...ada.headers, ...(key ? { 'idempotency-key': key } : {}) }, body: JSON.stringify(body) });
  const page = async (path: string) => (await t.app.request(path, { headers: ada.headers })).text();
  /** The worker's space-lists jobs, run as the worker runs them. */
  const work = async () => {
    const jobs = await t.ctx.db.query<{ payload: { workspace: string } }>("select payload from jobs where kind = 'space-lists' and state = 'queued'");
    for (const j of jobs) await listsFor(t.ctx, j.payload.workspace);
    await t.ctx.db.query("delete from jobs where kind = 'space-lists'");
    return jobs.length;
  };
  return { t, ada, own, send, page, work };
}

/** What the app's create dialog offers on a page, from the frame it boots with: the spaces, each with its kinds in the order it offers them, and whether a project may start in a new space. */
function createData(html: string): { spaces: readonly CreateSpace[]; newSpace: boolean } {
  const { frame } = bootOf(html);
  return { spaces: createSpaces(frame.workspaces, frame.shell.spaces, undefined), newSpace: frame.user.makesWorkspaces };
}

/** The page offers New project: the Welcome draws it, and every other home page carries it as an action. */
function offersProject(html: string): boolean {
  const { page } = bootOf(html);
  return page.view.kind === 'welcome' || (page.actions ?? []).some((a) => a.act === 'create:project');
}

describe('a task list', () => {
  test('a new personal space has one from its first day, offered first when a task goes in from any page in one line', async () => {
    const { t, ada, own, send, page, work } = await world();
    expect(await work()).toBe(1);
    // The list the hub gave the space is not the person's own work, so they still meet the Welcome.
    expect(bootOf(await page('/')).page.view.kind).toBe('welcome');
    const kind = (await kindByPrefix(t.ctx.db, ada.principal.orgId, 'ADAT'))!;
    expect([kind.name, kind.workspace_id, kind.definition.root]).toEqual(['Tasks', own.id, 'task']);
    // Beside it, a work list on the agentic base, whose check is its proof (VAN-3135).
    const listed = (await kindByPrefix(t.ctx.db, ada.principal.orgId, 'ADAW'))!;
    expect([listed.name, listed.workspace_id, listed.definition.base]).toEqual(['Work', own.id, 'agentic-work']);
    expect(listed.definition.moves.find((m) => m.from === 'verifying' && m.to === 'shipping')?.step).toBe('check');
    // A second pass, or the backfill after a migration, makes nothing more.
    expect(await listsFor(t.ctx, own.id)).toEqual([]);
    expect(await backfillLists(t.ctx)).toBe(0);

    // Any page's create dialog offers the task list first; its one line is this write.
    const offered = createData(await page('/')).spaces.find((s) => s.slug === own.slug)!;
    expect(offered.kinds[0]!.prefix).toBe('ADAT');
    const made = await send('PUT', '/api/v1/items', { kind: 'ADAT', title: 'Call the bank', owner: 'me', labels: { due: '2026-12-11' } }, 'k1');
    expect(made.body['key']).toBe('ADAT-1');
    for (const to of ['doing', 'done']) expect((await send('POST', '/api/v1/items/ADAT-1/move', { to }, `m-${to}`)).status).toBe(200);

    // The kind's file stays out of the library.
    expect(await page(`/library?space=${own.slug}`)).not.toContain(`href="/w/${own.slug}/tasks"`);
  });
});

describe("a team space's task list", () => {
  test('a new team space has one from its first day, named for the space, where its members file work', async () => {
    const { t, ada, send, work } = await world();
    await work();
    expect((await send('POST', '/api/v1/workspaces', { name: 'Systems Engineering' }, 'w1')).status).toBe(201);
    expect(await work()).toBe(1);
    const kind = (await kindByPrefix(t.ctx.db, ada.principal.orgId, 'SET'))!;
    const space = (await t.ctx.db.query<{ id: string }>("select id from workspaces where slug = 'systems-engineering'"))[0]!.id;
    expect([kind.name, kind.workspace_id, kind.definition.root]).toEqual(['Tasks', space, 'task']);
    expect((await send('PUT', '/api/v1/items', { kind: 'SET', title: 'Move the build agents', owner: 'me' }, 'k1')).body['key']).toBe('SET-1');
  });

  test('a project in a new space brings its own kinds and gets no second list', async () => {
    const { t, send, work } = await world();
    await work();
    expect((await send('POST', '/api/v1/projects', { name: 'Store opening', starter: 'tasks' })).status).toBe(201);
    expect(await work()).toBe(0);
    expect((await t.ctx.db.query("select prefix from item_kinds k join workspaces w on w.id = k.workspace_id where w.slug = 'store-opening'")).length).toBe(1);
  });

  test('spaces made before the lists get each they lack when the worker starts; a restricted area and a space with both get none', async () => {
    const { t, ada, send, work } = await world();
    await work();
    expect((await send('POST', '/api/v1/workspaces', { name: 'Harbor' }, 'w1')).status).toBe(201);
    // The space was made before team spaces got lists: its job never ran, and the space has no owner.
    await t.ctx.db.query("delete from jobs where kind = 'space-lists'");
    await t.ctx.db.query("update workspaces set owner_user_id = null where slug = 'harbor'");
    await t.ctx.db.query("insert into workspaces (id, org_id, kind, name, slug, owner_user_id, level, area_of) select 'area1', org_id, 'area', 'Harbor (restricted)', 'harbor-restricted', $1, 'restricted', id from workspaces where slug = 'harbor'", [ada.principal.userId]);
    expect(await backfillLists(t.ctx)).toBe(2);
    expect((await kindByPrefix(t.ctx.db, ada.principal.orgId, 'HARBT'))?.name).toBe('Tasks');
    expect((await kindByPrefix(t.ctx.db, ada.principal.orgId, 'HARBW'))?.name).toBe('Work');
    expect(await backfillLists(t.ctx)).toBe(0);
    expect(await listsFor(t.ctx, 'area1')).toEqual([]);
  });
});

describe('New project', () => {
  test('from the Desk, a plan in a new space: outcomes with tasks under them, and unknowns, with no file written by hand', async () => {
    const { t, ada, send, page, work } = await world();
    await work();
    expect(offersProject(await page('/'))).toBe(true);
    await send('PUT', '/api/v1/me/prefs', { 'welcome.seen': true });
    // An empty Desk, and one with work on it, offer it too.
    expect(offersProject(await page('/'))).toBe(true);
    await send('PUT', '/api/v1/items', { kind: 'ADAT', title: 'Call the bank', owner: 'me' }, 'k0');
    const desk = await page('/');
    expect(bootOf(desk).page.view.kind).toBe('desk');
    expect(offersProject(desk)).toBe(true);
    expect(PROJECT_STARTERS.map((s) => s.id)).toEqual(['tasks', 'plan']);
    expect(createData(desk).newSpace).toBe(true);

    const r = await send('POST', '/api/v1/projects', { name: 'Store opening', starter: 'plan' });
    expect(r.status).toBe(201);
    expect(r.body['kinds']).toEqual([{ prefix: 'SO', name: 'Store opening' }, { prefix: 'SOT', name: 'Store opening tasks' }, { prefix: 'SOU', name: 'Unknowns' }]);
    const space = String(r.body['space']);
    expect(space).toBe('store-opening');
    expect((await kindByPrefix(t.ctx.db, ada.principal.orgId, 'SO'))!.definition.parts).toEqual(['SOT']);
    await send('PUT', '/api/v1/items', { kind: 'SO', title: 'The store opens on the first of the month', owner: 'me' }, 'o1');
    expect((await send('PUT', '/api/v1/items', { kind: 'SOT', title: 'Sign the lease', owner: 'me', parent: 'SO-1' }, 't1')).body['key']).toBe('SOT-1');
    // The space page offers New project in it.
    expect((await pageModel(t, `/w/${space}`, ada.headers, 'room')).actions?.map((a) => a.act)).toEqual([`create:project:${space}`]);
  });

  test('blank, in a space the person writes, is one task list named for it; a space they only read refuses it', async () => {
    const { t, own, send } = await world();
    const r = await send('POST', '/api/v1/projects', { name: 'Errands', starter: 'tasks', space: own.slug });
    expect([r.status, r.body['kinds']]).toEqual([201, [{ prefix: 'ERRA', name: 'Errands' }]]);
    // A second project with the same letters takes the next free prefix.
    expect((await send('POST', '/api/v1/projects', { name: 'Errands', starter: 'tasks', space: own.slug })).body['kinds']).toEqual([{ prefix: 'ERRA2', name: 'Errands' }]);
    const ben = await t.bearer('ben');
    const refused = await t.json('/api/v1/projects', { method: 'POST', headers: ben.headers, body: JSON.stringify({ name: 'Mine', starter: 'tasks', space: own.slug }) });
    expect(refused.status).toBe(403);
  });

  test('where only some people make spaces, anyone else starts a project in a space they write, never a new one', async () => {
    const { t } = await world({ TEAM_WORKSPACES: 'granted' });
    const ben = await t.bearer('ben', { admin: false });
    const mine = ((await t.json('/api/v1/workspaces', { headers: ben.headers })).body['workspaces'] as { slug: string; kind: string }[]).find((w) => w.kind === 'personal')!;
    const page = async () => (await t.app.request('/', { headers: ben.headers })).text();
    const start = (body: unknown) => t.json('/api/v1/projects', { method: 'POST', headers: ben.headers, body: JSON.stringify(body) });
    const desk = await page();
    expect([createData(desk).newSpace, createData(desk).spaces[0]!.slug]).toEqual([false, mine.slug]);
    expect((await start({ name: 'Store opening', starter: 'plan' })).status).toBe(403);
    expect(await t.ctx.db.query("select 1 from workspaces where kind = 'team'")).toEqual([]);
    expect((await start({ name: 'Store opening', starter: 'plan', space: mine.slug })).status).toBe(201);
    // An admin lets them make spaces, and the dialog offers one.
    await t.ctx.db.query('update users set can_create_workspaces = true where id = $1', [ben.principal.userId]);
    expect(createData(await page()).newSpace).toBe(true);
  });

  test('a prefix grows from the name', () => {
    expect([stemOf('Store opening'), stemOf('Errands'), stemOf('Q4 close'), stemOf('A'), stemOf('Économie')]).toEqual(['SO', 'ERRA', 'QC', 'APRO', 'CONO']);
  });
});
