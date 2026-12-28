/** An agent acts as itself for a person (VAN-2009): its sign-in names it, its events record it, and its person can end it. */
import { describe, expect, test } from 'bun:test';
import { pageModel, world, type TestApp } from '../testing.ts';
import { sealSession } from './session.ts';
import { agent } from '../mcp/testing.ts';
import { agentForClient } from './agents.ts';
import { DEFAULT_ORG } from './authenticate.ts';
import { aboutText, unusedWhy, type Seen } from '../floor/agent-list.ts';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;

/** Signs a device in through the flow the bridge uses, approved in the person's browser. */
async function deviceToken(t: TestApp, userId: string, ask: Record<string, string>): Promise<string> {
  const start = await t.json('/auth/device', { method: 'POST', body: JSON.stringify(ask) });
  const cookie = `vantage_session=${await sealSession(t.ctx.config.SESSION_SECRET, userId)}`;
  expect((await t.app.request('/auth/device/approve', { method: 'POST', headers: { cookie, origin: 'http://hub.test', 'content-type': 'application/x-www-form-urlencoded' }, body: `code=${start.body['user_code'] as string}` })).status).toBe(200);
  return (await t.json('/auth/device/token', { method: 'POST', body: JSON.stringify({ device_code: start.body['device_code'] }) })).body['access_token'] as string;
}

/** Ada, with a work kind in her personal space, and another person. */
const signedIn = world(async (t) => {
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  return { ada: { headers: ada.headers, userId: ada.principal.userId }, other: (await t.bearer('grace')).headers };
});

describe('agents act for a person', () => {
  test('a device-flow token names its agent, and the principal carries it', async () => {
    const t = await signedIn();
    const { ada } = t.made;
    const token = await deviceToken(t, ada.userId, { name: 'vantage on laptop-1', client: 'vantage', host: 'laptop-1' });
    const me = await t.json('/api/v1/me', { headers: { authorization: `Bearer ${token}` } });
    expect(me.body['userId']).toBe(ada.userId);
    expect(me.body['agent']).toMatchObject({ label: 'vantage on laptop-1' });
    const listed = (await t.json('/api/v1/agents', { headers: ada.headers })).body['agents'] as { label: string; client: string; host: string }[];
    expect(listed).toMatchObject([{ label: 'vantage on laptop-1', client: 'vantage', host: 'laptop-1' }]);
    // A person's own token names no agent.
    expect((await t.json('/api/v1/me', { headers: ada.headers })).body['agent']).toBeNull();
  });

  test("an agent's event records the agent beside the person, and history reads it as the agent for the person", async () => {
    const t = await signedIn();
    const { ada } = t.made;
    const token = await deviceToken(t, ada.userId, { name: 'claude-code', client: 'claude-code', host: 'laptop-1' });
    const hub = await agent(t, { authorization: `Bearer ${token}` });
    await hub.call('vantage_write', { writes: [{ address: 'SW', text: '---\ntitle: Cache the prices\n---\n\nDone when prices answer from the cache.\n' }] });
    await hub.call('vantage_tool', { tool: 'vantage_item', arguments: { actions: [{ item: 'ADA-1', note: 'Started on the cache.' }] } });
    const events = await t.ctx.db.query<{ actor_id: string; agent_id: string | null; actor_kind: string }>("select actor_id, agent_id, actor_kind from item_events order by position");
    expect(events.every((e) => e.actor_id === ada.userId && e.agent_id !== null && e.actor_kind === 'agent')).toBe(true);
    const history = await hub.call('vantage_read', { addresses: ['ADA-1#history'] });
    expect(history).toContain('claude-code on laptop-1 for ada@example.com: added a note');
    const feed = (await t.json('/api/v1/changes', { headers: ada.headers })).body['changes'] as { actor: string; agent?: string }[];
    expect(feed[0]).toMatchObject({ actor: 'ada@example.com', agent: 'claude-code on laptop-1' });
    // The person's own key records no agent, and a key with no agent is a token, never a person (VAN-3102).
    await t.json('/api/v1/items/ADA-1/notes', { method: 'POST', headers: { ...ada.headers, 'idempotency-key': 'own' }, body: JSON.stringify({ text: 'Mine.' }) });
    const own = await t.ctx.db.query<{ agent_id: string | null; actor_kind: string }>('select agent_id, actor_kind from item_events order by position desc limit 1');
    expect(own[0]).toEqual({ agent_id: null, actor_kind: 'token' });
  });

  test('disconnecting an agent in Tokens and connections ends its token at once', async () => {
    const t = await signedIn();
    const { ada } = t.made;
    const token = await deviceToken(t, ada.userId, { name: 'vantage on laptop-1', client: 'vantage', host: 'laptop-1' });
    const cookie = `vantage_session=${await sealSession(t.ctx.config.SESSION_SECRET, ada.userId)}`;
    const page = await pageModel(t, '/settings/tokens', { cookie }, 'tokens');
    expect(page.view.agents.map((a) => a.label)).toEqual(['vantage on laptop-1']);
    const [listed] = (await t.json('/api/v1/agents', { headers: ada.headers })).body['agents'] as { id: string }[];
    expect((await t.app.request(`/api/v1/agents/${listed!.id}`, { method: 'DELETE', headers: ada.headers })).status).toBe(204);
    expect((await t.json('/api/v1/me', { headers: { authorization: `Bearer ${token}` } })).status).toBe(401);
    expect((await t.json('/api/v1/agents', { headers: ada.headers })).body['agents']).toEqual([]);
    // Another person cannot end it.
    const second = await deviceToken(t, ada.userId, { name: 'second' });
    const [other] = (await t.json('/api/v1/agents', { headers: ada.headers })).body['agents'] as { id: string }[];
    expect((await t.app.request(`/api/v1/agents/${other!.id}`, { method: 'DELETE', headers: t.made.other })).status).toBe(404);
    expect((await t.json('/api/v1/me', { headers: { authorization: `Bearer ${second}` } })).status).toBe(200);
  });
});

