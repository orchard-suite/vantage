/** The hub says who may use each agent and which version runs (ORC-2008), and any item may run on any agent its reader may use: Start runs it there as a conversation (ORC-0060, ORC-0077 point 10). */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { openToAll, tell, type Told } from './fixture.ts';
import { agentShelf } from './shelf.ts';
import { agentTemplates, served } from './store.ts';
import { toolsData, toolsPage } from '../web/tools.ts';
import { usableTemplates } from './usable.ts';
import { replaceScopes, setWorkspaceScope } from '../scopes/repo.ts';
import { goPass } from '../tracking/go-check.ts';
import { put } from '../tracking/write.ts';
import { grantStanding } from '../tracking/standing-write.ts';
import { makeRoutine } from '../tracking/routine-write.ts';
import { fireRoutines } from '../tracking/routine-fire.ts';
import { findItem } from '../tracking/access.ts';
import { endRun } from '../tracking/liveness.ts';
import { runAction } from '../mcp/item-tools.ts';
import { itemPart } from '../text/items.ts';
import { nameHost } from '../sprout/hosts.ts';

const WORK = `title: Customer work
kind: { prefix: CR, name: Customer request, base: work-item, template: brief-writer }
views: []
`;
const FIXES = `title: Fixes
kind: { prefix: FX, name: Fix, base: work-item, template: code-fixer }
views: []
`;
const NOTES = `title: Notes
kind: { prefix: NT, name: Note, base: work-item }
views: []
`;
/** What the runtime runs: three agents people talk to, a tool set the hub's own agent calls, and two jobs, which the hub fires and no person's conversation runs on. The jobs' titles sort first. */
const TEMPLATES: readonly Told[] = [{ name: 'brief-writer' }, { name: 'new-writer' }, { name: 'code-fixer', version: 2 }, { name: 'mail', runs: 'live', covers: 'personal' }, { name: 'briefing', title: 'A briefing', runs: 'personal' }, { name: 'digest', title: 'A digest', runs: 'workspace' }];

const scope = (id: string, parent?: string, steward?: string) => ({ id, name: id, kind: 'team', ...(parent ? { parent } : {}), ...(steward ? { steward } : {}), facets: [], profile: {}, topics: {} });

const customers = world(async (t) => {
  const ada = await t.bearer('ada@example.com');
  const bob = await t.bearer('bob@example.com');
  const vera = await t.bearer('vera@example.com');
  const cy = await t.bearer('cy@example.com');
  await tell(t.ctx, ada.principal.orgId, ...TEMPLATES);
  // Everyone may use two of them; nobody gave the third.
  await openToAll(t.ctx, ada.principal.orgId, 'brief-writer', 'code-fixer');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of [WORK, FIXES, NOTES]) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
  for (const [n, who] of [bob, vera, cy].entries()) await t.ctx.db.query("insert into grants (id, org_id, workspace_id, role, subject_kind, subject_id) values ($1, $2, $3, 'author', 'user', $4)", [`g${n}`, ada.principal.orgId, wsId, who.principal.userId]);
  // Bob may start builders here; cy writes the space and may not.
  await t.ctx.db.query("update grants set starts = true where id = 'g0'");
  await replaceScopes(t.ctx.db, ada.principal.orgId, 'hub', [scope('customers', undefined, 'ada@example.com')]);
  await setWorkspaceScope(t.ctx.db, ada.principal.orgId, wsId, 'customers');
  // Each template's agent signs in with an automation token of its own, pinned to the workspace it is offered in.
  const agents: Record<string, string> = {};
  for (const name of ['brief-writer', 'new-writer', 'code-fixer']) {
    const made = await t.json('/api/v1/tokens', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name, kind: 'automation', workspace: ws.slug, role: 'author', agent: name }) });
    expect(made.status).toBe(201);
    agents[name] = (await t.ctx.db.query<{ id: string }>("select id from agents where name = $1 and client = 'token'", [name]))[0]!.id;
  }
  await put(t.ctx, bob.principal, { kind: 'CR', title: 'A brief for Example Ltd', owner: 'me' }, 'p1');
  await put(t.ctx, vera.principal, { kind: 'CR', title: 'A brief for Acme', owner: 'me' }, 'p2');
  await put(t.ctx, bob.principal, { kind: 'FX', title: 'Fix the order form', owner: 'me' }, 'p3');
  await put(t.ctx, bob.principal, { kind: 'NT', title: 'A note on the order form', owner: 'me' }, 'p4');
  return { ada, bob, vera, cy, ws, agents };
}, { env: { BROKER: 'http', BROKER_CONFIG: JSON.stringify({ url: 'https://events.example.com/in', secret: 'broker-token' }) } });

