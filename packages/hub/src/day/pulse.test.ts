/**
 * How busy a person's agents are, minute by minute (VANW-1378): a
 * session's batch of seconds is kept per minute and per run, the person's
 * stream hears once for a burst, and the day's read draws it with each
 * run and conversation named.
 */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import { createToken } from '../auth/tokens.ts';
import { channelName } from '../db/db.ts';
import { PERSON_CHANNEL_PREFIX } from '../tracking/store.ts';
import { personEvent } from '../web/live-routes.ts';
import { dayModel } from './model.ts';
import { dayOf } from '../day.ts';
import { pulseNow, pulseTeller, sproutEvents } from './pulse.ts';
import { foldPulse, minuteOf, type DayPulse } from './pulse-model.ts';

const KEY = 'p'.repeat(43);
const INIT = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'claude-code', version: '2.1.0' } } });
const MCP = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };

const shop = world(async (t) => {
  const me = await t.bearer('ada');
  const agent = await createAgent(t.ctx.db, { orgId: me.principal.orgId, userId: me.principal.userId, name: 'claude-code', client: 'claude-code', host: 'laptop-1' });
  const { plaintext } = await createToken(t.ctx.db, { orgId: me.principal.orgId, userId: me.principal.userId, kind: 'personal', name: 'claude-code', agentId: agent.id });
  return { principal: me.principal, token: plaintext };
});

async function seeded() {
  const t = await shop();
  const { principal, token } = t.made;
  await t.app.request('/mcp', { method: 'POST', headers: { ...MCP, authorization: `Bearer ${token}`, 'x-vantage-run': 'session-1', 'x-vantage-run-key': KEY }, body: INIT });
  const hook = (path: string, body: unknown) => t.json(`/api/v1/session/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-vantage-run': 'session-1', authorization: `Bearer vrk_${KEY}` }, body: JSON.stringify(body) });
  const heard: string[] = [];
  await t.ctx.db.listen(channelName(PERSON_CHANNEL_PREFIX, principal.userId), (p) => heard.push(p));
  return { t, principal, hook, heard };
}

describe("an agent's pulse", () => {
  test("a session's seconds are kept per minute, one too old is passed over, and the person's stream hears the minutes once as a pulse", async () => {
    const { t, principal, hook, heard } = await seeded();
    await hook('name', { title: 'Cache the prices' });
    const now = Math.floor(Date.now() / 1000);
    const at = now - (now % 60) + 5;
    const kept = await hook('pulse', { seconds: [[at, 3], [at + 1, 2], [now - 7200, 9]] });
    expect([kept.status, kept.body]).toEqual([200, { kept: 5 }]);
    await hook('pulse', { seconds: [[at + 2, 1]] });
    // Nothing is said per event: the teller says the minute once.
    expect(heard).toEqual([]);
    await pulseTeller(t.ctx).flush();
    await Bun.sleep(20);
    expect(heard).toHaveLength(1);
    const m = minuteOf(at * 1000);
    const said = personEvent(heard[0]!);
    expect(said.startsWith('event: pulse\n')).toBe(true);
    expect(JSON.parse(said.split('data: ')[1]!)).toEqual({ bins: [[m, 6, [0], [6]]], sources: [{ id: 'run:session-1', title: 'Cache the prices', href: '/runs/session-1' }] });
    // Any other notice on the stream is only that something moved.
    expect(personEvent('{"items":true}')).toBe('event: items\ndata: {}\n\n');

    // A Sprout conversation the hub runs counts beside it, in the same minute's bin.
    const [row] = await t.ctx.db.query<{ id: string }>("insert into sprout_conversation_rows (id, org_id, user_id, title, host) values ('cnv_1', $1, $2, 'Plan the week', 'sandbox') returning id", [principal.orgId, principal.userId]);
    await pulseNow(t.ctx, principal, { conversation: row!.id }, sproutEvents([{ kind: 'turn.started', turn: 't', model: 'm' }, { kind: 'text', turn: 't', block: 0, delta: 'hi' }, { kind: 'tool.started', turn: 't', call: 'c', name: 'Read', input: {} }]), t.ctx.db, at * 1000);
    const day = await dayModel(t.ctx, principal, dayOf(new Date(at * 1000)), true);
    expect(day.pulse).toEqual({
      bins: [[m, 8, [0, 1], [2, 6]]],
      sources: [
        { id: 'conversation:cnv_1', title: 'Plan the week', href: '/sprout/cnv_1' },
        { id: 'run:session-1', title: 'Cache the prices', href: '/runs/session-1' },
      ],
    });
  });

  test('a batch past its limit, or a count that is no count, is refused', async () => {
    const { hook } = await seeded();
    const now = Math.floor(Date.now() / 1000);
    expect((await hook('pulse', { seconds: Array.from({ length: 601 }, (_, i) => [now - i, 1]) })).status).toBe(400);
    expect((await hook('pulse', { seconds: [[now, 0]] })).status).toBe(400);
    expect((await hook('pulse', { seconds: [[now, 1]], words: 'no' })).status).toBe(400);
  });

  test('a pulse folded into the day keeps the larger count and both sides\' sources', () => {
    const was: DayPulse = { bins: [[10, 4, [0], [4]], [11, 2, [0], [2]]], sources: [{ id: 'run:a', title: 'A', href: '/runs/a' }] };
    const news: DayPulse = { bins: [[11, 5, [0, 1], [3, 2]], [12, 1, [1], [1]]], sources: [{ id: 'run:a', title: 'A', href: '/runs/a' }, { id: 'run:b', title: 'B', href: '/runs/b' }] };
    expect(foldPulse(was, news)).toEqual({ bins: [[10, 4, [0], [4]], [11, 5, [0, 1], [3, 2]], [12, 1, [1], [1]]], sources: [...news.sources] });
    // A pulse older than the read never takes a count back.
    expect(foldPulse(news, { bins: [[11, 3, [], []]], sources: [] }).bins[0]).toEqual([11, 5, [0, 1], [3, 2]]);
  });
});
