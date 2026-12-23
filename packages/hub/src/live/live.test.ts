/** Sprout's outside tools (ORC-0067, ORC-0068): the organization's switch, a live template in a workspace, a person's whole set, the session the runtime reads back, and the calls that cross its gate. */
import { describe, expect, test } from 'bun:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { RUNNER, seeded, type Net } from '../jobs/fixture.ts';
import { installJob, switchInstall } from '../jobs/install-write.ts';
import { sproutDoor } from '../mcp/index.ts';
import { personPrincipal } from '../models/desk.ts';
import { keepAct, settleAct, untoldActs } from '../sprout/acts.ts';
import { SPROUT_AGENT } from '../sprout/principal.ts';
import type { Held } from '../sprout/session.ts';
import { SHARED_HOST } from '../sprout/hosts.ts';
import { append, createConversation, eventsAfter } from '../sprout/store.ts';
import { conversationTools } from '../sprout/tools.ts';
import { checkTool } from './check.ts';
import { HELD } from './held.ts';
import { hubDeclared } from './hub-tools.ts';
import { openLive, setFor, sweepLive, type LiveOpen } from './session.ts';

const GATE = 'https://runtime-gate.example.com';
const LIVE = 'https://runtime-events.example.com/v1/live';
const template = (key: string, covers: string | null, version = 3) => ({ blueprint: 'agent_template', key, title: key, fields: { version, owner: 'lead@example.com', runs: 'live', covers, tested: 'passed' } });
const TOOLS = [
  { id: 'mail.search', title: 'Search mail', description: 'Finds messages in the mailbox.', tier: 'person', inputs: { folder: { description: 'The folder to look in' } } },
  { id: 'mail.send', description: 'Sends a message.', tier: 'person', waits: true },
];

/** The runtime's live port and gate, faked: what it was asked, and what it answers. */
interface Runtime {
  opened: Record<string, unknown>;
  status: number;
  readonly ended: string[];
  readonly cancelled: string[];
  /** Each act the hub said its person sent, and what the runtime answers to that. */
  readonly sent: string[];
  sendStatus: number;
  readonly called: { tool: string; secret: string; inputs: unknown }[];
  answer: (tool: string) => { status?: number; body?: Record<string, unknown> };
  /** Each act of a shared conversation the hub sent or cancelled (GRF-2014). */
  readonly hostSent: unknown[];
  readonly hostCancelled: string[];
}

function runtime(net: Net): Runtime {
  const r: Runtime = { opened: { grant: true, tools: TOOLS, skipped: [], all_risks: false, hub_waits: [] }, status: 201, ended: [], cancelled: [], sent: [], sendStatus: 200, called: [], answer: () => ({ body: { state: 'succeeded', text: 'two messages' } }), hostSent: [], hostCancelled: [] };
  net.also = (c) => {
    if (c.url === LIVE && c.method === 'POST') {
      const { session } = JSON.parse(c.body ?? '{}') as { session: string };
      return r.status === 201 ? Response.json({ session, secret: `secret-of-${session}`, until: '2026-12-07T00:00:00Z', ...r.opened }, { status: 201 }) : Response.json({ error: 'the session names no template Graft serves' }, { status: r.status });
    }
    const host = /\/v1\/conversations\/[^/]+\/acts\/([^/?]+)(\/send)?/.exec(c.url);
    if (host && c.method === 'POST') return (r.hostSent.push({ act: host[1], ...(JSON.parse(c.body ?? '{}') as object) }), Response.json({ state: 'succeeded', text: '200 OK' }));
    if (host && c.method === 'DELETE') return (r.hostCancelled.push(host[1]!), Response.json({ state: 'cancelled' }));
    const send = /\/v1\/live\/([^/]+)\/acts\/([^/]+)\/send$/.exec(c.url);
    if (send && c.method === 'POST') {
      r.sent.push(send[2]!);
      return r.sendStatus === 200 ? Response.json({ act: send[2], state: 'sent' }) : Response.json({ error: 'the act is no longer held' }, { status: r.sendStatus });
    }
    const act = /\/v1\/live\/([^/]+)\/acts\/([^/]+)$/.exec(c.url);
    if (act && c.method === 'DELETE') return (r.cancelled.push(act[2]!), Response.json({ cancelled: true }));
    const end = /\/v1\/live\/([^/]+)$/.exec(c.url);
    if (end && c.method === 'DELETE') return (r.ended.push(end[1]!), Response.json({ ended: true }));
    const call = new RegExp(`^${GATE}/tools/([^/]+)/call$`).exec(c.url);
    if (call) {
      const tool = decodeURIComponent(call[1]!);
      r.called.push({ tool, secret: c.headers['authorization'] ?? '', inputs: (JSON.parse(c.body ?? '{}') as { inputs: unknown }).inputs });
      const a = r.answer(tool);
      return Response.json(a.body ?? {}, { status: a.status ?? 200 });
    }
    return undefined;
  };
  return r;
}