describe('the Agents page', () => {
  test('two first calls at once through the company sign-in make one agent, listed as used and kept when its person keeps it', async () => {
    const t = await signedIn();
    const { ada, other } = t.made;
    const call = () => agentForClient(t.ctx.db, { orgId: DEFAULT_ORG, userId: ada.userId, name: 'shop-helper', client: 'app-of-shop' });
    const [a, b] = await Promise.all([call(), call()]);
    expect(b.id).toBe(a.id);
    const page = async () => (await pageModel(t, '/settings/agents', ada.headers, 'agents')).view;
    const [app] = (await page()).apps;
    expect([(await page()).apps.length, app?.rows.length, app?.rows[0]?.when.startsWith('Used ')]).toEqual([1, 1, true]);
    await t.ctx.db.query("update agents set created_at = now() - interval '90 days', last_used_at = now() - interval '60 days'");
    expect((await page()).unused.map((x) => x.id)).toEqual([a.id]);
    const keep = (headers: Record<string, string>) => t.app.request(`/api/v1/agents/${a.id}`, { method: 'PATCH', headers: { ...headers, 'content-type': 'application/json' }, body: '{"keep":true}' });
    expect((await keep(other)).status).toBe(404);
    expect((await keep(ada.headers)).status).toBeLessThan(300);
    expect((await page()).unused).toEqual([]);
  });

  test('never offers to remove an agent that works, that was kept, or that is only quiet by its nature', () => {
    const now = Date.parse('2026-03-01T12:00:00Z');
    const old: Seen = { id: 'a', name: 'shop', host: null, since: '2026-01-01T00:00:00Z', called: '2026-01-05T00:00:00Z', kind: 'app', keyed: false, busy: false, kept: false, ended: false, signIn: false, jobOff: null };
    const why = (x: Partial<Seen>, others: Partial<Seen>[] = []) => unusedWhy({ ...old, ...x }, [{ ...old, ...x }, ...others.map((o) => ({ ...old, id: 'b', ...o }))], now);
    expect(why({})).toStartWith('Nobody heard from it for 30 days.');
    expect(why({ ended: true, called: '2026-02-28T00:00:00Z' })).toStartWith('Its sign-in has ended.');
    const newer = { since: '2026-02-01T00:00:00Z' };
    expect(why({ kind: 'helper' }, [newer])).toStartWith('A newer shop took its place.');
    for (const x of [{ busy: true }, { kept: true }, { kind: 'helper' }, { signIn: true, called: null }, { called: '2026-02-20T00:00:00Z' }] as Partial<Seen>[]) expect([x, why(x)]).toEqual([x, null]);
    // Two keys by one name are two ways in, and one still in use was not replaced.
    expect(why({ called: '2026-02-20T00:00:00Z' }, [newer])).toBeNull();
    expect(why({ kind: 'helper' }, [{ ...newer, keyed: true }])).toBeNull();
    // A helper whose job is on nowhere says how it comes back, once its job had a week to be turned on.
    const off = { kind: 'helper', jobOff: { why: 'No space has its job on.', ran: null } } as const;
    expect(why({ ...off, called: '2026-02-28T00:00:00Z' })).toBe('No space has its job on. To use it again, make it a new key. It has no run on record.');
    expect(why({ ...off, since: '2026-02-27T00:00:00Z' })).toBeNull();
  });
});

test('what an app is fits its row: a whole sentence, or its first clause', () => {
  expect(aboutText('Signs the tills in. It is run by the shop.')).toBe('Signs the tills in');
  expect(aboutText("The shop's tools on a till sign in as this app, through the till's own sign-in, to reach the price list and the stock count")).toBe("The shop's tools on a till sign in as this app");
  expect(aboutText(null)).toBeNull();
});

describe('a device token made before agents existed', () => {
  test('is given the agent the device flow would have made, and a token a person named stays theirs', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const t = await signedIn();
    const { ada } = t.made;
    const device = await deviceToken(t, ada.userId, { name: 'vantage on laptop-1', client: 'vantage', host: 'laptop-1' });
    const own = ada;
    await t.ctx.db.query("update tokens set agent_id = null");
    await t.ctx.db.query("update tokens set name = 'my script' where agent_id is null and name not like 'vantage on %'");
    await t.ctx.db.query('delete from agents');
    expect((await t.json('/api/v1/me', { headers: { authorization: `Bearer ${device}` } })).body['agent']).toBeNull();
    await t.ctx.db.exec(readFileSync(join(import.meta.dir, '../../migrations/0069_device_token_agents.sql'), 'utf8'));
    expect((await t.json('/api/v1/me', { headers: { authorization: `Bearer ${device}` } })).body['agent']).toMatchObject({ label: 'vantage on laptop-1' });
    expect((await t.json('/api/v1/me', { headers: own.headers })).body['agent']).toBeNull();
  });
});
