/** A claim says when its work began (VAN-3169): work a session did before it had an item is filed after, and reads at its real length. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import type { HttpError } from '../http.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { refreshFacts } from '../analytics/count.ts';
import { runSpans } from '../floor/spans.ts';
import { outline } from '../text/outline.ts';
import { parseAddress } from '../text/address.ts';
import { eventWhat } from './event-text.ts';
import { beat } from './liveness.ts';
import { setTurn } from './rest.ts';
import type { EventData } from './state.ts';
import { move, put, release } from './write.ts';
import { runAction } from '../mcp/item-tools.ts';
import { runWhole } from './runs.ts';
import { claim, finish } from './work.ts';
import { keyedRun, registerRunKey, runKeyPrincipal } from './run-key.ts';
import { RUN_HEADER, RUN_KEY_BEARER, RUN_KEY_HEADER } from '@vantage/mcp';


const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';
const MINUTE = 60_000;
const ago = (minutes: number): string => new Date(Date.now() - minutes * MINUTE).toISOString();
const refusal = (p: Promise<unknown>): Promise<HttpError> => p.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

/** A shop with one open item, and a session of its agent that opened two hours ago. */
const base = world(async (t) => {
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  const agent = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'shop', client: 'claude-code', host: 'laptop-1' });
  const session: Principal = { ...ada.principal, agent: { id: agent.id, label: 'shop on laptop-1' }, surface: 'mcp', run: 'sess-1' };
  await beat(t.ctx, session, undefined);
  await t.ctx.db.query("update runs set started_at = now() - interval '2 hours' where id = 'sess-1'");
  const key = (await put(t.ctx, ada.principal, { kind: 'SW', title: 'Patch the two price servers', labels: { size: 'small' }, owner: 'me' }, 'p1')).key;
  await move(t.ctx, ada.principal, key, { to: 'doing' }, 'm1');
  return { ada, key, session };
});

async function seeded() {
  const t = await base();
  const { ada, key, session } = t.made;
  return { t, ada, session, key };
}