async function liveWorld() {
  const s = await seeded({ JOB_RUNNER: JSON.stringify({ ...RUNNER, gate: `${GATE}/` }) });
  s.net.templates.push(template('mail', 'personal'), template('ledger', 'workspace'), template('nameless', null));
  const minted = await s.t.json('/api/v1/tokens', { method: 'POST', headers: s.ada.headers, body: JSON.stringify({ name: 'runtime reader', kind: 'automation', workspace: 'shop-floor', role: 'viewer', agent: 'Graft' }) });
  const put = (headers: Record<string, string>, name: string, body: unknown) => s.t.json(`/api/v1/switches/${name}`, { method: 'PUT', headers, body: JSON.stringify(body) });
  return { ...s, rt: runtime(s.net), reader: { authorization: `Bearer ${minted.body['token'] as string}` }, put };
}

async function connect(server: McpServer): Promise<Client> {
  const [client, wire] = InMemoryTransport.createLinkedPair();
  await server.connect(wire);
  const mcp = new Client({ name: 'test', version: '0' });
  await mcp.connect(client);
  return mcp;
}

const said = (r: Awaited<ReturnType<Client['callTool']>>): string => (r.content as { text: string }[])[0]!.text;

describe("the organization's switch on a person's tools", () => {
  test('check as me opens the admin\'s own session, says what the runtime holds for them or why not, and ends it at once', async () => {
    const { t, ada, bob, rt, put } = await liveWorld();
    const check = (headers: Record<string, string>, name: string) => t.json(`/api/v1/switches/${name}/check`, { method: 'POST', headers });
    expect((await check(bob.headers, 'mail')).status).toBe(403);
    expect((await check(ada.headers, 'mail')).body).toEqual({ ok: false, why: 'The hub opened no session: it names no runtime gate, or nothing is on for you.' });
    await put(ada.headers, 'mail', { on: true, version: 3 });
    expect((await check(ada.headers, 'mail')).body).toEqual({ ok: true, tools: ['mail.search', 'mail.send'], signedIn: true });
    expect(rt.ended).toHaveLength(1);
    rt.opened = { ...rt.opened, grant: false };
    expect((await check(ada.headers, 'mail')).body).toMatchObject({ ok: true, signedIn: false });
    rt.opened = { ...rt.opened, tools: [], skipped: [{ template: 'mail', why: 'the catalog has not vetted version 3' }] };
    expect((await check(ada.headers, 'mail')).body).toEqual({ ok: false, why: 'the catalog has not vetted version 3' });
    expect(await checkTool(t.ctx, ada.principal, 'orrery')).toEqual({ ok: false, why: 'The runtime holds no tool of orrery for you.' });
    rt.status = 403;
    expect((await check(ada.headers, 'mail')).body).toEqual({ ok: false, why: 'the runtime answered 403: {"error":"the session names no template Graft serves"}' });
    expect(await t.ctx.db.query('select 1 as x from live_sessions where ended_at is null')).toEqual([]);
  });

  test('an admin turns a personal template on for everyone at the version they read, and off again; the runtime reads it back', async () => {
    const { t, net, ada, bob, reader, put } = await liveWorld();
    expect((await put(bob.headers, 'mail', { on: true, version: 3 })).status).toBe(403);
    expect((await t.json('/api/v1/switches', { headers: bob.headers })).status).toBe(403);
    // A live template that does not say whose tools it names is offered nowhere.
    expect((await t.json('/api/v1/switches', { headers: ada.headers })).body).toEqual({ tools: [{ template: 'mail', title: 'mail', offers: 3, on: false, version: null, by: null, at: null }], catalog: true });
    expect((await put(ada.headers, 'mail', { on: true })).status).toBe(400);
    expect((await put(ada.headers, 'mail', { on: true, version: 2 })).status).toBe(409);
    expect((await put(ada.headers, 'ledger', { on: true, version: 3 })).status).toBe(400);
    expect((await put(ada.headers, 'tidy-up', { on: true, version: 2 })).status).toBe(400);
    expect((await put(ada.headers, 'mail', { on: false })).status).toBe(404);
    expect((await t.json('/api/v1/switches/mail?person=bob@example.com', { headers: reader })).status).toBe(404);
    expect((await put(ada.headers, 'mail', { on: true, version: 3 })).body).toMatchObject({ template: 'mail', version: 3, on: true });

    expect((await t.json('/api/v1/switches/mail?person=bob@example.com', { headers: reader })).body).toEqual({ template: 'mail', version: 3, on: true, by: 'ada@example.com', covers: true });
    expect((await t.json('/api/v1/switches/mail?person=eve@quay.example', { headers: reader })).body).toMatchObject({ covers: false });
    expect((await t.json('/api/v1/switches/mail?person=bob@example.com', { headers: bob.headers })).status).toBe(403);

    // The catalog offers a newer version: the switch still names the one the admin read, and only the new one can be turned on.
    net.templates.splice(net.templates.findIndex((x) => (x as { key: string }).key === 'mail'), 1, template('mail', 'personal', 4));
    expect((await put(ada.headers, 'mail', { on: true, version: 3 })).status).toBe(409);
    expect((await put(ada.headers, 'mail', { on: true, version: 4 })).body).toMatchObject({ version: 4, on: true });
    expect((await put(ada.headers, 'mail', { on: false })).body).toMatchObject({ version: 4, on: false });
    const history = (await t.json('/api/v1/switches/mail/history', { headers: ada.headers })).body['events'] as { by: string; on: boolean; version: number }[];
    expect(history.map((e) => [e.by, e.on, e.version])).toEqual([['ada@example.com', true, 3], ['ada@example.com', true, 4], ['ada@example.com', false, 4]]);
    expect((await t.ctx.db.query<{ what: string }>("select what from audit where what like 'tools.switch.%' order by at")).map((r) => r.what)).toEqual(['tools.switch.on', 'tools.switch.on', 'tools.switch.off']);
  });
});

