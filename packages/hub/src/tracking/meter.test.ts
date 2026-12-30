/** The hub times a finished run with the estate's meter, from when the run's work on the item began (VAN-3124). */
import { describe, expect, test } from 'bun:test';
import { fakeFetch, world } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { beat } from './liveness.ts';
import type { EventData } from './state.ts';
import { move, put } from './write.ts';
import { claim, finish } from './work.ts';

const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';
const TALLY = { TALLY_URL: 'https://tally.example.com', TALLY_TOKEN: 'hub-token' };

/** A shop with two open items, and a session of its agent that opened two hours ago. */
const base = world(async (t) => {
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  const agent = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'shop', client: 'claude-code', host: 'laptop-1' });
  const session: Principal = { ...ada.principal, agent: { id: agent.id, label: 'shop on laptop-1' }, surface: 'mcp', run: 'sess-1' };
  await beat(t.ctx, session, undefined);
  await t.ctx.db.query("update runs set started_at = now() - interval '2 hours' where id = 'sess-1'");
  const keys: string[] = [];
  for (const [i, title] of ['Patch the two price servers', 'Rotate the price key'].entries()) {
    const key = (await put(t.ctx, ada.principal, { kind: 'SW', title, labels: { size: 'small' }, owner: 'me' }, `p${i}`)).key;
    await move(t.ctx, ada.principal, key, { to: 'doing' }, `m${i}`);
    keys.push(key);
  }
  return { keys, session };
});

const record = async (t: Awaited<ReturnType<typeof base>>, key: string): Promise<Extract<EventData, { type: 'ran' }>['run']> =>
  (await t.ctx.db.query<{ data: Extract<EventData, { type: 'ran' }> }>("select e.data from item_events e join items i on i.id = e.item_id where e.type = 'ran' and i.key = $1 order by e.position desc limit 1", [key]))[0]!.data.run;

const since = (url: string): Date => new Date(new URL(url).searchParams.get('since')!);

describe('the hub times a finished run with the meter', () => {
  test('a run that claims as it finishes is timed from its start, and its next item from that finish', async () => {
    const meter = fakeFetch([{ match: '/v1/runs/sess-1', json: { amount: 4.5, currency: 'USD', tokens: 9000, busy_seconds: 1500 } }]);
    const t = await base({ env: TALLY, fetch: meter.fetch });
    const { keys: [first, second], session } = t.made;
    // It worked, then claimed and finished, and guessed its own time.
    await claim(t.ctx, session, first!, undefined, 'c1');
    await finish(t.ctx, session, first!, { move: 'done', run: { summary: 'Patched both.', proof: [], seconds: 60 } }, 'f1');
    expect(meter.calls).toHaveLength(1);
    expect(meter.calls[0]!.url).toStartWith('https://tally.example.com/v1/runs/sess-1?since=');
    expect(meter.calls[0]!.headers['authorization']).toBe('Bearer hub-token');
    expect(Math.round((Date.now() - since(meter.calls[0]!.url).getTime()) / 60_000)).toBe(120);
    expect(await record(t, first!)).toMatchObject({ seconds: 1500, cost: { amount: 4.5, currency: 'USD', tokens: 9000 } });

    const finished = (await t.ctx.db.query<{ at: Date }>("select at from item_events where type = 'ran'"))[0]!.at;
    await claim(t.ctx, session, second!, undefined, 'c2');
    await finish(t.ctx, session, second!, { run: { summary: 'Rotated it.', proof: [], cost: { amount: 1, currency: 'USD' } } }, 'f2');
    expect(Math.abs(since(meter.calls[1]!.url).getTime() - finished.getTime())).toBeLessThan(1000);
    // The cost the run sent stands; the time is the meter's.
    expect(await record(t, second!)).toMatchObject({ seconds: 1500, cost: { amount: 1, currency: 'USD' } });
  });

  test('a meter that is down, or saw no minute yet, leaves the record as the run sent it', async () => {
    const down = fakeFetch([{ match: '/v1/runs/', status: 503, json: {} }]);
    const t = await base({ env: TALLY, fetch: down.fetch });
    const { keys: [first, second], session } = t.made;
    await claim(t.ctx, session, first!, undefined, 'c1');
    await finish(t.ctx, session, first!, { run: { summary: 'Patched both.', proof: [], seconds: 600 } }, 'f1');
    expect(await record(t, first!)).toEqual({ summary: 'Patched both.', proof: [], seconds: 600 });

    const idle = fakeFetch([{ match: '/v1/runs/', json: { amount: 2, currency: 'USD', tokens: 10, busy_seconds: 0 } }]);
    const u = await base({ env: TALLY, fetch: idle.fetch });
    await claim(u.ctx, u.made.session, second!, undefined, 'c2');
    await finish(u.ctx, u.made.session, second!, { run: { summary: 'Rotated it.', proof: [] } }, 'f2');
    expect(await record(u, second!)).toEqual({ summary: 'Rotated it.', proof: [], cost: { amount: 2, currency: 'USD', tokens: 10 } });
  });

  test('work that was over before it was filed counts only the minutes between its two ends', async () => {
    const at = (minutes: number): string => new Date(Date.now() - minutes * 60_000).toISOString().replace(/\.\d{3}Z$/, 'Z');
    const [began, ended] = [at(100), at(60)];
    const busy = (from: string, seconds: number) => ({ match: `/v1/runs/sess-1?since=${encodeURIComponent(from)}`, json: { amount: 4.5, currency: 'USD', tokens: 9000, busy_seconds: seconds } });
    const meter = fakeFetch([busy(began, 1500), busy(ended, 300)]);
    const t = await base({ env: TALLY, fetch: meter.fetch });
    const { keys: [first], session } = t.made;
    await claim(t.ctx, session, first!, undefined, 'c1', undefined, undefined, began);
    await finish(t.ctx, session, first!, { ended, run: { summary: 'Patched both.', proof: [] } }, 'f1');
    expect(await record(t, first!)).toMatchObject({ seconds: 1200, cost: { amount: 4.5 } });
  });

  test('a hub with no meter asks nothing', async () => {
    const none = fakeFetch([]);
    const t = await base({ fetch: none.fetch });
    const { keys: [first], session } = t.made;
    await claim(t.ctx, session, first!, undefined, 'c1');
    await finish(t.ctx, session, first!, { run: { summary: 'Patched both.', proof: [], seconds: 600 } }, 'f1');
    expect(none.calls.filter((c) => c.url.includes('/v1/runs/'))).toEqual([]);
    expect(await record(t, first!)).toMatchObject({ seconds: 600 });
  });
});
