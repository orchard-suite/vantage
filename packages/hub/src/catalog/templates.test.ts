/** Any item may run on any agent template the catalog lets its reader use, and Start runs it there as a conversation (ORC-0060, ORY-2005, ORC-0077 point 10). */
import { describe, expect, test } from 'bun:test';
import { world, type FakeCall } from '../testing.ts';
import { putSecret } from '../secrets.ts';
import { replaceScopes, setWorkspaceScope } from '../scopes/repo.ts';
import { put } from '../tracking/write.ts';
import { grantStanding } from '../tracking/standing-write.ts';
import { makeRoutine } from '../tracking/routine-write.ts';
import { fireRoutines } from '../tracking/routine-fire.ts';
import { findItem } from '../tracking/access.ts';
import { endRun } from '../tracking/liveness.ts';
import { runAction } from '../mcp/item-tools.ts';
import { itemPart } from '../text/items.ts';
import { nameHost } from '../sprout/hosts.ts';

const ASK = { url: 'https://catalog.example.com', token: 'catalog-ask' };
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
const entity = (key: string, extra: Record<string, unknown> = {}) => ({ blueprint: 'agent_template', key, title: key, fields: { version: 3, owner: 'lead@example.com', discipline: 'work', model: 'a-model', tested: 'passed', ...extra } });
/** The catalog's templates: two any reader may use, one held from everyone outside its vetting audience, one whose tools the hub's own agent calls, and two jobs' templates, which the hub fires and no person's conversation runs on. The jobs' titles sort first. */
const TEMPLATES = [entity('brief-writer'), entity('new-writer', { version: 1, tested: 'not yet passed' }), entity('code-fixer', { discipline: 'change' }), entity('mail', { runs: 'live' }), { ...entity('briefing', { runs: 'personal' }), title: 'A briefing' }, { ...entity('digest', { runs: 'workspace' }), title: 'A digest' }];
/** Who the catalog keeps the held template from. */
const HELD = new Set(['agent_template:new-writer']);
/** A template whose new version waits again: everyone keeps the version released before it (ORY-2005 point 5). */
const HELD_AGAIN = new Set(['agent_template:code-fixer']);
const VETTING = 'vera@example.com';

function catalog(opts: { down?: boolean } = {}) {
  const calls: FakeCall[] = [];
  const fetch = Object.assign(
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const body = typeof init?.body === 'string' ? init.body : undefined;
      calls.push({ url, method: init?.method ?? 'GET', headers: Object.fromEntries(new Headers(init?.headers).entries()), body });
      if (opts.down) return new Response('{"error":"down for upkeep"}', { status: 503 });
      if (url.includes('/v1/access/lets-in')) {
        const asked = JSON.parse(body ?? '{}') as { address: string; entity: string };
        if (HELD_AGAIN.has(asked.entity) && asked.address !== VETTING) return Response.json({ letsIn: false, released: { values: { version: 2 } } });
        return Response.json({ letsIn: !HELD.has(asked.entity) || asked.address === VETTING });
      }
      return Response.json({ entities: TEMPLATES, total: TEMPLATES.length });
    },
    { preconnect: () => undefined },
  );
  return { fetch, calls };
}

const scope = (id: string, parent?: string, steward?: string) => ({ id, name: id, kind: 'team', ...(parent ? { parent } : {}), ...(steward ? { steward } : {}), facets: [], profile: {}, topics: {} });

const customers = world(async (t) => {
  const ada = await t.bearer('ada@example.com');
  const bob = await t.bearer('bob@example.com');
  const vera = await t.bearer(VETTING);
  const cy = await t.bearer('cy@example.com');
  await putSecret(t.ctx.db, t.ctx.config.SECRETS_KEY, ada.principal.orgId, 'catalog-ask', 'ask-123');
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

async function seeded(opts: { ask?: boolean; down?: boolean } = {}) {
  const net = catalog(opts);
  const t = await customers({ env: opts.ask === false ? {} : { CATALOG_ASK: JSON.stringify(ASK) }, fetch: net.fetch });
  const browser = (who: string) => ({ 'x-forwarded-user': who, 'x-forwarded-email': who, origin: 'http://hub.test', 'content-type': 'application/json' });
  return { t, net, ...t.made, browser };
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
    // Any template, on any kind: the held one and the live one are not the reader's; one whose new version waits keeps the version released before it.
    expect(part).toContain(`${brief} agent templates and machines: 2 may run it for you`);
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

  test('with no catalog, or one that is down, an item says why it lists no template', async () => {
    const none = await seeded({ ask: false });
    const brief = await keyOf(none, 'A brief for Example Ltd');
    expect(await itemPart(none.t.ctx, none.bob.principal, brief, 'templates')).toContain('agent templates: none');
    const down = await seeded({ down: true });
    await shared(down);
    expect(await itemPart(down.t.ctx, down.bob.principal, brief, 'templates')).toContain('down for upkeep');
    // A machine of the owner's never takes the kind's template's place as the default while the catalog is down.
    const sprout = (await down.t.json('/api/v1/text/read?address=sprout', { headers: down.ada.headers })).body['text'] as string;
    expect((await down.t.json('/api/v1/text/write', { method: 'POST', headers: down.ada.headers, body: JSON.stringify({ writes: [{ address: 'sprout', text: sprout.replace('own_machines: false', 'own_machines: true') }] }) })).status).toBe(200);
    await nameHost(down.t.ctx.db, { orgId: down.bob.principal.orgId, userId: down.bob.principal.userId, machine: 'laptop-1' });
    const offer = (await (await down.t.app.request(`/api/v1/items/${brief}/templates`, { headers: down.browser('bob@example.com') })).json()) as { picks: { host: string }[]; default?: unknown; says?: string };
    expect(offer.picks.map((x) => x.host)).toEqual(['laptop-1']);
    expect(offer.default).toBeUndefined();
    expect(offer.says).toContain('down for upkeep');
  });

  test('Start runs each kind of item on the template its kind names, on the shared host, and a second press answers the run that works', async () => {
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
    expect(again).toMatchObject({ started: false, conversation: { id: ran['brief-writer'] } });
    // A template held from its person is no place to run, and an author who may not start builders opens no run.
    expect((await start('bob@example.com', await keyOf('Fix the order form'), { template: 'new-writer' })).status).toBe(200);
    expect(await (await start('cy@example.com', await keyOf('A brief for Acme'))).json()).toMatchObject({ started: false, asked: 'ada@example.com or bob@example.com' });
    expect(await s.t.ctx.db.query('select 1 from sprout_conversations where user_id = $1', [s.cy.principal.userId])).toEqual([]);
  });
});