describe('a live template in a space', () => {
  test("is installed off and takes no job's settings; its owner turns it on, and it covers each person who belongs there", async () => {
    const { t, ada, bob, cy, reader } = await liveWorld();
    const post = (body: unknown) => t.json('/api/v1/installs', { method: 'POST', headers: ada.headers, body: JSON.stringify(body) });
    expect((await post({ workspace: 'shop-floor', template: 'mail' })).body['error']).toContain('switches it on for the whole organization');
    expect((await post({ workspace: 'shop-floor', template: 'nameless' })).status).toBe(404);
    expect((await post({ workspace: 'shop-floor', template: 'ledger', people: ['bob@example.com'] })).status).toBe(400);
    expect((await post({ workspace: 'shop-floor', template: 'ledger', acts: 'do' })).status).toBe(400);
    expect((await post({ workspace: 'shop-floor', template: 'ledger', trigger: { on: 'schedule', cron: '0 7 * * *' } })).status).toBe(400);
    expect((await t.json('/api/v1/jobs/rules', { method: 'POST', headers: ada.headers, body: JSON.stringify({ template: 'ledger', fit: 'team' }) })).status).toBe(400);
    const made = await post({ workspace: 'shop-floor', template: 'ledger' });
    expect([made.status, made.body]).toMatchObject([201, { mode: 'live', trigger: { on: 'live' }, on: false, people: [] }]);
    const id = made.body['id'] as string;
    expect((await t.json(`/api/v1/installs/${id}`, { method: 'PATCH', headers: ada.headers, body: JSON.stringify({ guidance: 'Be brief.' }) })).status).toBe(400);
    expect((await t.json(`/api/v1/installs/${id}/run`, { method: 'POST', headers: ada.headers, body: '{}' })).status).toBe(400);

    expect((await t.json(`/api/v1/installs/${id}?person=bob@example.com`, { headers: reader })).body).toMatchObject({ mode: 'live', on: false, person: { address: 'bob@example.com', on: false } });
    expect((await t.json(`/api/v1/installs/${id}/switch`, { method: 'POST', headers: bob.headers, body: JSON.stringify({ on: true }) })).status).toBe(403);
    expect((await t.json(`/api/v1/installs/${id}/switch`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ on: true }) })).body).toMatchObject({ on: true, by: 'ada@example.com' });
    expect((await t.json(`/api/v1/installs/${id}?person=bob@example.com`, { headers: reader })).body).toMatchObject({ template: 'ledger', workspace: 'shop-floor', on: true, by: 'ada@example.com', person: { address: 'bob@example.com', on: true } });
    // Cy opens no part of the workspace, and a read that names nobody covers nobody.
    expect((await t.json(`/api/v1/installs/${id}?person=cy@example.com`, { headers: reader })).body).toMatchObject({ on: true, person: null });
    expect((await t.json(`/api/v1/installs/${id}`, { headers: reader })).body).toMatchObject({ person: null });

    // It is no job: the admin's Jobs leaves it out.
    expect(((await t.json('/api/v1/installs', { headers: bob.headers })).body['installs'] as { template: string }[]).map((i) => i.template)).toEqual(['ledger']);
  });
});

