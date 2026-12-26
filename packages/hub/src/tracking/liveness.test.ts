/** A run is live while its bridge beats, and a dead run hands its work on (VAN-3080). */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import type { HttpError } from '../http.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { findItem } from './access.ts';
import { find } from './read.ts';
import { queue } from './queue.ts';
import { move, note, put, release } from './write.ts';
import { abort } from './abort.ts';
import { claim } from './work.ts';
import { beat, endRun, runsPass } from './liveness.ts';
import { setTurn } from './rest.ts';
import { floorRuns } from '../floor/read.ts';
import { rebuild } from './store.ts';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;

/** Two items to work, and two machines of one person: an agent each. */
const shop = world(async (t) => {
  const me = await t.bearer('author');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  for (const [i, title] of ['Cache the prices', 'Read through the cache'].entries()) await put(t.ctx, me.principal, { kind: 'SW', title, owner: 'me', delegate: true }, `p${i}`);
  const one = await createAgent(t.ctx.db, { orgId: me.principal.orgId, userId: me.principal.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
  const two = await createAgent(t.ctx.db, { orgId: me.principal.orgId, userId: me.principal.userId, name: 'vantage', client: 'vantage', host: 'laptop-2' });
  return { me, one: { id: one.id, host: one.host }, two: { id: two.id, host: two.host } };
});

async function seeded() {
  const t = await shop();
  const { me } = t.made;
  const run = (agent: { id: string; host: string | null }, id: string): Principal => ({ ...me.principal, agent: { id: agent.id, label: `vantage on ${agent.host}` }, surface: 'mcp', run: id });
  return { t, ...t.made, run };
}

const refusal = (p: Promise<unknown>): Promise<HttpError> => p.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);
type T = Awaited<ReturnType<typeof seeded>>['t'];
/** The run goes unheard for a minute, as a closed laptop does. */
const quiet = (t: T, run: string) => t.ctx.db.query("update runs set seen_at = now() - interval '1 minute', last_at = now() - interval '1 minute' where id = $1", [run]);
const releases = async (t: T, key: string) => (await t.ctx.db.query<{ how: string | null }>("select e.data ->> 'how' as how from item_events e join items i on i.id = e.item_id where i.key = $1 and e.type = 'released' order by e.position", [key])).map((r) => r.how);

describe('a run is live while its bridge beats', () => {
  test('a beating run holds its claim while it beats; gone quiet, the pass ends it as lost and tells its person', async () => {
    const { t, me, one, run } = await seeded();
    const a = run(one, 'run-a');
    await beat(t.ctx, a, { repository: 'github.com/example/shop', branch: 'cache', commit: 'abc1234def', uncommitted: 3 });
    await claim(t.ctx, a, 'AUTH-1', undefined, 'c1');
    expect((await find(t.ctx, me.principal, { working: 'me' })).rows.map((r) => [r.key, r.beats])).toEqual([['AUTH-1', true]]);
    expect(await runsPass(t.ctx)).toEqual({ lost: 0, lapsed: 0 });
    await quiet(t, 'run-a');
    // Before the pass, a quiet run already works nothing.
    expect((await find(t.ctx, me.principal, { working: 'me' })).rows).toEqual([]);
    expect(await runsPass(t.ctx)).toEqual({ lost: 1, lapsed: 0 });
    expect(await releases(t, 'AUTH-1')).toEqual(['lost']);
    expect((await t.ctx.db.query("select 1 from notifications where user_id = $1 and kind = 'lapsed'", [me.principal.userId])).length).toBe(1);
  });

  test('a clean exit ends the run and its claims at once, and holds the item for the same agent to resume', async () => {
    const { t, me, one, two, run } = await seeded();
    const a = run(one, 'run-a');
    await beat(t.ctx, a, undefined);
    await claim(t.ctx, a, 'AUTH-1', undefined, 'c1');
    await note(t.ctx, a, 'AUTH-1', 'The cache reads prices; the writes are next.', 'n1');
    expect((await endRun(t.ctx, a)).released).toEqual(['AUTH-1']);
    expect(await releases(t, 'AUTH-1')).toEqual(['exited']);
    expect((await find(t.ctx, me.principal, { resuming: 'me' })).rows.map((r) => r.key)).toEqual(['AUTH-1']);
    // Another machine's agent waits out the hold; the queue offers the item to the same agent first.
    const b = run(two, 'run-b');
    expect((await refusal(claim(t.ctx, b, 'AUTH-1', undefined, 'c2'))).message).toContain('held for vantage on laptop-1 to resume');
    expect((await queue(t.ctx, b)).cards.map((c) => c.key)).toEqual(['AUTH-2']);
    const next = run(one, 'run-c');
    const cards = (await queue(t.ctx, next)).cards;
    expect(cards.map((c) => [c.key, !!c.resume])).toEqual([['AUTH-1', true], ['AUTH-2', false]]);
    // The next session of the same agent takes it over at once, and reads where the run before stood.
    const line = (await claim(t.ctx, next, 'AUTH-1', undefined, 'c3')).line;
    expect(line).toContain('The cache reads prices; the writes are next.');
  });

  test('a lost run that beats again takes back what nobody took, and hears who took the rest', async () => {
    const { t, one, two, run } = await seeded();
    const a = run(one, 'run-a');
    await beat(t.ctx, a, undefined);
    await claim(t.ctx, a, 'AUTH-1', undefined, 'c1');
    await claim(t.ctx, a, 'AUTH-2', undefined, 'c2');
    await quiet(t, 'run-a');
    expect(await runsPass(t.ctx)).toEqual({ lost: 2, lapsed: 0 });
    await t.ctx.db.query("update items set resume_until = now() - interval '1 second' where key = 'AUTH-2'");
    await claim(t.ctx, run(two, 'run-b'), 'AUTH-2', undefined, 'c3');
    expect(await beat(t.ctx, a, undefined)).toEqual({ back: ['AUTH-1'], taken: [{ item: 'AUTH-2', by: 'vantage on laptop-2 for author@example.com' }] });
    expect((await findItem(t.ctx, a, 'AUTH-1')).item.claim?.run).toBe('run-a');
    // The woken run is fenced off the item another run took.
    expect((await refusal(put(t.ctx, a, { item: 'AUTH-2', title: 'Still mine' }, 'u1'))).message).toContain('AUTH-2 is claimed by another run of yours');
  });

  test('a session whose process closes and comes back under the same run is live again, with its claims back', async () => {
    const { t, me, one, run } = await seeded();
    const a = run(one, 'run-a');
    await beat(t.ctx, a, undefined);
    await claim(t.ctx, a, 'AUTH-1', undefined, 'c1');
    expect((await endRun(t.ctx, a)).released).toEqual(['AUTH-1']);
    // The host resumes the session: a new bridge beats under the same run.
    expect(await beat(t.ctx, a, undefined)).toEqual({ back: ['AUTH-1'], taken: [] });
    const row = (await t.ctx.db.query<{ ended: string | null; ended_at: Date | null }>("select ended, ended_at from runs where id = 'run-a'"))[0];
    expect(row).toEqual({ ended: null, ended_at: null });
    expect((await findItem(t.ctx, a, 'AUTH-1')).item.claim?.run).toBe('run-a');
    expect((await find(t.ctx, me.principal, { working: 'me' })).rows.map((r) => [r.key, r.beats])).toEqual([['AUTH-1', true]]);
  });

  test('a session whose turn ended waits on its person; a new turn makes it work again (VANW-1354)', async () => {
    const { t, me, one, run } = await seeded();
    const a = run(one, 'run-a');
    await beat(t.ctx, a, undefined);
    await claim(t.ctx, a, 'AUTH-1', undefined, 'c1');
    const read = async () => (await floorRuns(t.ctx, me.principal)).find((r) => r.id === 'run-a')!;
    expect((await read()).waits).toBeNull();
    expect(await setTurn(t.ctx, me.principal, 'run-a', 'person')).toEqual({ turn: 'person' });
    expect(!!(await read()).waits).toBe(true);
    await setTurn(t.ctx, me.principal, 'run-a', 'agent');
    expect((await read()).waits).toBeNull();
    // An act after the turn ended means the agent works again, whatever the last turn said.
    await setTurn(t.ctx, me.principal, 'run-a', 'person');
    await t.ctx.db.query("update runs set turn_at = now() - interval '1 minute' where id = 'run-a'");
    await note(t.ctx, a, 'AUTH-1', 'Back on it.', 'n1');
    expect((await read()).waits).toBeNull();
    // Another person's session is not the reader's to set.
    const other = await t.bearer('stranger');
    expect(await setTurn(t.ctx, other.principal, 'run-a', 'agent')).toEqual({ turn: null });
  });

  test('a live claim fences its item from other agent runs, and a person stops the run', async () => {
    const { t, me, one, two, run } = await seeded();
    const a = run(one, 'run-a');
    await beat(t.ctx, a, undefined);
    await claim(t.ctx, a, 'AUTH-1', undefined, 'c1');
    expect((await refusal(put(t.ctx, run(two, 'run-b'), { item: 'AUTH-1', title: 'Mine now' }, 'u1'))).message).toContain('within a minute of its run going quiet');
    // A note still lands: the item is where others talk to the run that works it.
    await note(t.ctx, run(two, 'run-b'), 'AUTH-1', 'The cache box stays.', 'n1');
    await note(t.ctx, me.principal, 'AUTH-1', 'A person may still say something.', 'n2');
    await release(t.ctx, me.principal, 'AUTH-1', undefined, 'r1');
    expect(await releases(t, 'AUTH-1')).toEqual(['stopped']);
    expect((await refusal(put(t.ctx, a, { item: 'AUTH-1', title: 'Still going' }, 'u2'))).message).toContain('a person stopped your run on AUTH-1 at');
    await note(t.ctx, a, 'AUTH-1', 'Stopped with the reads done.', 'n3');
    expect((await refusal(claim(t.ctx, a, 'AUTH-1', undefined, 'c2'))).message).toContain('a person stopped your run on AUTH-1');
    // A stop holds nothing for the stopped agent: another run takes it at once.
    expect((await claim(t.ctx, run(two, 'run-b'), 'AUTH-1', undefined, 'c3')).line).toContain('is claimed by you');
  });

  test("while an agent's run holds an item, a person moves it only after aborting it, with why; abort ends the claim, stops the run, and stays in its history (VAN-3064)", async () => {
    const { t, me, one, run } = await seeded();
    const a = run(one, 'run-a');
    await beat(t.ctx, a, undefined);
    await claim(t.ctx, a, 'AUTH-1', undefined, 'c1');
    expect((await refusal(move(t.ctx, me.principal, 'AUTH-1', { to: 'done', note: 'shipped' }, 'm1'))).message).toContain('is worked by vantage on laptop-1 for');
    // A person still says something on it, or renames it; only where it stands waits on the run.
    await put(t.ctx, me.principal, { item: 'AUTH-1', title: 'Cache the prices by region' }, 'u1');
    await note(t.ctx, me.principal, 'AUTH-1', 'A person may still say something.', 'n1');
    expect((await abort(t.ctx, me.principal, 'AUTH-1', 'The prices move to the new store first.', 'x1')).line).toBe('AUTH-1: the run of vantage on laptop-1 for author@example.com is aborted, and the item is free. It is paused in its order, and starts again when you start it.');
    const stop = (await t.ctx.db.query<{ data: Record<string, unknown> }>("select e.data from item_events e join items i on i.id = e.item_id where i.key = 'AUTH-1' and e.type = 'released'"))[0]?.data;
    expect(stop).toMatchObject({ how: 'stopped', run: 'run-a', note: 'The prices move to the new store first.' });
    expect((await refusal(put(t.ctx, a, { item: 'AUTH-1', title: 'Still going' }, 'u2'))).message).toContain('a person stopped your run on AUTH-1 at');
    // With the run stopped, the person moves the item again.
    expect((await move(t.ctx, me.principal, 'AUTH-1', { to: 'done', note: 'shipped' }, 'm2')).status).toBe('done');
    expect((await abort(t.ctx, me.principal, 'AUTH-1', 'again', 'x2')).line).toContain('unchanged: no agent');
  });

  test('a run with no bridge keeps the timer, and lapses at its end with an event', async () => {
    const { t, one, run } = await seeded();
    const a = run(one, 'run-a');
    await claim(t.ctx, a, 'AUTH-1', undefined, 'c1');
    await quiet(t, 'run-a');
    expect(await runsPass(t.ctx)).toEqual({ lost: 0, lapsed: 0 });
    await t.ctx.db.query("update items set claim_until = now() - interval '1 second' where key = 'AUTH-1'");
    expect(await runsPass(t.ctx)).toEqual({ lost: 0, lapsed: 1 });
    expect(await releases(t, 'AUTH-1')).toEqual(['lapsed']);
  });

  test('a beat moves its claims\' end in their rows and appends nothing; the lapse carries the last end, and a rebuild agrees (VAN-3121)', async () => {
    const { t, me, one, run } = await seeded();
    const a = run(one, 'run-a');
    await claim(t.ctx, a, 'AUTH-1', undefined, 'c1');
    const id = (await findItem(t.ctx, me.principal, 'AUTH-1')).item.id;
    const count = async (): Promise<number> => (await t.ctx.db.query('select 1 from item_events where item_id = $1', [id])).length;
    const events = await count();
    await t.ctx.db.query("update items set claim_until = now() + interval '5 minutes' where key = 'AUTH-1'");
    await beat(t.ctx, a, undefined);
    const until = (await findItem(t.ctx, me.principal, 'AUTH-1')).item.claim!.until;
    expect(Date.parse(until) - Date.now()).toBeGreaterThan(15 * 60_000);
    expect(await count()).toBe(events);
    // The log alone folds to the first end; the rebuild keeps the row's.
    const { folded, stored } = await rebuild(t.ctx.db, id);
    expect(folded).toEqual(stored);
    // A write over the item keeps the beat's end.
    await note(t.ctx, a, 'AUTH-1', 'halfway', 'n1');
    expect((await findItem(t.ctx, me.principal, 'AUTH-1')).item.claim!.until).toBe(until);
    await quiet(t, 'run-a');
    await t.ctx.db.query("update items set claim_until = now() - interval '1 second' where key = 'AUTH-1'");
    expect(await runsPass(t.ctx)).toEqual({ lost: 0, lapsed: 1 });
    const lapse = await t.ctx.db.query<{ until: string }>("select data ->> 'until' as until from item_events where item_id = $1 and type = 'released'", [id]);
    expect(Date.parse(lapse[0]!.until)).toBeLessThanOrEqual(Date.now());
  });

});
