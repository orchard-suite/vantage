/** An item offers the estate's agent templates the catalog lets its reader see, and handing it to one delegates it to that template's agent (ORC-0060, ORY-2005). */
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
import { advance } from '../sprout/hosted.ts';

const ASK = { url: 'https://catalog.example.com', token: 'catalog-ask' };
const WORK = `title: Customer work
kind: { prefix: CR, name: Customer request, base: work-item, template: brief-writer }
views: []
`;
const FIXES = `title: Fixes
kind: { prefix: FX, name: Fix, base: work-item, template: code-fixer }
views: []
`;
const entity = (key: string, offered: string, extra: Record<string, unknown> = {}) => ({ blueprint: 'agent_template', key, title: key, fields: { version: 3, owner: 'lead@example.com', discipline: 'work', model: 'a-model', offered, tested: 'passed', ...extra } });
/** The catalog's templates: one to offer, one held from everyone outside its vetting audience, one on another kind, and one with no agent here. */
const TEMPLATES = [entity('brief-writer', 'CR, OPS'), entity('new-writer', 'CR', { version: 1, tested: 'not yet passed' }), entity('code-fixer', 'SW', { discipline: 'change' }), entity('ghost', 'CR')];
/** Who the catalog keeps the held template from. */
const HELD = new Set(['agent_template:new-writer']);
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
  for (const yaml of [WORK, FIXES]) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
  for (const [n, who] of [bob, vera, cy].entries()) await t.ctx.db.query("insert into grants (id, org_id, workspace_id, role, subject_kind, subject_id) values ($1, $2, $3, 'author', 'user', $4)", [`g${n}`, ada.principal.orgId, wsId, who.principal.userId]);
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
  return { ada, bob, vera, cy, ws, agents };
}, { env: { BROKER: 'http', BROKER_CONFIG: JSON.stringify({ url: 'https://events.example.com/in', secret: 'broker-token' }) } });

async function seeded(opts: { ask?: boolean; down?: boolean } = {}) {
  const net = catalog(opts);
  const t = await customers({ env: opts.ask === false ? {} : { CATALOG_ASK: JSON.stringify(ASK) }, fetch: net.fetch });
  const browser = (who: string) => ({ 'x-forwarded-user': who, 'x-forwarded-email': who, origin: 'http://hub.test', 'content-type': 'application/json' });
  return { t, net, ...t.made, browser };
}

const offer = async (s: Awaited<ReturnType<typeof seeded>>, who: string, key: string) => (await s.t.app.request(`/api/v1/items/${key}/templates`, { headers: s.browser(who) })).json() as Promise<{ templates: { name: string; agentId: string }[]; mayHand: boolean; error?: string }>;
const hand = (s: Awaited<ReturnType<typeof seeded>>, who: string, key: string, template: string, idem = `h-${key}-${template}`) => s.t.app.request(`/api/v1/items/${key}/hand`, { method: 'POST', headers: { ...s.browser(who), 'idempotency-key': idem }, body: JSON.stringify({ template }) });

