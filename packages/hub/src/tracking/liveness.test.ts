/** A run is live while its bridge beats, and a dead run hands its work on (VAN-3080). */
import { describe, expect, test } from 'bun:test';
import { laptop } from '../mcp/testing.ts';
import { itemPage, pageModel, testApp } from '../testing.ts';
import type { HttpError } from '../http.ts';
import { channelName } from '../db/db.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { findItem } from './access.ts';
import { find, history } from './read.ts';
import { queue } from './queue.ts';
import { note, put, release } from './write.ts';
import { claim, finish } from './work.ts';
import { beat, endRun, runsPass, setTurn } from './liveness.ts';
import { floorRuns } from '../floor/read.ts';
import { runStatus } from '../floor/words.ts';
import { PERSON_CHANNEL_PREFIX, rebuild } from './store.ts';
import { tellFeed } from './feed-teller.ts';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;

async function seeded() {
  const t = await testApp();
  const me = await t.bearer('author');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  for (const [i, title] of ['Cache the prices', 'Read through the cache'].entries()) await put(t.ctx, me.principal, { kind: 'SW', title, owner: 'me', delegate: true }, `p${i}`);
  // Two machines of one person: an agent each.
  const one = await createAgent(t.ctx.db, { orgId: me.principal.orgId, userId: me.principal.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
  const two = await createAgent(t.ctx.db, { orgId: me.principal.orgId, userId: me.principal.userId, name: 'vantage', client: 'vantage', host: 'laptop-2' });
  const run = (agent: { id: string; host: string | null }, id: string): Principal => ({ ...me.principal, agent: { id: agent.id, label: `vantage on ${agent.host}` }, surface: 'mcp', run: id });
  return { t, me, one, two, run };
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
    expect((await claim(t.ctx, a, 'AUTH-1', undefined, 'c1')).line).toStartWith('AUTH-1 is claimed by you while your session beats; note only what a teammate needs (guide#notes-on-an-item); it runs as the walk-in order');
    expect((await find(t.ctx, me.principal, { working: 'me' })).rows.map((r) => [r.key, r.beats])).toEqual([['AUTH-1', true]]);
    expect(await runsPass(t.ctx)).toEqual({ lost: 0, lapsed: 0 });
    await quiet(t, 'run-a');
    // Before the pass, a quiet run already works nothing.
    expect((await find(t.ctx, me.principal, { working: 'me' })).rows).toEqual([]);
    expect(await runsPass(t.ctx)).toEqual({ lost: 1, lapsed: 0 });
    expect(await releases(t, 'AUTH-1')).toEqual(['lost']);
    expect((await history(t.ctx, await findItem(t.ctx, me.principal, 'AUTH-1'))).lines.join('\n')).toContain('stopped working on it: the agent stopped responding');
    const told = await t.ctx.db.query<{ kind: string; body: string }>("select kind, body from notifications where user_id = $1 and kind = 'lapsed'", [me.principal.userId]);
    expect(told.map((n) => n.body)).toEqual([expect.stringContaining('vantage on laptop-1 stopped responding at')]);
  });

  test('a clean exit ends the run and its claims at once, and holds the item for the same agent to resume', async () => {
    const { t, me, one, two, run } = await seeded();
    const a = run(one, 'run-a');
    await beat(t.ctx, a, undefined);
    await claim(t.ctx, a, 'AUTH-1', undefined, 'c1');
    await note(t.ctx, a, 'AUTH-1', 'The cache reads prices; the writes are next.', 'n1');
    expect((await endRun(t.ctx, a)).released).toEqual(['AUTH-1']);
    expect(await releases(t, 'AUTH-1')).toEqual(['exited']);
    expect((await find(t.ctx, me.principal, { resuming: 'me' })).rows.map((r) => r.resume)).toEqual([expect.stringContaining('held for vantage on laptop-1 to resume until')]);
    // Another machine's agent waits out the hold; the queue offers the item to the same agent first.
    const b = run(two, 'run-b');
    expect((await refusal(claim(t.ctx, b, 'AUTH-1', undefined, 'c2'))).message).toContain('AUTH-1 is held for vantage on laptop-1 to resume until');
    expect((await queue(t.ctx, b)).cards.map((c) => c.key)).toEqual(['AUTH-2']);
    const next = run(one, 'run-c');
    const cards = (await queue(t.ctx, next)).cards;
    expect(cards.map((c) => [c.key, !!c.resume])).toEqual([['AUTH-1', true], ['AUTH-2', false]]);
    // The next session of the same agent takes it over at once, and reads where the run before stood.
    const line = (await claim(t.ctx, next, 'AUTH-1', undefined, 'c3')).line;
    expect(line).toContain('Resume: the run before, vantage on laptop-1, exited at');
    expect(line).toContain('its note');
    expect(line).toContain('The cache reads prices; the writes are next.');
  });

  test('the resume card says where the run before stood in git, its notes, and the last handoff', async () => {
    const { t, one, two, run } = await seeded();
    const a = run(one, 'run-a');
    await beat(t.ctx, a, { repository: 'github.com/example/shop', branch: 'cache', commit: 'abc1234def567', uncommitted: 2 });
    await claim(t.ctx, a, 'AUTH-2', undefined, 'c1');
    await finish(t.ctx, a, 'AUTH-2', { run: { summary: 'Half of it.', proof: [], handoff: 'Writes go through the cache next.' } }, 'f1');
    await claim(t.ctx, a, 'AUTH-2', undefined, 'c2');
    await quiet(t, 'run-a');
    await runsPass(t.ctx);
    await t.ctx.db.query("update items set resume_until = now() - interval '1 second' where key = 'AUTH-2'");
    const line = (await claim(t.ctx, run(two, 'run-b'), 'AUTH-2', undefined, 'c3')).line;
    expect(line).toContain('stopped answering at');
    expect(line).toContain('where it stood: github.com/example/shop branch cache at abc1234de, 2 files not committed');
    expect(line).toContain('it left no notes');
    expect(line).toContain('last handoff: Writes go through the cache next.');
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
    expect((await history(t.ctx, await findItem(t.ctx, a, 'AUTH-1'))).lines.join('\n')).toContain('picked it back up');
    // The woken run is fenced off the item another run took.
    expect((await refusal(put(t.ctx, a, { item: 'AUTH-2', title: 'Still mine' }, 'u1'))).message).toContain('AUTH-2 is claimed by another run of yours (vantage on laptop-2); only the run that holds it writes to it');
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
    const waiting = await read();
    expect([waiting.state, !!waiting.waits, runStatus(waiting, me.principal.userId).text]).toEqual(['working', true, 'waits on you']);
    await setTurn(t.ctx, me.principal, 'run-a', 'agent');
    expect(runStatus(await read(), me.principal.userId).text).toBe('working');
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
    expect((await note(t.ctx, run(two, 'run-b'), 'AUTH-1', 'The cache box stays.', 'n1')).line).toBe('noted on AUTH-1');
    expect((await note(t.ctx, me.principal, 'AUTH-1', 'A person may still say something.', 'n2')).line).toBe('noted on AUTH-1');
    expect((await release(t.ctx, me.principal, 'AUTH-1', undefined, 'r1')).line).toBe('AUTH-1: the run of vantage on laptop-1 for author@example.com is stopped, and the item is free');
    expect(await releases(t, 'AUTH-1')).toEqual(['stopped']);
    expect((await refusal(put(t.ctx, a, { item: 'AUTH-1', title: 'Still going' }, 'u2'))).message).toContain('a person stopped your run on AUTH-1 at');
    expect((await note(t.ctx, a, 'AUTH-1', 'Stopped with the reads done.', 'n3')).line).toBe('noted on AUTH-1');
    expect((await refusal(claim(t.ctx, a, 'AUTH-1', undefined, 'c2'))).message).toContain('a person stopped your run on AUTH-1');
    // A stop holds nothing for the stopped agent: another run takes it at once.
    expect((await claim(t.ctx, run(two, 'run-b'), 'AUTH-1', undefined, 'c3')).line).toContain('is claimed by you');
  });

  test('a run with no bridge keeps the timer, and lapses at its end with an event', async () => {
    const { t, one, run } = await seeded();
    const a = run(one, 'run-a');
    expect((await claim(t.ctx, a, 'AUTH-1', undefined, 'c1')).line).toContain('for 20 minutes; any call you make on it renews the claim');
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
    expect((await history(t.ctx, await findItem(t.ctx, me.principal, 'AUTH-1'))).lines.find((l) => l.includes('started working on it'))).not.toContain('extended');
  });

  test("a person's channel hears when an item of theirs moves and when a run of theirs ends", async () => {
    const { t, me, one, run } = await seeded();
    const heard: string[] = [];
    const stop = await t.ctx.db.listen(channelName(PERSON_CHANNEL_PREFIX, me.principal.userId), (x) => heard.push(x));
    await tellFeed(t.ctx.db);
    const a = run(one, 'run-a');
    await beat(t.ctx, a, undefined);
    await claim(t.ctx, a, 'AUTH-1', undefined, 'c1');
    await quiet(t, 'run-a');
    await runsPass(t.ctx);
    await tellFeed(t.ctx.db);
    await new Promise((r) => setTimeout(r, 100));
    await stop();
    expect(heard).toContain('{"items":true}');
    expect(heard).toContain('{"runs":true}');
  });

  test('the pages say a beating run works now and offer to stop it', async () => {
    const { t, me, one, run } = await seeded();
    const a = run(one, 'run-a');
    await beat(t.ctx, a, undefined);
    await claim(t.ctx, a, 'AUTH-1', undefined, 'c1');
    const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
    const item = await itemPage(t, `/w/${ws}/work/AUTH-1`, me.headers);
    expect(item.side.who.find((r) => r.label === 'Working')?.value).toMatchObject({ kind: 'agent', words: 'vantage on laptop-1 for author, working now' });
    expect(item.stops).toBeDefined();
    const desk = async () => (await pageModel(t, '/inbox', me.headers, 'desk')).view;
    const working = (await desk()).floor.working.find((r) => r.id === 'run-a');
    expect(working).toMatchObject({ live: true, stop: null });
    const stream = await t.app.request('/api/me/events', { headers: me.headers });
    expect(stream.headers.get('content-type')).toBe('text/event-stream');
    await stream.body?.cancel();
    await quiet(t, 'run-a');
    await runsPass(t.ctx);
    const after = await desk();
    const stopped = after.floor.stopped.find((r) => r.id === 'run-a');
    expect(stopped?.stop?.heldUntil).toBeString();
    expect(after.desk.rows.map((r) => r.id)).toContain('check:AUTH-1');
  });

  test('the bridge beats for its session, ends its run as it closes, and tells the session what came back', async () => {
    const { t, me } = await seeded();
    // While the laptop sleeps, its bridge sends no beat.
    let asleep = false;
    const facts = async () => {
      if (asleep) throw new Error('asleep');
      return { repository: 'github.com/example/shop', branch: 'main', uncommitted: 0 };
    };
    const lap = await laptop(t, { url: 'http://hub.test', token: me.token }, { beatEveryMs: 100, run: 'run-lap', facts });
    await new Promise((r) => setTimeout(r, 150));
    expect(await lap.call('vantage_item', { actions: [{ item: 'AUTH-1', claim: true }] })).toContain('while your session beats');
    const seen = async () => (await t.ctx.db.query<{ facts: Record<string, unknown> | null; beats: boolean }>("select facts, beats from runs where id = 'run-lap'"))[0];
    expect(await seen()).toEqual({ facts: { repository: 'github.com/example/shop', branch: 'main', uncommitted: 0 }, beats: true });
    // Asleep: the pass ends its claim; awake, the next beat takes it back, and the session hears so on its next answer.
    asleep = true;
    await new Promise((r) => setTimeout(r, 150));
    await quiet(t, 'run-lap');
    await runsPass(t.ctx);
    expect(await releases(t, 'AUTH-1')).toEqual(['lost']);
    asleep = false;
    await new Promise((r) => setTimeout(r, 250));
    expect((await findItem(t.ctx, me.principal, 'AUTH-1')).item.claim?.run).toBe('run-lap');
    expect(await lap.call('vantage_read', { addresses: ['AUTH-2'] })).toContain('they are yours again: AUTH-1');
    await lap.client.close();
    await lap.endRun();
    expect(await releases(t, 'AUTH-1')).toEqual(['lost', 'exited']);
    expect((await t.ctx.db.query<{ ended: string | null }>("select ended from runs where id = 'run-lap'"))[0]?.ended).toBe('exited');
  });
});
