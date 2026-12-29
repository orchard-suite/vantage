/** A person's finished turns fire their journal job once a conversation goes quiet, one run for each burst, and the job settles what it read (JNL-5002). */
import { describe, expect, test } from 'bun:test';
import { seeded } from './fixture.ts';
import { installJob, switchInstall } from './install-write.ts';
import { check, TURNS_MOST_MINUTES, TURNS_QUIET_MINUTES, turnsSaved } from './fire.ts';
import { TURN_CHARS, wordsOf } from '../journal/turns.ts';

const turn = (ended: string, prompt = 'Why do the hooks fire?', started = new Date(Date.parse(ended) - 30_000).toISOString(), messages = ['The hook misreads wake-ups.', 'Fixed.']) => ({ source: 'laptop', conversation: 'session-1', machine: 'laptop-1', startedAt: started, endedAt: ended, prompt, messages });

async function withTurns() {
  const s = await seeded();
  const org = s.ada.principal.orgId;
  const job = await installJob(s.t.ctx, s.ada.principal, { workspace: 'shop-floor', template: 'goal-coach', people: ['bob@example.com'], trigger: { on: 'turns' } });
  await switchInstall(s.t.ctx, s.ada.principal, job.id, true, 'bob@example.com');
  const send = (body: unknown) => s.t.json('/api/v1/journal/turns', { method: 'POST', headers: s.bob.headers, body: JSON.stringify(body) });
  const writers = (on: boolean) => s.t.ctx.db.query("update workspaces set settings = settings || jsonb_build_object('journalBackgroundWriters', $2::text) where owner_user_id = $1 and kind = 'personal'", [s.bob.principal.userId, on ? 'on' : 'off']);
  await writers(true);
  const checks = () => s.t.ctx.db.query<{ payload: Record<string, unknown>; run_at: Date }>("select payload, run_at from jobs where kind = 'job-check' and state = 'queued' order by run_at");
  return { ...s, org, job, send, checks, writers };
}