describe('agent templates on an item', () => {
  test('offers only what the catalog lets the reader see, on the item kind, with an agent here', async () => {
    const s = await seeded();
    const mine = await offer(s, 'bob@example.com', 'ACOM-1');
    expect(mine).toEqual({ templates: [expect.objectContaining({ name: 'brief-writer', discipline: 'work', version: 3, agentId: s.agents['brief-writer'] })], mayHand: true });
    // The catalog was asked as the hub, for this person, about each template it could offer.
    const asked = s.net.calls.filter((c) => c.url.endsWith('/v1/access/lets-in')).map((c) => JSON.parse(c.body!));
    expect(asked).toEqual(expect.arrayContaining([{ address: 'bob@example.com', entity: 'agent_template:brief-writer' }, { address: 'bob@example.com', entity: 'agent_template:new-writer' }]));
    expect(asked.some((a: { entity: string }) => a.entity.endsWith(':code-fixer') || a.entity.endsWith(':ghost'))).toBe(false);
    expect(s.net.calls[0]!.headers['authorization']).toBe('Bearer ask-123');
    // The vetting audience sees the held template too.
    expect((await offer(s, VETTING, 'ACOM-2')).templates.map((x) => x.name)).toEqual(['brief-writer', 'new-writer']);
    // Someone who does not own the item sees the offer, and may not hand it.
    expect((await offer(s, 'cy@example.com', 'ACOM-1')).mayHand).toBe(false);
  });

  test('handing an item delegates it to the template agent, onto the broker, and fires its delegation job', async () => {
    const s = await seeded();
    const standing = await grantStanding(s.t.ctx, s.ada.principal, { agent: s.agents['brief-writer']!, scope: 'customers', policy: ['file', 'link', 'status'], ends: `${new Date().getUTCFullYear() + 1}-06-30` });
    await makeRoutine(s.t.ctx, s.ada.principal, { delegation: standing.number, name: 'Write the brief', on: 'delegated' });
    const r = await hand(s, 'bob@example.com', 'ACOM-1', 'brief-writer');
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ status: 'done', key: 'ACOM-1', template: 'brief-writer' });
    expect((await hand(s, 'bob@example.com', 'ACOM-1', 'brief-writer')).status).toBe(200);
    const item = (await findItem(s.t.ctx, s.bob.principal, 'ACOM-1')).item;
    expect(item.delegate).toEqual({ agentId: s.agents['brief-writer']!, userId: s.ada.principal.userId, by: s.bob.principal.userId });
    const out = await s.t.ctx.db.query<{ type: string; data: { agents: string[] } }>("select type, data from event_outbox where type = 'vantage.item.delegated'");
    expect(out.length).toBe(1);
    expect(out[0]!.data.agents).toEqual([`agent:${s.agents['brief-writer']}`]);
    expect((await fireRoutines(s.t.ctx, s.ada.principal.orgId)).fired.map((f) => [f.routine, f.items])).toEqual([[1, ['ACOM-1']]]);
  });

  test('handing a stopped item to the same template again is a new hand-over its runtime hears; one a run holds, or none took, is unchanged', async () => {
    const s = await seeded();
    const handed = async () => (await s.t.ctx.db.query("select 1 from event_outbox where type = 'vantage.item.delegated'")).length;
    const again = () => runAction(s.t.ctx, s.bob.principal, { item: 'ACOM-1', delegate: 'brief-writer' });
    expect((await again()).line).toContain('delegated');
    // No run took it yet: its runtime already heard, so a second hand-over says nothing new.
    expect((await again()).line).toContain('unchanged');
    const run = { ...s.bob.principal, surface: 'mcp' as const, agent: { id: s.agents['brief-writer']!, label: 'brief-writer' }, run: 'run-1' };
    await runAction(s.t.ctx, run, { item: 'ACOM-1', claim: true });
    // A run holds it: a second worker would collide with it.
    expect((await again()).line).toContain('unchanged');
    expect(await handed()).toBe(1);
    await endRun(s.t.ctx, run);
    const woke = await again();
    expect(woke.line).toContain('handed to the same agent again');
    expect(await handed()).toBe(2);
    expect((await findItem(s.t.ctx, s.bob.principal, 'ACOM-1')).item.delegate).toMatchObject({ agentId: s.agents['brief-writer']! });
  });

  test('a held template, another kind, a non-owner, no catalog, and a catalog that is down are each refused', async () => {
    const s = await seeded();
    const held = await hand(s, 'bob@example.com', 'ACOM-1', 'new-writer');
    expect(held.status).toBe(404);
    expect(((await held.json()) as { error: string }).error).toContain('it offers brief-writer');
    expect((await hand(s, 'bob@example.com', 'ACOM-1', 'code-fixer')).status).toBe(404);
    expect((await hand(s, 'cy@example.com', 'ACOM-1', 'brief-writer')).status).toBe(403);
    expect((await findItem(s.t.ctx, s.bob.principal, 'ACOM-1')).item.delegate).toBeNull();
    expect((await hand(s, VETTING, 'ACOM-2', 'new-writer')).status).toBe(200);

    const none = await seeded({ ask: false });
    expect((await none.t.app.request('/api/v1/items/ACOM-1/templates', { headers: none.browser('bob@example.com') })).status).toBe(404);
    const down = await seeded({ down: true });
    expect(await offer(down, 'bob@example.com', 'ACOM-1')).toEqual({ templates: [], mayHand: true, error: 'down for upkeep' });
    expect((await hand(down, 'bob@example.com', 'ACOM-1', 'brief-writer')).status).toBe(502);
  });

  test('an agent reads the templates an item offers and hands it to one by name, as the page does', async () => {
    const s = await seeded();
    const part = await itemPart(s.t.ctx, s.bob.principal, 'ACOM-1', 'templates');
    expect(part).toContain('ACOM-1 agent templates: 1 offered to you');
    expect(part).toContain('  brief-writer  brief-writer  work  a-model  v3  tests passed');
    expect(part).toContain('{"item": "ACOM-1", "delegate": "<name>"}');
    // Someone who does not own it reads the offer, and is told who hands it over.
    expect(await itemPart(s.t.ctx, s.cy.principal, 'ACOM-1', 'templates')).toContain("only ACOM-1's owner hands it to one");

    const r = await runAction(s.t.ctx, s.bob.principal, { item: 'ACOM-1', delegate: 'brief-writer' });
    expect(r.status).toBe('done');
    expect((await findItem(s.t.ctx, s.bob.principal, 'ACOM-1')).item.delegate).toMatchObject({ agentId: s.agents['brief-writer']!, by: s.bob.principal.userId });
    // A held template is not a name it takes, and the refusal names what is offered.
    await expect(runAction(s.t.ctx, s.bob.principal, { item: 'ACOM-1', delegate: 'new-writer' })).rejects.toThrow(/ACOM-1 offers you the agent templates brief-writer/);
    await expect(runAction(s.t.ctx, s.cy.principal, { item: 'ACOM-1', delegate: 'brief-writer' })).rejects.toThrow(/only ACOM-1's owner/);
    // An agent's id, and true, go the way they always did, with no question to the catalog.
    const asked = s.net.calls.length;
    expect((await runAction(s.t.ctx, s.bob.principal, { item: 'ACOM-1', delegate: s.agents['code-fixer']! })).status).toBe('done');
    expect((await runAction(s.t.ctx, s.bob.principal, { item: 'ACOM-1', delegate: true })).status).toBe('done');
    expect(s.net.calls.length).toBe(asked);

    const none = await seeded({ ask: false });
    expect(await itemPart(none.t.ctx, none.bob.principal, 'ACOM-1', 'templates')).toContain('none, this hub reads no catalog');
    const down = await seeded({ down: true });
    expect(await itemPart(down.t.ctx, down.bob.principal, 'ACOM-1', 'templates')).toContain('the catalog did not answer (down for upkeep)');
    await expect(runAction(down.t.ctx, down.bob.principal, { item: 'ACOM-1', delegate: 'brief-writer' })).rejects.toThrow(/The catalog did not answer for its agent templates: down for upkeep/);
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
      await advance(s.t.ctx, b.conversation.id);
      const sent = await s.t.ctx.db.query<{ command: { do: string; template?: string } }>('select command from sprout_host_commands where conversation_id = $1 order by id', [b.conversation.id]);
      expect(sent[0]?.command).toMatchObject({ do: 'start', template });
      ran[template] = b.conversation.id;
    }
    const brief = await keyOf('A brief for Example Ltd');
    const again = (await (await start('bob@example.com', brief)).json()) as { conversation: { id: string }; started: boolean };
    expect(again).toMatchObject({ started: false, conversation: { id: ran['brief-writer'] } });
    // A template held from its person is no place to run, and only the owner starts an item.
    expect((await start('bob@example.com', await keyOf('Fix the order form'), { template: 'new-writer' })).status).toBe(200);
    expect((await start('bob@example.com', await keyOf('A brief for Acme'))).status).toBe(403);
  });
});