describe('a claim says when its work began', () => {
  test('the hold, the history, and the time the item took all start where the work began', async () => {
    const { t, ada, session, key } = await seeded();
    const began = ago(40);
    await claim(t.ctx, session, key, undefined, 'c1', undefined, undefined, began);
    const event = (await t.ctx.db.query<{ data: Extract<EventData, { type: 'claimed' }>; at: Date }>("select data, at from item_events where type = 'claimed'"))[0]!;
    expect(event.data.began).toBe(began);
    // The claim keeps its own time; the hold is read from when the work began.
    expect(Date.now() - event.at.getTime()).toBeLessThan(MINUTE);
    expect((await runSpans(t.ctx, ada.principal, ['sess-1'], new Date(Date.now() - 180 * MINUTE))).map((s) => [s.key, s.from, s.to])).toEqual([[key, began, null]]);
    expect(eventWhat(event.data)).toContain('for work it began');
    await finish(t.ctx, session, key, { move: 'done', run: { summary: 'Patched both and checked each one answers.', proof: [] } }, 'f1');
    expect(await outline(t.ctx, ada.principal, parseAddress('SW#sizes'))).toContain('clock time: median 40 m');
  });

  test('work filed after it was done ends when its finish says, on its bar, its run, its size, and its counted time', async () => {
    const { t, ada, session, key } = await seeded();
    const began = ago(100);
    const ended = new Date(Date.parse(began) + 40 * MINUTE).toISOString();
    await claim(t.ctx, session, key, undefined, 'c1', undefined, undefined, began);
    await finish(t.ctx, session, key, { move: 'done', ended, run: { summary: 'Patched both.', proof: [] } }, 'f1');
    expect((await runSpans(t.ctx, ada.principal, ['sess-1'], new Date(Date.now() - 180 * MINUTE))).map((s) => [s.from, s.to])).toEqual([[began, ended]]);
    const run = await runWhole(t.ctx, ada.principal, 'sess-1');
    expect(run.items.map((i) => i.tookMs)).toEqual([40 * MINUTE]);
    // It shipped when it was filed; only the time it took ends with the work.
    expect(Date.now() - Date.parse(run.items[0]!.shipped!)).toBeLessThan(MINUTE);
    expect(run.events.map((e) => eventWhat(e.data)).join('\n')).toContain('work that ended');
    expect(await outline(t.ctx, ada.principal, parseAddress('SW#sizes'))).toContain('clock time: median 40 m');
    await refreshFacts(t.ctx.db, ada.principal.orgId);
    expect((await t.ctx.db.query<{ value: number }>("select value from work_facts where fact = 'shipped'")).map((f) => Math.round(f.value / MINUTE))).toEqual([40]);
  });

  test('an end is after the work began, never after now, and only for work its claim said began before it', async () => {
    const { t, ada, session, key } = await seeded();
    const said = async (ended: string, p: Principal = session): Promise<[number, string]> => {
      const e = await refusal(finish(t.ctx, p, key, { ended, run: { summary: 'Patched both.', proof: [] } }, undefined));
      return [e.status, e.message];
    };
    // Work claimed before it starts ends with its finish.
    await claim(t.ctx, session, key, undefined, 'c1');
    expect(await said(ago(10))).toEqual([400, expect.stringContaining('claim the item with began first')]);
    await release(t.ctx, session, key, undefined, 'r1');
    await claim(t.ctx, session, key, undefined, 'c2', undefined, undefined, ago(40));
    expect(await said(ago(50))).toEqual([400, expect.stringContaining('after the work began')]);
    expect(await said(new Date(Date.now() + 5 * MINUTE).toISOString())).toEqual([400, expect.stringContaining('never after now')]);
    expect(await said('last night')).toEqual([400, expect.stringContaining('ended is turn')]);
    expect(await said('turn')).toEqual([400, expect.stringContaining('has not heard when this turn started')]);
    expect(await said(ago(10), ada.principal)).toEqual([400, expect.stringContaining("an agent's finish")]);
    expect(await t.ctx.db.query("select 1 from item_events where type = 'ran'")).toEqual([]);
    // The turn that asked for the filing is when the work was over.
    await setTurn(t.ctx, session, 'sess-1', 'agent');
    await t.ctx.db.query("update runs set turn_at = now() - interval '15 minutes' where id = 'sess-1'");
    await runAction(t.ctx, session, { item: key, finish: { summary: 'Patched both.', ended: 'turn' } });
    const ended = (await t.ctx.db.query<{ ended: string }>("select data -> 'run' ->> 'ended' as ended from item_events where type = 'ran'"))[0]!.ended;
    expect(Math.round((Date.now() - Date.parse(ended)) / MINUTE)).toBe(15);
  });

  test('turn and session name the instants the hub knows: when its person last wrote, and when the session opened', async () => {
    const { t, session, key } = await seeded();
    const began = async (): Promise<string | undefined> => (await t.ctx.db.query<{ data: Extract<EventData, { type: 'claimed' }> }>("select data from item_events where type = 'claimed' order by position desc limit 1"))[0]!.data.began;
    const started = (await t.ctx.db.query<{ started_at: Date }>("select started_at from runs where id = 'sess-1'"))[0]!.started_at.toISOString();
    await claim(t.ctx, session, key, undefined, 'c1', undefined, undefined, 'session');
    expect(await began()).toBe(started);
    await release(t.ctx, session, key, undefined, 'r1');
    await setTurn(t.ctx, session, 'sess-1', 'agent');
    await t.ctx.db.query("update runs set turn_at = now() - interval '25 minutes' where id = 'sess-1'");
    await claim(t.ctx, session, key, undefined, 'c2', undefined, undefined, 'turn');
    expect(Math.round((Date.now() - Date.parse((await began())!)) / MINUTE)).toBe(25);
  });

  test('it is bounded by the session and belongs to the claim that takes an item', async () => {
    const { t, ada, session, key } = await seeded();
    const said = async (p: Principal, began: string): Promise<[number, string]> => {
      const e = await refusal(claim(t.ctx, p, key, undefined, undefined, undefined, undefined, began));
      return [e.status, e.message];
    };
    expect(await said(session, ago(180))).toEqual([400, expect.stringContaining("no earlier than your session's start")]);
    expect(await said(session, new Date(Date.now() + 5 * MINUTE).toISOString())).toEqual([400, expect.stringContaining('never after now')]);
    expect(await said(session, 'this morning')).toEqual([400, expect.stringContaining('began is turn')]);
    // The hub never heard this session's turn, so it cannot say when the turn started.
    expect(await said(session, 'turn')).toEqual([400, expect.stringContaining('has not heard when this turn started')]);
    expect(await said(ada.principal, ago(40))).toEqual([400, expect.stringContaining("an agent's claim")]);
    expect(await said({ ...session, run: 'sess-new' }, ago(40))).toEqual([400, expect.stringContaining('first hears of this run')]);
    // Nothing was claimed by a refusal; once it holds the item, a second claim says no start.
    expect(await t.ctx.db.query("select 1 from item_events where type = 'claimed'")).toEqual([]);
    await claim(t.ctx, session, key, undefined, 'c1');
    expect(await said(session, ago(40))).toEqual([400, expect.stringContaining('is yours already')]);
  });

  test("a connection its session has not tied yet says so, and once the session reports, the claim is the session's", async () => {
    const { t, session, key } = await seeded();
    const runKey = 'k'.repeat(48);
    // The connection came before the session named its run, so the hub knows it by its own name, from now.
    const connection: Principal = { ...session, run: 'mcp:conn-1' };
    await registerRunKey(t.ctx, connection, runKey);
    const e = await refusal(claim(t.ctx, connection, key, undefined, undefined, undefined, undefined, ago(40)));
    expect([e.status, e.message]).toEqual([400, expect.stringContaining('not tied to its session yet')]);
    const call = new Request('http://hub/mcp', { headers: { [RUN_KEY_HEADER]: runKey } });
    expect(await keyedRun(t.ctx.db, call, session.orgId, session.userId)).toBeUndefined();
    // The session's hook reports with the same key, and the connection's calls are the session's from then.
    const report = await runKeyPrincipal(t.ctx, new Request('http://hub/api/v1/session/turn', { headers: { authorization: `Bearer ${RUN_KEY_BEARER}${runKey}`, [RUN_HEADER]: 'sess-1' } }));
    expect(report?.run).toBe('sess-1');
    expect(await keyedRun(t.ctx.db, call, session.orgId, session.userId)).toBe('sess-1');
    await claim(t.ctx, session, key, undefined, 'c1', undefined, undefined, ago(40));
    expect(await t.ctx.db.query("select 1 from runs where id = 'mcp:conn-1'")).toEqual([]);
  });
});