describe("a person's live session", () => {
  test("holds their whole set, kept as a row the runtime reads back, and ends when its conversation lets it go", async () => {
    const { t, net, ada, bob, cy, reader, rt, put } = await liveWorld();
    const who = (p: typeof bob) => ({ orgId: p.principal.orgId, userId: p.principal.userId });
    // Nothing is on: there is nothing to open, and the runtime is never asked.
    expect(await openLive(t.ctx, who(bob))).toBeUndefined();
    await put(ada.headers, 'mail', { on: true, version: 3 });
    const ledger = await installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'ledger' });
    expect(await setFor(t.ctx, bob.principal.orgId, bob.principal.userId)).toEqual([{ template: 'mail', version: 3 }]);
    await switchInstall(t.ctx, ada.principal, ledger.id, true);
    expect(await setFor(t.ctx, bob.principal.orgId, bob.principal.userId)).toEqual([{ template: 'mail', version: 3 }, { template: 'ledger', version: 0, install: ledger.id, workspace: 'shop-floor' }]);
    // Cy belongs to no workspace that holds it; the personal template comes with every person.
    expect(await setFor(t.ctx, cy.principal.orgId, cy.principal.userId)).toEqual([{ template: 'mail', version: 3 }]);
    expect(net.calls.filter((c) => c.url === LIVE)).toEqual([]);

    rt.opened = { ...rt.opened, grant: false, skipped: [{ template: 'ledger', why: 'the install is off' }], all_risks: true, hub_waits: ['vantage_publish', 'vantage_access', 'vantage_workspaces'] };
    const got = await openLive(t.ctx, { ...who(bob), conversationId: (await createConversation(t.ctx.db, who(bob), '')).id });
    const open = (got as { open: LiveOpen }).open;
    expect(open).toMatchObject({ person: 'bob@example.com', secret: `secret-of-${open.id}`, gate: GATE, grant: false, skipped: [{ template: 'ledger', why: 'the install is off' }], hubWaits: ['vantage_publish', 'vantage_access', 'vantage_workspaces'] });
    expect(open.id).toMatch(/^live_[0-9a-z]{26}$/);
    const asked = net.calls.find((c) => c.url === LIVE)!;
    expect([asked.headers['authorization'], JSON.parse(asked.body!)]).toEqual(['Bearer runner-secret', { session: open.id, person: 'bob@example.com' }]);
    // The runtime holds no grant for Bob: his next visit to a page signs him in for it (VAN-3114).
    expect((await t.ctx.db.query<{ runtime_grant: string }>('select runtime_grant from users where id = $1', [bob.principal.userId]))[0]!.runtime_grant).toBe('none');

    const back = (await t.json(`/api/v1/live/${open.id}`, { headers: reader })).body as { hub: ReturnType<typeof hubDeclared> } & Record<string, unknown>;
    expect(back).toMatchObject({ id: open.id, person: 'bob@example.com', open: true, scheduled: false, grants: [{ template: 'mail', version: 3 }, { template: 'ledger', version: 0, install: ledger.id, workspace: 'shop-floor' }], hub: { risks: { strangers: true, private: true, acts: true } } });
    // The hub declares its own tools: publish, access, and members send out, and nothing else does (ORC-0068).
    expect(back.hub.tools.filter((x) => x.sends_out).map((x) => x.id).sort()).toEqual(['vantage_access', 'vantage_publish', 'vantage_workspaces']);
    expect(back.hub.tools.length).toBeGreaterThan(10);
    expect(back.hub).toEqual(hubDeclared());
    expect((await t.json(`/api/v1/live/${open.id}`, { headers: bob.headers })).status).toBe(403);
    expect((await t.json('/api/v1/live/live_none', { headers: reader })).status).toBe(404);

    // A workspace whose owner stopped its jobs gives no tools; the open session keeps the set it opened with.
    await t.json('/api/v1/workspaces/shop-floor/jobs', { method: 'PUT', headers: ada.headers, body: JSON.stringify({ stopped: true }) });
    expect(await setFor(t.ctx, bob.principal.orgId, bob.principal.userId)).toEqual([{ template: 'mail', version: 3 }]);
    expect(((await t.json(`/api/v1/live/${open.id}`, { headers: reader })).body['grants'] as unknown[]).length).toBe(2);

    // A runtime that refuses leaves a row that reads as closed, and says why.
    rt.status = 403;
    const failed = await openLive(t.ctx, who(cy));
    expect(failed).toEqual({ failed: 'the runtime answered 403: {"error":"the session names no template Graft serves"}' });
    expect(await t.ctx.db.query('select 1 as x from live_sessions where user_id = $1 and ended_at is null', [cy.principal.userId])).toEqual([]);

    // Thirty days on, the rows go.
    expect(await sweepLive(t.ctx, bob.principal.orgId)).toBe(0);
    await t.ctx.db.query("update live_sessions set opened_at = now() - interval '31 days'");
    expect((await t.json(`/api/v1/live/${open.id}`, { headers: reader })).body).toMatchObject({ open: false });
    expect(await sweepLive(t.ctx, bob.principal.orgId)).toBe(2);
  });

  test("a conversation's tools are the hub's, the gate's, and Sprout's own, fixed when it opens; an act that reaches other people is kept as a card, and letting them go ends the session", async () => {
    const { t, ada, bob, rt, put } = await liveWorld();
    await put(ada.headers, 'mail', { on: true, version: 3 });
    rt.opened = { ...rt.opened, all_risks: true, hub_waits: ['vantage_publish', 'vantage_access'] };
    const owner = { orgId: bob.principal.orgId, userId: bob.principal.userId };
    const c = await createConversation(t.ctx.db, owner, '');
    const p = { ...(await personPrincipal(t.ctx.db, owner.userId))!, surface: 'mcp' as const, agent: SPROUT_AGENT, conversation: c.id };
    const cards: Parameters<Held>[0][] = [];
    const held: Held = async (e) => void cards.push(e);
    const door = await conversationTools(t.ctx, p, c.id, held);
    expect(Object.keys(door.servers)).toEqual(['vantage', 'gate', 'sprout']);
    expect(door.outside).toBe('You also hold outside tools, as the gate tools, from mail (mail_search, mail_send). Each acts as the person at its own product, never past what they may do there.');
    const session = (await t.ctx.db.query<{ id: string; conversation_id: string }>('select id, conversation_id from live_sessions where ended_at is null'))[0]!;
    expect(session.conversation_id).toBe(c.id);

    const gate = await connect(door.servers['gate']!);
    const listed = (await gate.listTools()).tools;
    expect(listed.map((x) => [x.name, x.description])).toEqual([['mail_search', 'Finds messages in the mailbox.'], ['mail_send', "Sends a message. Each act of it waits for the person's own Send."]]);
    expect(Object.keys(listed[0]!.inputSchema.properties ?? {})).toEqual(['method', 'path', 'query', 'body', 'folder']);
    const found = await gate.callTool({ name: 'mail_search', arguments: { path: '/me/messages', query: { $top: '2' } } });
    expect([found.isError, said(found)]).toEqual([undefined, 'two messages']);
    expect(rt.called).toEqual([{ tool: 'mail.search', secret: `Bearer secret-of-${session.id}`, inputs: { path: '/me/messages', query: { $top: '2' } } }]);

    // An act the gate holds for the person's Send is kept with its inputs, and its card says what will go and to whom. Nothing is dropped at the runtime.
    rt.answer = () => ({ body: { state: 'waiting', act: 'act-7', text: '' } });
    const mail = { method: 'POST', path: '/me/sendMail', body: { message: { subject: 'Hello', toRecipients: [{ emailAddress: { address: 'Cy@example.com' } }] } } };
    const kept = await gate.callTool({ name: 'mail_send', arguments: mail });
    expect([kept.isError, said(kept), rt.cancelled]).toEqual([undefined, HELD, []]);
    expect(cards).toEqual([{ act: expect.stringMatching(/^act_/), tool: 'mail.send', body: { title: 'Sends a message.', to: ['cy@example.com'], lines: ['POST /me/sendMail', 'message:', '  subject: Hello', '  toRecipients:', '    1.', '      emailAddress:', '        address: Cy@example.com'] } }]);
    expect(await t.ctx.db.query('select via, tool, args, gate_act, state from sprout_acts')).toEqual([{ via: 'gate', tool: 'mail.send', args: mail, gate_act: 'act-7', state: 'waiting' }]);
    // The same call again is the same card.
    expect(said(await gate.callTool({ name: 'mail_send', arguments: mail }))).toBe(HELD);
    expect(cards.length).toBe(1);
    // A gate that holds an act and does not say which leaves nothing a card could send.
    rt.answer = () => ({ body: { state: 'waiting', text: '' } });
    expect((await gate.callTool({ name: 'mail_send', arguments: { ...mail, path: '/me/other' } })).isError).toBe(true);
    expect(cards.length).toBe(1);
    // Graft holds no grant for the person: Sprout hands them the way to sign in.
    rt.answer = () => ({ body: { state: 'failed', consent: true } });
    expect(said(await gate.callTool({ name: 'mail_search', arguments: {} }))).toContain('https://runtime.example.com/api/consent?silent=1&person=bob%40example.com');
    rt.answer = () => ({ status: 401 });
    expect(said(await gate.callTool({ name: 'mail_search', arguments: {} }))).toStartWith('This conversation no longer holds its outside tools');
    rt.answer = () => ({ status: 502 });
    expect(said(await gate.callTool({ name: 'mail_search', arguments: {} }))).toBe('The tool could not be called (502).');
    expect(said(await gate.callTool({ name: 'mail_delete', arguments: {} }))).toBe('no tool mail_delete in this conversation');

    // The hub's own tools that send out wait too: sharing is kept as a card, reading who holds a thing is not.
    const hub = await connect(door.servers['vantage']!);
    const share = await hub.callTool({ name: 'vantage_tool', arguments: { tool: 'vantage_access', arguments: { act: 'mark', address: 'shop-floor' } } });
    expect([share.isError, said(share)]).toEqual([undefined, HELD]);
    expect(cards[1]).toEqual({ act: expect.stringMatching(/^act_/), tool: 'vantage_access', body: { title: 'Mark shop-floor as sensitive', to: [], lines: ['It is kept out of every bundle.'] } });
    expect(said(await hub.callTool({ name: 'vantage_tool', arguments: { tool: 'vantage_access', arguments: { act: 'show', address: 'shop-floor' } } }))).not.toBe(HELD);
    expect(cards.length).toBe(2);
    // A door with nothing named holds nothing back.
    const plain = sproutDoor(t.ctx, p, [], async () => 'never asked');
    expect(said(await (await connect(plain.server)).callTool({ name: 'vantage_tool', arguments: { tool: 'vantage_access', arguments: { act: 'show', address: 'shop-floor' } } }))).not.toBe(HELD);

    await gate.close();
    await hub.close();
    await door.close();
    expect(rt.ended).toEqual([session.id]);
    expect(await t.ctx.db.query('select 1 as x from live_sessions where ended_at is null')).toEqual([]);

    // With nothing on, a conversation holds the hub's tools alone and is told nothing of outside ones. The hub's own that send out still wait: its set holds every risk by itself.
    await put(ada.headers, 'mail', { on: false });
    const bare = await conversationTools(t.ctx, p, c.id, held);
    expect([Object.keys(bare.servers), bare.outside]).toEqual([['vantage', 'sprout'], undefined]);
    const alone = await connect(bare.servers['vantage']!);
    expect(said(await alone.callTool({ name: 'vantage_tool', arguments: { tool: 'vantage_workspaces', arguments: { action: 'owner', slug: 'shop-floor', owner: 'cy@example.com' } } }))).toBe(HELD);
    expect(cards[2]?.body).toEqual({ title: 'Hand the space shop-floor to cy@example.com', to: ['cy@example.com'], lines: ['They become its owner. You keep it as an author.'] });
    await alone.close();
    await bare.close();
    await plain.close();
  });

  test("the person's Send makes exactly the held call, once; Cancel drops it; Sprout is told how each ended", async () => {
    const { t, ada, bob, rt, put } = await liveWorld();
    await put(ada.headers, 'mail', { on: true, version: 3 });
    const owner = { orgId: bob.principal.orgId, userId: bob.principal.userId };
    const c = await createConversation(t.ctx.db, owner, '');
    const o = { conversationId: c.id, ...owner };
    const body = { title: 'Sends a message.', to: [], lines: [] };
    const keep = async (args: Record<string, unknown>, gateAct: string): Promise<string> => ((await keepAct(t.ctx.db, o, { via: 'gate', tool: 'mail.send', args, gateAct, body })) as { id: string }).id;
    const mail = { method: 'POST', path: '/me/sendMail', body: { subject: 'Hello' } };
    const first = await keep(mail, 'act-7');
    // The turn that made it ended, so the conversation waits on its card.
    await append(t.ctx.db, c.id, [{ kind: 'state', state: 'waiting' }]);

    // Bob has not signed in for the tool: nothing is spent at the runtime, and the card still waits.
    rt.opened = { ...rt.opened, grant: false };
    await expect(settleAct(t.ctx, o, first, true)).rejects.toThrow('You have not signed in for this tool yet');
    expect([rt.sent, rt.called, rt.ended.length]).toEqual([[], [], 1]);
    rt.opened = { ...rt.opened, grant: true };

    // Two clicks at once send once, in a short session of the hub's own that it ends.
    const clicks = await Promise.allSettled([settleAct(t.ctx, o, first, true), settleAct(t.ctx, o, first, true)]);
    expect(clicks.filter((x) => x.status === 'fulfilled').map((x) => x.value)).toEqual([{ outcome: 'sent', text: 'two messages' }]);
    expect(clicks.filter((x) => x.status === 'rejected').map((x) => (x.reason as Error).message)).toEqual(['that act no longer waits']);
    expect(rt.sent).toEqual(['act-7']);
    expect(rt.called).toEqual([{ tool: 'mail.send', secret: expect.stringMatching(/^Bearer secret-of-live_/), inputs: mail }]);
    expect(rt.ended.length).toBe(2);
    expect(await t.ctx.db.query('select 1 as x from live_sessions where ended_at is null')).toEqual([]);
    // The card reads sent, and with no card left the conversation rests.
    expect((await eventsAfter(t.ctx.db, c.id, 0, 100)).slice(-2)).toMatchObject([{ kind: 'act.settled', act: first, outcome: 'sent', text: 'two messages' }, { kind: 'state', state: 'done' }]);

    // Cancel sends nothing. Another person's click finds no such act.
    const second = await keep({ ...mail, path: '/me/events' }, 'act-8');
    await expect(settleAct(t.ctx, { ...o, userId: ada.principal.userId }, second, true)).rejects.toThrow('that act no longer waits');
    expect(await settleAct(t.ctx, o, second, false)).toEqual({ outcome: 'cancelled', text: '' });
    expect(rt.called.length).toBe(1);

    // A runtime that no longer holds the act refuses the send: the card ends as failed, and nothing is called.
    const third = await keep({ ...mail, path: '/me/third' }, 'act-9');
    rt.sendStatus = 403;
    expect(await settleAct(t.ctx, o, third, true)).toEqual({ outcome: 'failed', text: 'It could not be sent: the act is no longer held.' });
    rt.sendStatus = 200;
    // A runtime that holds the call again did not take it as the one sent: the new hold is dropped there.
    const fourth = await keep({ ...mail, path: '/me/fourth' }, 'act-10');
    rt.answer = () => ({ body: { state: 'waiting', act: 'act-11', text: '' } });
    expect(await settleAct(t.ctx, o, fourth, true)).toMatchObject({ outcome: 'failed' });
    expect(rt.cancelled).toEqual(['act-11']);

    // Sprout reads how each ended with the person's next message, once.
    const told = (await untoldActs(t.ctx.db, c.id))!;
    expect(told.split('\n').slice(1, 3)).toEqual(['- "Sends a message.": the person pressed Send and it went. It answered: two messages', '- "Sends a message.": the person cancelled it. It did not go. Do not make it again unless they ask.']);
    expect(told).toContain('the person pressed Send and it did not go. It could not be sent: the act is no longer held.');
    expect(await untoldActs(t.ctx.db, c.id)).toBeUndefined();

    // One of the hub's own: Send makes the call as the person, past the hold, and what they may not do fails as it would for them.
    const hers = { orgId: ada.principal.orgId, userId: ada.principal.userId };
    const mine = { conversationId: (await createConversation(t.ctx.db, hers, '')).id, ...hers };
    const add = (await keepAct(t.ctx.db, mine, { via: 'hub', tool: 'vantage_workspaces', args: { action: 'members', slug: 'shop-floor', members: [{ who: 'cy@example.com', role: 'viewer' }] }, body })) as { id: string };
    const went = await settleAct(t.ctx, mine, add.id, true);
    expect(went).toEqual({ outcome: 'sent', text: 'shop-floor: granted 1, invited 0 who have not signed in yet' });
    const hand = (await keepAct(t.ctx.db, o, { via: 'hub', tool: 'vantage_workspaces', args: { action: 'owner', slug: 'shop-floor', owner: 'bob@example.com' }, body })) as { id: string };
    expect(await settleAct(t.ctx, o, hand.id, true)).toMatchObject({ outcome: 'failed', text: expect.stringContaining('owner') });
    expect((await t.ctx.db.query<{ state: string }>('select state from sprout_acts order by created_at, id')).map((r) => r.state).sort()).toEqual(['cancelled', 'failed', 'failed', 'failed', 'sent', 'sent']);
  });

  test("a shared conversation's served act is held only by the runtime, shows what it hands its tool, and Send hands back exactly the inputs the card showed", async () => {
    const { t, bob, rt, reader } = await liveWorld();
    const owner = { orgId: bob.principal.orgId, userId: bob.principal.userId };
    const c = await createConversation(t.ctx.db, owner, '');
    const off = await createConversation(t.ctx.db, owner, '');
    await t.ctx.db.query('update sprout_conversation_rows set host = $2 where id = $1', [c.id, SHARED_HOST]);
    const inputs = { method: 'POST', path: '/mcp', body: { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'send_chat_message', arguments: { chat: '19:a1_b2@unq.gbl.spaces', text: 'Shipped at noon', to: 'cy@example.com' } } } };
    const hold = (id: string, headers: Record<string, string>, body: unknown) => t.json(`/api/v1/sprout/shared/${id}/acts`, { method: 'POST', headers, body: JSON.stringify(body) });
    expect((await hold(c.id, bob.headers, { act: 'g-1', tool: 'teams', inputs })).status).toBe(403);
    expect((await hold(off.id, reader, { act: 'g-1', tool: 'teams', inputs })).status).toBe(409);
    const act = (await hold(c.id, reader, { act: 'g-1', tool: 'teams', description: 'Posts in Teams as you.', inputs })).body['act'] as string;
    const card = (await eventsAfter(t.ctx.db, c.id, 0, 100)).find((e) => e.kind === 'act.held');
    expect(card).toMatchObject({ act, tool: 'teams', body: { title: 'Posts in Teams as you.', to: ['cy@example.com'], lines: ['send_chat_message:', '  chat: 19:a1_b2@unq.gbl.spaces', '  text: Shipped at noon', '  to: cy@example.com'] } });
    const o = { conversationId: c.id, ...owner };
    expect(await settleAct(t.ctx, o, act, true)).toEqual({ outcome: 'sent', text: '200 OK' });
    expect(rt.hostSent).toEqual([{ act: 'g-1', person: 'bob@example.com', inputs }]);
    const again = (await hold(c.id, reader, { act: 'g-2', tool: 'teams', inputs: { ...inputs, path: '/mcp/2' } })).body['act'] as string;
    expect(await settleAct(t.ctx, o, again, false)).toEqual({ outcome: 'cancelled', text: '' });
    expect([rt.hostSent.length, rt.hostCancelled]).toEqual([1, ['g-2']]);
  });

  test("a shared conversation's live card is told only by the runtime, and its card and steps are kept for a page opened later (ORC-0085)", async () => {
    const { t, bob, reader } = await liveWorld();
    const owner = { orgId: bob.principal.orgId, userId: bob.principal.userId };
    const c = await createConversation(t.ctx.db, owner, '');
    const off = await createConversation(t.ctx.db, owner, '');
    await t.ctx.db.query('update sprout_conversation_rows set host = $2 where id = $1', [c.id, SHARED_HOST]);
    const tell = (id: string, headers: Record<string, string>, body: unknown) => t.json(`/api/v1/sprout/shared/${id}/tools/toolu_1/progress`, { method: 'POST', headers, body: JSON.stringify(body) });
    const card = { tool: 'ledger-ask', label: 'Ask the ledger', title: 'Open orders', shows: 'select id from orders', as: 'sql', limit: 120000, cap: 300000 };
    expect((await tell(c.id, bob.headers, { card })).status).toBe(403);
    expect((await tell(off.id, reader, { card })).status).toBe(409);
    expect((await tell(c.id, reader, { step: { message: 'Sent', preview: { columns: ['id'], rows: null } } })).status).toBe(400);
    expect((await tell(c.id, reader, { card })).status).toBe(200);
    expect((await tell(c.id, reader, { step: { message: 'First rows', rows: 2, masked: ['email'], preview: { columns: ['id', 'email'], rows: [[1, null]] } } })).status).toBe(200);
    expect((await eventsAfter(t.ctx.db, c.id, 0, 100)).filter((e) => e.kind === 'tool.progress')).toMatchObject([{ call: 'toolu_1', card }, { call: 'toolu_1', step: { message: 'First rows', rows: 2 } }]);
  });
});