async function seeded() {
  const t = await customers();
  const browser = (who: string) => ({ 'x-forwarded-user': who, 'x-forwarded-email': who, origin: 'http://hub.test', 'content-type': 'application/json' });
  return { t, ...t.made, browser };
}

/** Turns the hub's shared host on, so the reader's templates are places a run may go. */
async function shared(s: Awaited<ReturnType<typeof seeded>>): Promise<void> {
  const text = (await s.t.json('/api/v1/text/read?address=sprout', { headers: s.ada.headers })).body['text'] as string;
  expect((await s.t.json('/api/v1/text/write', { method: 'POST', headers: s.ada.headers, body: JSON.stringify({ writes: [{ address: 'sprout', text: text.replace('shared: false', 'shared: true') }] }) })).status).toBe(200);
}
const keyOf = async (s: Awaited<ReturnType<typeof seeded>>, title: string) => (await s.t.ctx.db.query<{ key: string }>('select key from item_rows where title = $1', [title]))[0]!.key;

describe('agent templates on an item', () => {
  test('an item lists every template its reader may use, with its kind\'s default, and whose yes a start waits for', async () => {
    const s = await seeded();
    await shared(s);
    const brief = await keyOf(s, 'A brief for Example Ltd');
    const part = await itemPart(s.t.ctx, s.bob.principal, brief, 'templates');
    // Any agent given to them, on any kind of item: never one nobody gave them, a tool set, or a job.
    expect(part).toContain(`${brief} builders, agent templates, and machines: 2 may run it for you`);
    expect(part).toContain('brief-writer  brief-writer  (the default)');
    expect(part).toContain('code-fixer  code-fixer');
    expect(part).not.toContain('new-writer');
    expect(part).not.toContain('mail');
    expect(part).not.toContain('briefing');
    expect(part).not.toContain('digest');
    expect(part).toContain(`{"item": "${brief}", "delegate": "<name>"}`);
    const api = (await (await s.t.app.request(`/api/v1/items/${brief}/templates`, { headers: s.browser('bob@example.com') })).json()) as { picks: { template?: string }[]; default?: { template?: string } };
    expect(api.picks.map((x) => x.template)).toEqual(['brief-writer', 'code-fixer']);
    expect(api.default?.template).toBe('brief-writer');
    expect(part).not.toContain('waits for a yes');
    // An author who may not start builders there reads whom their start asks (VAN-2045).
    expect(await itemPart(s.t.ctx, s.cy.principal, brief, 'templates')).toContain('a start of yours waits for a yes from ada@example.com');
  });

  test('an item whose kind names no template runs on the estate\'s template for a conversation, never on the first one listed', async () => {
    const s = await seeded();
    await shared(s);
    const note = await keyOf(s, 'A note on the order form');
    const offer = async () => (await (await s.t.app.request(`/api/v1/items/${note}/templates`, { headers: s.browser('bob@example.com') })).json()) as { picks: { template?: string }[]; default?: { template?: string }; says?: string };
    // With no template named anywhere, Start asks where it runs rather than take the first in the list.
    const none = await offer();
    expect(none.picks.map((x) => x.template)).toEqual(['brief-writer', 'code-fixer']);
    expect(none.default).toBeUndefined();
    expect(none.says).toContain('Pick where it runs');
    expect((await s.t.app.request(`/api/v1/items/${note}/start`, { method: 'POST', headers: s.browser('bob@example.com'), body: '{}' })).status).toBe(400);
    // The estate's template for a conversation that names none is the default.
    const text = (await s.t.json('/api/v1/text/read?address=sprout', { headers: s.ada.headers })).body['text'] as string;
    expect((await s.t.json('/api/v1/text/write', { method: 'POST', headers: s.ada.headers, body: JSON.stringify({ writes: [{ address: 'sprout', text: text.replace('shared: true', 'shared: true\n  template: code-fixer') }] }) })).status).toBe(200);
    expect((await offer()).default?.template).toBe('code-fixer');
    // A job's template is no place a person's conversation goes, even named.
    expect((await s.t.app.request(`/api/v1/items/${note}/start`, { method: 'POST', headers: s.browser('bob@example.com'), body: JSON.stringify({ template: 'briefing' }) })).status).toBe(400);
  });

  test('an agent hands an item to a template by name, which starts a run of it there, once', async () => {
    const s = await seeded();
    await shared(s);
    const fix = await keyOf(s, 'Fix the order form');
    const r = await runAction(s.t.ctx, s.bob.principal, { item: fix, delegate: 'brief-writer' });
    expect(r).toMatchObject({ status: 'done', line: `${fix} runs on brief-writer` });
    const sent = await s.t.ctx.db.query<{ command: { do: string; template?: string } }>('select q.command from sprout_host_commands q join sprout_conversations c on c.id = q.conversation_id order by q.id');
    expect(sent.map((x) => x.command)).toEqual([expect.objectContaining({ do: 'start', template: 'brief-writer' }), expect.objectContaining({ do: 'send' })]);
    expect(await runAction(s.t.ctx, s.bob.principal, { item: fix, delegate: 'brief-writer' })).toMatchObject({ status: 'unchanged' });
    // A name that is no template of the reader's is an agent here, and none is.
    await expect(runAction(s.t.ctx, s.bob.principal, { item: fix, delegate: 'new-writer' })).rejects.toThrow();
  });

  test("a start by an agent runs on the agent its kind names, never on its person's laptop, and one that stopped starts there again", async () => {
    const s = await seeded();
    const text = (await s.t.json('/api/v1/text/read?address=sprout', { headers: s.ada.headers })).body['text'] as string;
    const hosts = text.replace('shared: false', 'shared: true').replace('own_machines: false', 'own_machines: true');
    expect((await s.t.json('/api/v1/text/write', { method: 'POST', headers: s.ada.headers, body: JSON.stringify({ writes: [{ address: 'sprout', text: hosts }] }) })).status).toBe(200);
    const { ctx } = s.t;
    const { bob } = s;
    await nameHost(ctx.db, { orgId: bob.principal.orgId, userId: bob.principal.userId, machine: 'laptop-1' });
    const runs = (key: string) => ctx.db.query<{ host: string; template: string | null }>('select c.host, c.template from sprout_conversations c join items i on i.id = c.item_id where i.key = $1 order by c.created_at', [key]);
    const fix = await keyOf(s, 'Fix the order form');
    expect((await runAction(ctx, bob.principal, { item: fix, start: true })).line).toContain('it runs on the agent code-fixer');
    await goPass(ctx, bob.principal.orgId);
    expect(await runs(fix)).toEqual([{ host: 'sandbox', template: 'code-fixer' }]);
    // Its builder never came up, so its person starts it anew: the go keeps its place.
    await ctx.db.query("update sprout_conversation_rows set state = 'failed', state_at = now() + interval '1 second' where item_id = (select id from items where key = $1)", [fix]);
    await goPass(ctx, bob.principal.orgId);
    expect((await runAction(ctx, bob.principal, { item: fix, start: true })).status).toBe('done');
    await goPass(ctx, bob.principal.orgId);
    expect((await runs(fix)).map((r) => r.template)).toEqual(['code-fixer', 'code-fixer']);
    // A kind that names no agent still runs on its person's machine.
    const note = await keyOf(s, 'A note on the order form');
    expect((await runAction(ctx, bob.principal, { item: note, start: true })).line).toContain('it runs on laptop-1');
    await goPass(ctx, bob.principal.orgId);
    // Its laptop run rests: a start that names an agent moves it there, and leaves one run.
    await ctx.db.query("update sprout_conversation_rows set state = 'done' where item_id = (select id from items where key = $1)", [note]);
    await ctx.db.query("update sprout_queue set state = 'dropped' where conversation_id in (select c.id from sprout_conversations c join items i on i.id = c.item_id where i.key = $1)", [note]);
    expect((await runAction(ctx, bob.principal, { item: note, delegate: 'code-fixer' })).line).toContain('runs on');
    expect(await ctx.db.query('select c.host, c.settled_at is null as open from sprout_conversations c join items i on i.id = c.item_id where i.key = $1 order by c.created_at', [note])).toEqual([{ host: 'laptop-1', open: false }, { host: 'sandbox', open: true }]);
  });

  test("a runtime older than the list leaves nobody without an agent: chats, Start, and who may use which go on by the hub's own word", async () => {
    const s = await seeded();
    const { ctx } = s.t;
    const text = (await s.t.json('/api/v1/text/read?address=sprout', { headers: s.ada.headers })).body['text'] as string;
    const on = text.replace('shared: false', 'shared: true\n  template: chat-writer').replace('own_machines: false', 'own_machines: true');
    expect((await s.t.json('/api/v1/text/write', { method: 'POST', headers: s.ada.headers, body: JSON.stringify({ writes: [{ address: 'sprout', text: on }] }) })).status).toBe(200);
    await ctx.db.query('delete from agent_templates');
    await ctx.db.query("delete from agent_template_access where template = 'code-fixer'");
    const send = (path: string, body: unknown) => s.t.app.request(path, { method: 'POST', headers: s.browser('bob@example.com'), body: JSON.stringify(body) });
    // The agent an admin picked for chats is everyone's, and one nobody gave him stays closed.
    const chat = await send('/api/sprout/conversations', {});
    expect(chat.status).toBe(201);
    expect(await chat.json()).toMatchObject({ host: 'sandbox', template: 'chat-writer' });
    expect((await send('/api/sprout/conversations', { template: 'new-writer' })).status).toBe(409);
    const brief = await keyOf(s, 'A brief for Example Ltd');
    expect(await (await send(`/api/v1/items/${brief}/start`, {})).json()).toMatchObject({ started: true, conversation: { host: 'sandbox', template: 'brief-writer' } });
    // A kind's agent he may not use is never swapped for his machine or the chats' agent.
    await nameHost(ctx.db, { orgId: s.bob.principal.orgId, userId: s.bob.principal.userId, machine: 'laptop-1' });
    const offer = (await (await s.t.app.request(`/api/v1/items/${await keyOf(s, 'Fix the order form')}/templates`, { headers: s.browser('bob@example.com') })).json()) as { default?: unknown; says?: string };
    expect(offer.default).toBeUndefined();
    expect(offer.says).toContain('has not told this hub');
  });

  test('Start runs each kind of item on the template its kind names, on the shared host, and a second press on a run that never ran a turn opens it afresh in its place', async () => {
    const s = await seeded();
    const text = (await s.t.json('/api/v1/text/read?address=sprout', { headers: s.ada.headers })).body['text'] as string;
    expect((await s.t.json('/api/v1/text/write', { method: 'POST', headers: s.ada.headers, body: JSON.stringify({ writes: [{ address: 'sprout', text: text.replace('shared: false', 'shared: true') }] }) })).status).toBe(200);
    const keyOf = async (title: string) => (await s.t.ctx.db.query<{ key: string }>('select key from item_rows where title = $1', [title]))[0]!.key;
    const start = (who: string, key: string, pick: Record<string, string> = {}) => s.t.app.request(`/api/v1/items/${key}/start`, { method: 'POST', headers: s.browser(who), body: JSON.stringify(pick) });
    const ran: Record<string, string> = {};
    for (const [title, template] of [['A brief for Example Ltd', 'brief-writer'], ['Fix the order form', 'code-fixer']] as const) {
      const r = await start('bob@example.com', await keyOf(title));
      expect(r.status).toBe(200);
      const b = (await r.json()) as { conversation: { id: string; host: string; template: string }; started: boolean };
      expect(b).toMatchObject({ started: true, conversation: { host: 'sandbox', template } });
      // The hub sends a hosted run its start at once, never on the host's next word.
      const sent = await s.t.ctx.db.query<{ command: { do: string; template?: string } }>('select command from sprout_host_commands where conversation_id = $1 order by id', [b.conversation.id]);
      expect(sent[0]?.command).toMatchObject({ do: 'start', template });
      ran[template] = b.conversation.id;
    }
    const brief = await keyOf('A brief for Example Ltd');
    const again = (await (await start('bob@example.com', brief)).json()) as { conversation: { id: string }; started: boolean };
    expect(again).toMatchObject({ started: true, conversation: { host: 'sandbox', template: 'brief-writer' } });
    expect(again.conversation.id).not.toBe(ran['brief-writer']!);
    // An agent nobody gave its person is no place to run, and an author who may not start builders opens no run.
    expect((await start('bob@example.com', await keyOf('Fix the order form'), { template: 'new-writer' })).status).toBe(400);
    expect(await (await start('cy@example.com', await keyOf('A brief for Acme'))).json()).toMatchObject({ started: false, asked: 'ada@example.com or bob@example.com' });
    expect(await s.t.ctx.db.query('select 1 from sprout_conversations where user_id = $1', [s.cy.principal.userId])).toEqual([]);
  });
});

