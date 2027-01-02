/** The hub times a finished run with the estate's meter, from when the run's work on the item began (VAN-3124). */
import { describe, expect, test } from 'bun:test';
import { fakeFetch, world } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { beat } from './liveness.ts';
import type { EventData } from './state.ts';
import { move, put } from './write.ts';
import { runWorkTimes, timeOrgs, timeWork } from './work-time.ts';
import { parseAddress } from '../text/address.ts';
import { outline } from '../text/outline.ts';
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

/** When an instant was, so many minutes ago, to the second. */
const ago = (minutes: number): Date => new Date(Math.floor(Date.now() / 1000) * 1000 - minutes * 60_000);

/** A meter that heard each of these runs work every other minute: half of any stretch. It knows no other run. */
const halfBusy = (...runs: string[]): typeof fetch =>
  Object.assign(
    async (input: string | URL | Request) => {
      const url = String(input);
      if (!runs.some((r) => url.includes(`/v1/runs/${r}?`))) return new Response('{}', { status: 404 });
      return Response.json({ amount: 1, currency: 'USD', tokens: 10, busy_seconds: Math.round((Date.now() - since(url).getTime()) / 2000) });
    },
    { preconnect: () => undefined },
  );

/** Closes the items as their commits would: the run's commits, then done, with no claim and no run record. */
async function closedByCommits(t: Awaited<ReturnType<typeof base>>, commits: readonly { ago: number; work: readonly string[]; features?: readonly string[] }[], done: number): Promise<void> {
  for (const [n, c] of commits.entries()) {
    await t.ctx.db.query('insert into run_commits (org_id, run_id, sha, at, work, features) values ($1, $2, $3, $4, $5, $6)', [t.made.session.orgId, 'sess-1', `abc${n}`.padEnd(40, '0'), ago(c.ago), c.work, c.features ?? []]);
  }
  const ada = await t.bearer('ada');
  for (const [n, key] of t.made.keys.entries()) await move(t.ctx, ada.principal, key, { to: 'done' }, `d${n}`);
  await t.ctx.db.query("update item_events set at = $1 where data ->> 'class' = 'done'", [ago(done)]);
  await t.ctx.db.query("update item_rows set state_since = $1 where class = 'done'", [ago(done)]);
}

const kept = (t: Awaited<ReturnType<typeof base>>): Promise<{ key: string; seconds: number | null; runs: number }[]> =>
  t.ctx.db.query('select i.key, t.seconds, t.runs from item_times t join items i on i.id = t.item_id order by i.key');

describe('finished work is timed however it closed', () => {
  test('items closed by commits share the minutes up to the commit that names them, and work on no item counts for none', async () => {
    const t = await base({ env: TALLY, fetch: halfBusy('sess-1') });
    const [first, second] = t.made.keys as [string, string];
    // Started 120 minutes ago: 40 on a feature with no item, 20 on the first, then 40 on both, committed together.
    await closedByCommits(t, [{ ago: 80, work: [], features: ['checkout'] }, { ago: 60, work: [first] }, { ago: 20, work: [first] }, { ago: 19, work: [second] }], 15);
    expect(await timeOrgs(t.ctx)).toEqual([t.made.session.orgId]);
    await runWorkTimes(t.ctx, t.made.session.orgId);
    const [a, b] = await kept(t);
    expect(a).toMatchObject({ key: first, runs: 1 });
    expect(Math.abs(a!.seconds! - (10 + 10.25) * 60)).toBeLessThan(5);
    expect(Math.abs(b!.seconds! - 10.25 * 60)).toBeLessThan(5);
    // Kept once: nothing is asked again, and a size's read says what they took.
    expect(await timeOrgs(t.ctx)).toEqual([]);
    expect(await outline(t.ctx, t.made.session, parseAddress('SW#sizes'))).toContain('S, 5 to 15 minutes: 2 finished, 0 took more than one run, median 1\n  agent time: median 15 m, 85% within 19 m (2 measured)');
  });

  test('a run the meter does not know leaves the time not known, and a meter that is down is asked again', async () => {
    const t = await base({ env: TALLY, fetch: halfBusy() });
    await closedByCommits(t, [{ ago: 60, work: [t.made.keys[0]!] }], 15);
    await timeWork(t.ctx, t.made.session.orgId);
    expect((await kept(t)).map((r) => r.seconds)).toEqual([null, null]);

    const down = fakeFetch([{ match: '/v1/runs/', status: 503, json: {} }]);
    const u = await base({ env: TALLY, fetch: down.fetch });
    await closedByCommits(u, [{ ago: 60, work: [u.made.keys[0]!] }], 15);
    expect(timeWork(u.ctx, u.made.session.orgId)).rejects.toThrow('the meter answered 503');
    expect(await kept(u)).toEqual([]);
    expect(await timeOrgs(u.ctx)).toEqual([u.made.session.orgId]);
  });
});