describe('journal turns', () => {
  test('a burst of turns fires the journal job once, after the last turn goes quiet', async () => {
    const { t, org, job, bob, send, checks, writers } = await withTurns();
    const before = Date.now();
    expect((await send(turn('2026-12-09T15:01:00.000Z'))).body).toMatchObject({ kept: true, jobs: 1 });
    expect((await send(turn('2026-12-09T15:03:00.000Z'))).body).toMatchObject({ kept: true, jobs: 1 });
    // The same turn sent twice is one.
    expect((await send(turn('2026-12-09T15:03:00.000Z'))).body).toMatchObject({ kept: false, jobs: 0 });
    const queued = await checks();
    expect(queued).toHaveLength(1);
    expect(new Date(queued[0]!.run_at).getTime()).toBeGreaterThanOrEqual(before + TURNS_QUIET_MINUTES * 60_000);
    // Its writes would be refused while background writers are off, so it does not run.
    await writers(false);
    expect(await check(t.ctx, queued[0]!.payload, org)).toMatchObject({ skipped: 'background writers are off for the journal' });
    await writers(true);
    const fired = await check(t.ctx, queued[0]!.payload, org);
    expect(fired.run).toMatch(new RegExp(`^job-${job.id}-`));
    // A check that finds the same waiting turns again is that fire.
    expect((await check(t.ctx, queued[0]!.payload, org)).run).toBe(fired.run);
    const [kept] = await t.ctx.db.query<{ event: { data: { trigger: Record<string, unknown> } } }>('select event from job_fires');
    expect(kept!.event.data.trigger).toEqual({ on: 'turns', waiting: 2 });
    const read = await t.json('/api/v1/journal/turns', { headers: bob.headers });
    expect(read.body).toMatchObject({ more: 0, turns: [{ source: 'laptop', conversation: 'session-1', day: expect.any(String), words: expect.stringContaining('Person: Why do the hooks fire?') }, {}] });
  });

  test('turns that never go quiet still fire the job once the oldest has waited its most', async () => {
    const { t, org, bob, send, checks } = await withTurns();
    await send(turn('2026-12-09T15:01:00.000Z'));
    const [oldest] = await t.ctx.db.query<{ at: Date }>("select min(received_at) as at from journal_turns where state = 'waiting'");
    const at = new Date(oldest!.at).getTime();
    const most = at + TURNS_MOST_MINUTES * 60_000;
    // A turn every few minutes, past the oldest's most: the check stops at the most.
    for (const minutes of [4, 8, 28, 40]) await turnsSaved(t.ctx, org, bob.principal.userId, new Date(at + minutes * 60_000));
    const queued = await checks();
    expect(queued).toHaveLength(1);
    expect(new Date(queued[0]!.run_at).getTime()).toBe(most);
  });

  test('turns that waited before the job was on, or before its writes were let, fire it once it can run', async () => {
    const s = await seeded();
    const job = await installJob(s.t.ctx, s.ada.principal, { workspace: 'shop-floor', template: 'goal-coach', people: ['bob@example.com'], trigger: { on: 'turns' } });
    const send = (body: unknown) => s.t.json('/api/v1/journal/turns', { method: 'POST', headers: s.bob.headers, body: JSON.stringify(body) });
    const checks = () => s.t.ctx.db.query<{ payload: Record<string, unknown> }>("select payload from jobs where kind = 'job-check' and state = 'queued'");
    // Off: the turn is kept, and nothing fires.
    expect((await send(turn('2026-12-09T15:01:00.000Z'))).body).toMatchObject({ kept: true, jobs: 0 });
    expect(await checks()).toHaveLength(0);
    // Turned on, it takes up the turn already waiting.
    await switchInstall(s.t.ctx, s.ada.principal, job.id, true, 'bob@example.com');
    expect((await checks()).map((c) => c.payload)).toEqual([{ install: job.id, person: s.bob.principal.userId, turns: true }]);
    // A check that found background writers off has run; letting them write fires it again.
    await s.t.ctx.db.query("delete from jobs where kind = 'job-check'");
    const [mine] = await s.t.ctx.db.query<{ slug: string }>("select slug from workspaces where owner_user_id = $1 and kind = 'personal'", [s.bob.principal.userId]);
    const let_ = (on: 'on' | 'off') => s.t.json(`/api/v1/workspaces/${mine!.slug}`, { method: 'PATCH', headers: s.bob.headers, body: JSON.stringify({ settings: { journalBackgroundWriters: on } }) });
    expect((await let_('off')).status).toBe(200);
    expect(await checks()).toHaveLength(0);
    expect((await let_('on')).status).toBe(200);
    expect(await checks()).toHaveLength(1);
  });

  test('the job settles what it read: written, or passed with a reason; the counts follow', async () => {
    const { t, org, bob, send } = await withTurns();
    await send(turn('2026-12-09T15:01:00.000Z'));
    await send(turn('2026-12-09T15:02:00.000Z', 'say ok'));
    const turns = (await t.json('/api/v1/journal/turns', { headers: bob.headers })).body.turns as { id: string }[];
    const settle = (body: unknown) => t.json('/api/v1/journal/turns/settle', { method: 'POST', headers: bob.headers, body: JSON.stringify(body) });
    expect((await settle({ turns: [turns[1]!.id], state: 'passed' })).status).toBe(400);
    expect((await settle({ turns: [turns[0]!.id], state: 'written' })).body).toEqual({ settled: 1 });
    expect((await settle({ turns: [turns[1]!.id], state: 'passed', reason: 'a check-in, nothing new' })).body).toEqual({ settled: 1 });
    expect((await settle({ turns: [turns[1]!.id], state: 'written' })).body).toEqual({ settled: 0 });
    expect((await t.json('/api/v1/journal/turns', { headers: bob.headers })).body.turns).toEqual([]);
    const counts = (await t.json('/api/v1/journal/turns/counts?since=2026-01-01T00:00:00Z', { headers: bob.headers })).body;
    expect(counts).toMatchObject({ bySource: { laptop: { received: 2, waiting: 0, written: 1, passed: 1 } }, oldestWaiting: null });
    expect((counts as { lagSeconds: { p50: number } }).lagSeconds.p50).toBeGreaterThan(0);
    // No waiting turn, no fire.
    expect(await check(t.ctx, { install: (await t.ctx.db.query<{ id: string }>('select id from job_installs'))[0]!.id, person: bob.principal.userId, turns: true }, org)).toMatchObject({ skipped: 'no turn waits for the journal' });
  });

  test('a turn sent again as it goes on takes its newer words and waits again, even once settled', async () => {
    const { t, bob, send } = await withTurns();
    const started = '2026-12-09T16:00:00.000Z';
    const first = (await send(turn('2026-12-09T16:01:00.000Z', 'Run the evals', started, ['Started the evals; waiting on them.']))).body as { id: string };
    expect((await send(turn('2026-12-09T16:01:00.000Z', 'Run the evals', started, ['Started the evals; waiting on them.']))).body).toMatchObject({ kept: false });
    await t.json('/api/v1/journal/turns/settle', { method: 'POST', headers: bob.headers, body: JSON.stringify({ turns: [first.id], state: 'passed', reason: 'only a start' }) });
    expect((await send(turn('2026-12-09T16:20:00.000Z', 'Run the evals', started, ['Started the evals; waiting on them.', 'All 12 pass.']))).body).toMatchObject({ id: first.id, kept: true, jobs: 1 });
    const read = (await t.json('/api/v1/journal/turns', { headers: bob.headers })).body as { turns: { id: string; words: string; endedAt: string }[] };
    expect(read.turns).toEqual([expect.objectContaining({ id: first.id, endedAt: '2026-12-09T16:20:00.000Z', words: expect.stringContaining('All 12 pass.') })]);
    // Sent again on purpose, a settled turn whose words were cleared is read again from them.
    await t.json('/api/v1/journal/turns/settle', { method: 'POST', headers: bob.headers, body: JSON.stringify({ turns: [first.id], state: 'written' }) });
    await t.ctx.db.query('update journal_turns set words = null');
    const whole = turn('2026-12-09T16:20:00.000Z', 'Run the evals', started, ['All 12 pass.']);
    expect((await send(whole)).body).toMatchObject({ kept: false });
    expect((await send({ ...whole, again: true })).body).toMatchObject({ id: first.id, kept: true, jobs: 0 });
    // It waits for the run that names its day, so the turns of the day at hand never wait behind it.
    const waits = async (q = '') => ((await t.json(`/api/v1/journal/turns${q}`, { headers: bob.headers })).body as { turns: { id: string; day: string }[] }).turns;
    expect(await waits()).toEqual([]);
    const [day] = (await waits('?day=2026-12-09')).map((x) => x.day);
    expect(day).toBe('2026-12-09');
    expect(await waits('?day=2026-12-10')).toEqual([]);
  });

  test('a turn whose agent still works in the background never fires the job on its own quiet, only at the most', async () => {
    const { send, checks } = await withTurns();
    const before = Date.now();
    await send({ ...turn('2026-12-09T15:01:00.000Z'), open: true });
    expect(new Date((await checks())[0]!.run_at).getTime()).toBeGreaterThanOrEqual(before + TURNS_MOST_MINUTES * 60_000);
    // A turn that ended beside it brings the check forward again.
    await send(turn('2026-12-09T15:02:00.000Z'));
    expect(new Date((await checks())[0]!.run_at).getTime()).toBeLessThan(before + TURNS_MOST_MINUTES * 60_000);
  });

  test("a turn keeps what the person wrote and answered apart from the agent's words and the hub's own, and a long one keeps how it came out", () => {
    expect(wordsOf({ prompt: ' hi ', messages: ['one', ' ', { person: 'Keep: yes' }, 'two'] })).toBe('Person: hi\n\nAgent: one\n\nPerson, answering a question: Keep: yes\n\nAgent: two');
    expect(wordsOf({ prompt: 'Vantage: SHOP-1 was answered.', messages: ['Done.'] })).toStartWith('Vantage, not the person: ');
    const long = wordsOf({ prompt: 'x'.repeat(TURN_CHARS + 10), messages: ['It held.'] });
    expect(long).toContain('characters from the middle]');
    expect(long).toEndWith('Agent: It held.');
  });

  test('a turns trigger starts only a personal job', async () => {
    const { t, ada } = await seeded();
    await expect(installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'triage', trigger: { on: 'turns' } })).rejects.toThrow(/personal job/);
  });
});