describe('who may use an agent, and which version runs (ORC-2008)', () => {
  /** Ada runs the hub, bob is anyone, and the runtime signs in as its own agent. */
  const desk = async () => {
    const s = await customers({ env: { JOB_RUNNER: JSON.stringify({ events: 'https://runtime-events.example.com/v1/events', token: 'job-runner' }) } });
    const { ada, bob, ws } = s.made;
    const minted = await s.json('/api/v1/tokens', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'runtime', kind: 'automation', workspace: ws.slug, role: 'viewer', agent: 'Graft' }) });
    const runtime = { authorization: `Bearer ${minted.body['token'] as string}` };
    const mine = await s.json('/api/v1/tokens', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'helper', kind: 'automation', workspace: ws.slug, role: 'author', agent: 'helper' }) });
    const send = (method: string, path: string, headers: Record<string, string>, body?: unknown) => s.json(`/api/v1${path}`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const uses = async (who: typeof ada) => (await usableTemplates(s.ctx, who.principal)).map((t) => `${t.name}@${t.version}`);
    return { ...s, ...s.made, runtime, helper: { authorization: `Bearer ${mine.body['token'] as string}` }, send, uses, org: ada.principal.orgId };
  };

  test('an agent is closed until an admin gives it, a person or a team holds it, and nobody else says so', async () => {
    const { ada, bob, cy, helper, send, uses, ctx, org } = await desk();
    expect(await uses(cy)).toEqual(['brief-writer@1', 'code-fixer@2']);
    expect(await uses(ada)).toEqual(['brief-writer@1', 'code-fixer@2', 'new-writer@1']);
    expect((await send('PUT', '/templates/new-writer/access', bob.headers, { add: ['bob@example.com'] })).status).toBe(403);
    expect((await send('PUT', '/templates/new-writer/access', ada.headers, { add: ['bob@example.com'] })).body['access']).toEqual([{ kind: 'user', name: expect.any(String), ref: expect.stringContaining('bob@example.com') }]);
    expect([(await uses(bob)).includes('new-writer@1'), (await uses(cy)).includes('new-writer@1')]).toEqual([true, false]);
    await ctx.db.query("insert into teams (id, org_id, slug, name) values ('team-1', $1, 'floor', 'Floor')", [org]);
    await send('PUT', '/templates/new-writer/access', ada.headers, { add: ['team:floor'], remove: ['bob@example.com'] });
    expect((await usableTemplates(ctx, { ...cy.principal, teamIds: ['team-1'] })).map((t) => t.name)).toContain('new-writer');
    expect(await uses(bob)).not.toContain('new-writer@1');
    // A job is given by its install, and a tool set by its switch.
    expect((await send('PUT', '/templates/digest/access', ada.headers, { add: ['everyone'] })).status).toBe(400);
    // An agent acting for the admin never lets a new one in.
    await tell(ctx, org, { name: 'stock-counter' });
    expect((await send('PUT', '/templates/stock-counter/access', helper, { add: ['everyone'] })).status).toBeGreaterThanOrEqual(400);
    expect(await uses(bob)).not.toContain('stock-counter@1');
  });

  test("a version that reaches more waits for an admin while the approved one serves on, one that reaches no more takes over once its tests pass, and only the runtime tells of either", async () => {
    const { ada, bob, runtime, helper, send, uses, ctx, org } = await desk();
    expect((await send('PUT', '/runtime/templates', ada.headers, { templates: [] })).status).toBe(403);
    const list = (over: Record<string, unknown>) => send('PUT', '/runtime/templates', runtime, { templates: [{ name: 'brief-writer', version: 2, mark: 'copy-2', reaches: 'the shop', tested: 'passed', ...over }] });
    expect((await list({ tested: 'not yet run at version 2' })).body).toMatchObject({ waiting: 1 });
    expect(await uses(bob)).toEqual(['brief-writer@1']);
    await list({});
    expect(await uses(bob)).toEqual(['brief-writer@2']);
    await list({ version: 3, mark: 'copy-3', reaches: 'the shop and the bank' });
    // Admins try it first; nobody else runs it.
    expect([await uses(bob), await uses(ada)]).toEqual([['brief-writer@2'], ['brief-writer@3']]);
    expect((await send('POST', '/templates/brief-writer/approve', bob.headers, { version: 3, mark: 'copy-3' })).status).toBe(403);
    expect((await send('POST', '/templates/brief-writer/approve', helper, { version: 3, mark: 'copy-3' })).status).toBe(403);
    // Approving names the copy the admin read, so one that moved under them is never approved unseen.
    expect((await send('POST', '/templates/brief-writer/approve', ada.headers, { version: 3, mark: 'copy-9' })).status).toBe(409);
    expect((await send('POST', '/templates/brief-writer/approve', ada.headers, { version: 3, mark: 'copy-3' })).status).toBe(200);
    expect(await uses(bob)).toEqual(['brief-writer@3']);
    // The same copy, reaching more: the runtime could not tell it from the approved one, so neither runs.
    await list({ version: 3, mark: 'copy-3', reaches: 'the shop, the bank, and the street' });
    expect(await uses(bob)).toEqual([]);
    // One the runtime no longer names runs for nobody, and keeps its approval for when it comes back.
    await send('PUT', '/runtime/templates', runtime, { templates: [], aside: [{ name: 'brief-writer', why: 'its image is gone' }] });
    expect(served((await agentTemplates(ctx.db, org)).find((t) => t.name === 'brief-writer'), 'brief-writer').why).toContain('its image is gone');
  });

  test("the runtime's shelf reaches an admin in words, with what each template can never do, and no address, scope, or credential it sends is ever kept", async () => {
    const { ada, bob, runtime, send, ctx, org } = await desk();
    expect((await send('GET', '/templates', ada.headers)).body['shelf']).toBeNull();
    const list = { name: 'mail', version: 1, mark: 'copy-1', reaches: 'mail', runs: 'live', covers: 'personal', holds: [{ tool: 'mail', level: 'draft', waits: true }, { tool: 'catalog', level: 'read' }, { tool: 'web', level: 'read' }, { tool: 'gone', level: 'read' }] };
    const secret = { scopes: ['Mail.ReadWrite'], paths: ['/v1.0/me/messages'], calls: ['POST /v1.0/me/messages'], credential: 'top-secret' };
    const shelf = [
      { id: 'mail', description: 'Your mail. GET /v1.0/me/messages lists it.', authority: 'person', product: 'mail.example.com', ...secret, levels: [{ name: 'read', description: 'Reads mail.', ...secret }, { name: 'draft', changes: true }, { name: 'send', changes: true, sends_out: true }] },
      { id: 'catalog', authority: 'person', product: 'https://catalog.example.com/v1', product_decides: true, levels: [{ name: 'read' }, { name: 'use', changes: true }] },
      { id: 'web', authority: 'public', levels: [{ name: 'read' }] },
    ];
    const told = { templates: [list], shelf };
    expect((await send('PUT', '/runtime/templates', runtime, told)).status).toBe(200);
    const kept = JSON.stringify(await ctx.db.query('select tools from agent_shelf union all select facts from agent_templates'));
    for (const word of ['Mail.ReadWrite', '/v1.0', 'top-secret', '://']) expect(kept).not.toContain(word);
    const page = toolsPage(await toolsData(ctx, ada.principal));
    expect(page.shelf?.map((t) => [t.tool, t.product, t.levels.map((l) => l.does).join(' ')])).toEqual([
      ['catalog', 'Its product', 'Only reads. Makes changes.'],
      ['mail', 'mail.example.com', 'Reads mail. Makes changes. Makes changes, and sends things out.'],
      ['web', 'The public web', 'Only reads.'],
    ]);
    const held = page.personal[0]!.holds;
    expect(held[0]).toMatchObject({ does: 'Reads mail. Makes changes.', nevers: ['Never does what the level above adds: send.', 'Never acts before the person presses Send.', 'Never does more than the person may do in mail.example.com.'] });
    // The gate cannot hold this one to reading, so the page never says it cannot change a thing.
    expect(held[1]!.nevers.join(' ')).not.toContain('Never changes');
    expect(held[2]!.nevers).toContain('Never changes or sends anything.');
    expect(held[3]).toMatchObject({ does: 'The shelf does not name it at this level now.', nevers: [] });
    expect((await send('GET', '/templates', bob.headers)).status).toBe(403);
    // A tool taken off the shelf leaves the page, and a runtime that tells no shelf leaves none to go stale.
    await send('PUT', '/runtime/templates', runtime, { ...told, shelf: shelf.slice(0, 1) });
    expect((await agentShelf(ctx.db, org))?.map((t) => t.id)).toEqual(['mail']);
    await send('PUT', '/runtime/templates', runtime, { templates: [list] });
    expect(await agentShelf(ctx.db, org)).toBeUndefined();
  });
});
