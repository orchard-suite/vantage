/** Firing installed jobs (ORC-0062): a journal day fires once, item events and schedules pass a plain check first, a budget holds a fire back, and each fire waits for the runtime's shared host line, tried again until it is taken or refused. */
import { describe, expect, test } from 'bun:test';
import { link, move, put } from '../tracking/write.ts';
import { goPass } from '../tracking/go-check.ts';
import { workOutAgain } from '../tracking/plan-graph.ts';
import { planLook } from './plan-look.ts';
import type { PlanLookJob } from './plan-queue.ts';
import { jobsWorld, ran, RUNNER } from './fixture.ts';
import { changeInstall, installJob, putJobSettings, switchInstall } from './install-write.ts';
import { check, fireInstall, jobPass, journalSaved, JOB_FIRED, JOURNAL_QUIET_MINUTES, scheduleDue } from './fire.ts';
import { sendFires } from './runner.ts';
import { runNow } from './run-now.ts';
import { forgetRuns } from './meter.ts';
import type { Install } from './install.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;

const BUILT = 'title: Built work\nkind: { prefix: BW, name: Built work, base: agentic-work }\nviews: []\n';

const working = jobsWorld(async (t, { ada }) => {
  expect((await t.json('/api/v1/workspaces/shop-floor/documents', { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
});

async function withWork() {
  const s = await working();
  const fires = () => s.t.ctx.db.query<{ run: string; person: string | null; key: string | null; held: string | null; sent_at: Date | null; refused: string | null; attempts: number; next_at: Date | null; last_error: string | null; event: Record<string, unknown> }>('select run, person, key, held, sent_at, refused, attempts, next_at, last_error, event from job_fires order by at, id');
  const checks = () => s.t.ctx.db.query<{ payload: Record<string, unknown>; run_at: Date }>("select payload, run_at from jobs where kind = 'job-check' and state = 'queued' order by run_at");
  return { ...s, fires, checks, org: s.ada.principal.orgId };
}

/** A workspace job turned on, as it stands after. */
const turnedOn = (ctx: AppContext, p: Principal, i: Install): Promise<Install> => switchInstall(ctx, p, i.id, true);

const later = (minutes: number): Date => new Date(Date.now() + minutes * 60_000);

describe('firing jobs', () => {
  test("a journal day saved fires its person's run once, after a quiet spell, with the event the runtime reads", async () => {
    const { t, ada, bob, org, fires, checks } = await withWork();
    const coach = await installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'goal-coach', people: ['bob@example.com'], guidance: 'Keep it short.' });
    expect(await journalSaved(t.ctx, org, bob.principal.userId, '2026-12-01')).toBe(0);
    await switchInstall(t.ctx, ada.principal, coach.id, true, 'bob@example.com');
    const now = new Date();
    await journalSaved(t.ctx, org, bob.principal.userId, '2026-12-01', now);
    await journalSaved(t.ctx, org, bob.principal.userId, '2026-12-01', new Date(now.getTime() + 60_000));
    const queued = await checks();
    expect(queued).toHaveLength(1);
    expect(new Date(queued[0]!.run_at).getTime()).toBe(now.getTime() + 60_000 + JOURNAL_QUIET_MINUTES * 60_000);
    const fired = await check(t.ctx, queued[0]!.payload, org);
    expect(fired.run).toMatch(new RegExp(`^job-${coach.id}-[0-9a-z]+$`));
    expect(await check(t.ctx, queued[0]!.payload, org)).toEqual({ install: coach.id, person: bob.principal.userId, run: fired.run! });
    const [kept] = await fires();
    expect(kept).toMatchObject({ run: fired.run, person: bob.principal.userId, key: `journal:${coach.id}:${bob.principal.userId}:2026-12-01`, held: null });
    expect(kept!.event).toMatchObject({
      specversion: '1.0',
      type: JOB_FIRED,
      source: 'http://hub.test',
      subject: `installs/${coach.id}`,
      actor: 'system:hub',
      authority: `install:${coach.id}`,
      cause: 'journal:2026-12-01',
      data: { install: coach.id, template: 'goal-coach', workspace: 'shop-floor', mode: 'personal', person: 'bob@example.com', run: fired.run, trigger: { on: 'journal', day: '2026-12-01' }, acts: 'suggest', guidance: 'Keep it short.' },
    });
    await t.ctx.db.query("delete from jobs where kind = 'job-check'");
    await journalSaved(t.ctx, org, bob.principal.userId, '2026-12-01');
    expect(await checks()).toHaveLength(0);
  });

  test('a run asked for by hand fires at once with no schedule and no check: its person for themselves or an admin for them, only while it is on, never from a background run', async () => {
    const { t, ada, bob, fires } = await withWork();
    const coach = await installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'goal-coach', people: ['bob@example.com'] });
    const run = (headers: Record<string, string>, body: Record<string, unknown> = {}) => t.json(`/api/v1/installs/${coach.id}/run`, { method: 'POST', headers, body: JSON.stringify(body) });
    const off = await run(bob.headers);
    expect(off.status).toBe(409);
    expect(JSON.stringify(off.body)).toContain('the job is off for its person');
    await switchInstall(t.ctx, ada.principal, coach.id, true, 'bob@example.com');
    const mine = await run(bob.headers, { ask: 'Only the week of the first.' });
    expect(mine.status).toBe(202);
    expect(mine.body).toMatchObject({ install: coach.id, person: bob.principal.userId });
    const [kept] = await fires();
    expect(kept!.event).toMatchObject({ cause: `hand:${bob.principal.userId}`, data: { person: 'bob@example.com', run: mine.body['run'], trigger: { on: 'hand', ask: 'Only the week of the first.' } } });
    // An admin runs it for the person it serves; it serves nobody else, and a background run asks for none.
    expect((await run(ada.headers, { person: 'bob@example.com' })).status).toBe(202);
    expect((await run(ada.headers)).status).toBe(403);
    await expect(runNow(t.ctx, { ...bob.principal, background: { kind: 'routine', ref: coach.id } }, coach.id, {})).rejects.toThrow('never by a background run');
    expect(await fires()).toHaveLength(2);
  });

  test('item events in the space check after a quiet spell, and the job never fires on history or on its own changes', async () => {
    const { t, ada, bob, org, fires, checks } = await withWork();
    const tidy = await installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'tidy-up', trigger: { on: 'item', events: ['created'], kinds: ['sw'] } });
    await put(t.ctx, bob.principal, { kind: 'SW', title: 'Before it was on', owner: 'me' }, 'w0');
    // The pass reads from the install on, and an install that is off checks nothing.
    expect(await jobPass(t.ctx, org)).toEqual({ read: 1, checks: 0 });
    await switchInstall(t.ctx, ada.principal, tidy.id, true);
    await put(t.ctx, bob.principal, { kind: 'SW', title: 'Sweep the floor', owner: 'me' }, 'w1');
    await put(t.ctx, bob.principal, { kind: 'SW', title: 'Stack the crates', owner: 'me' }, 'w2');
    expect(await jobPass(t.ctx, org)).toEqual({ read: 2, checks: 1 });
    const [queued] = await checks();
    expect(queued!.payload).toEqual({ install: tidy.id, person: null, items: true });
    const fired = await check(t.ctx, queued!.payload, org);
    expect((await fires())[0]!.event).toMatchObject({ data: { mode: 'workspace', trigger: { on: 'item', items: 2 } } });
    expect((await fires())[0]!.event['data']).not.toHaveProperty('person');
    expect(fired.run).toBeDefined();
    expect(await check(t.ctx, queued!.payload, org)).toMatchObject({ skipped: expect.stringContaining('nothing changed') });
    // A trigger that names a shipped kind fires on every kind of the space built on it, whatever the space calls it (VANW-6777).
    await changeInstall(t.ctx, ada.principal, tidy.id, { trigger: { on: 'item', events: ['created'], kinds: ['work-item'] } });
    await put(t.ctx, bob.principal, { kind: 'SW', title: 'Mop the aisle', owner: 'me' }, 'w3');
    expect(await jobPass(t.ctx, org)).toMatchObject({ checks: 1 });
  });

  test('a schedule fires only when something changed since the last run; a clock alone starts nothing', async () => {
    const { t, ada, bob, org } = await withWork();
    const tidy = await installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'tidy-up', trigger: { on: 'schedule', cron: '0 9 * * 1' } });
    expect(await scheduleDue(t.ctx, org, tidy.id, '2026-12-07T15:00')).toEqual([{ install: tidy.id, person: null, skipped: 'the job is off' }]);
    await switchInstall(t.ctx, ada.principal, tidy.id, true);
    expect((await scheduleDue(t.ctx, org, tidy.id, '2026-12-07T15:00'))[0]!.skipped).toContain('nothing changed');
    await put(t.ctx, bob.principal, { kind: 'SW', title: 'Oil the hinges', owner: 'me' }, 'w3');
    const [fired] = await scheduleDue(t.ctx, org, tidy.id, '2026-12-07T15:00');
    expect(fired!.run).toBeDefined();
    expect((await scheduleDue(t.ctx, org, tidy.id, '2026-12-14T15:00'))[0]!.skipped).toContain('nothing changed');
    expect((await t.json('/api/v1/workspaces/shop-floor/jobs', { method: 'PUT', headers: ada.headers, body: JSON.stringify({ stopped: true }) })).status).toBe(200);
    await put(t.ctx, bob.principal, { kind: 'SW', title: 'Mend the gate', owner: 'me' }, 'w4');
    expect((await scheduleDue(t.ctx, org, tidy.id, '2026-12-14T15:00'))[0]!.skipped).toBe("the space's jobs are stopped");
  });

  test("a fire past its install's budget or the organization's cap holds back and says why, and goes nowhere", async () => {
    const { t, ada, org, fires } = await withWork();
    const tidy = await turnedOn(t.ctx, ada.principal, await installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'tidy-up', budget: { amount: 5, per: '7d' } }));
    await ran(t.ctx.db, { install: tidy.id, run: 'r1', state: 'done', cost: 3.5 });
    expect((await fireInstall(t.ctx, tidy, null, { items: 1, first: 'SW-1' })).held).toBeUndefined();
    await ran(t.ctx.db, { install: tidy.id, run: 'r2', state: 'failed', cost: 2 });
    const held = await fireInstall(t.ctx, tidy, null, { items: 1, first: 'SW-1' });
    expect(held.held).toBe('the job is at its budget of $5.00 per 7d');
    await putJobSettings(t.ctx, ada.principal, { cap: 4 });
    await t.json(`/api/v1/installs/${tidy.id}`, { method: 'PATCH', headers: ada.headers, body: JSON.stringify({ budget: null }) });
    const capped = await fireInstall(t.ctx, { ...tidy, budget: null }, null, { items: 1, first: 'SW-1' });
    expect(capped.held).toBe('the organization is at its cap for jobs this month');
    expect((await fires()).filter((f) => !['r1', 'r2'].includes(f.run)).map((f) => f.held)).toEqual([null, 'the job is at its budget of $5.00 per 7d', 'the organization is at its cap for jobs this month']);
    expect(await sendFires(t.ctx, org)).toMatchObject({ sent: 0, failed: 1 });
    const listed = (await t.json('/api/v1/installs', { headers: ada.headers })).body['installs'] as { meter: { month: number; runs: number }; counts: { fired: number; held: number; holds: { why: string; n: number }[] } }[];
    expect(listed[0]!.meter).toMatchObject({ month: 5.5, runs: 2 });
    expect(listed[0]!.counts).toMatchObject({ fired: 3, held: 2 });
  });

  test("an install's budget counts only the runs in its window, and raising or lowering it moves the hold (VAN-3119)", async () => {
    const { t, ada } = await withWork();
    const tidy = await turnedOn(t.ctx, ada.principal, await installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'tidy-up', budget: { amount: 5, per: '7d' } }));
    const daysAgo = (n: number): string => new Date(Date.now() - n * 86_400_000).toISOString();
    await ran(t.ctx.db, { install: tidy.id, run: 'old', state: 'done', cost: 4, at: daysAgo(10) }, { install: tidy.id, run: 'new', state: 'done', cost: 3, at: daysAgo(1) });
    expect((await fireInstall(t.ctx, tidy, null, { items: 1, first: 'SW-1' })).held).toBeUndefined();
    const lowered = (await t.json(`/api/v1/installs/${tidy.id}`, { method: 'PATCH', headers: ada.headers, body: JSON.stringify({ budget: { amount: 3, per: '7d' } }) })).body as unknown as Install;
    forgetRuns();
    expect((await fireInstall(t.ctx, { ...tidy, budget: lowered.budget }, null, { items: 1, first: 'SW-1' })).held).toBe('the job is at its budget of $3.00 per 7d');
    const wider = { amount: 5, per: '14d' };
    expect((await fireInstall(t.ctx, { ...tidy, budget: wider }, null, { items: 1, first: 'SW-1' })).held).toBe('the job is at its budget of $5.00 per 14d');
    const raised = { amount: 100, per: '14d' };
    await t.json(`/api/v1/installs/${tidy.id}`, { method: 'PATCH', headers: ada.headers, body: JSON.stringify({ budget: raised }) });
    expect((await fireInstall(t.ctx, { ...tidy, budget: raised }, null, { items: 1, first: 'SW-1' })).held).toBeUndefined();
    const listed = (await t.json('/api/v1/installs', { headers: ada.headers })).body['installs'] as { budget: unknown; spent: number }[];
    expect(listed[0]).toMatchObject({ budget: raised, spent: 7 });
  });

  test('a fire made while the shared host line is down waits for it, never goes anywhere else, and keeps its run id', async () => {
    const { t, net, ada, org, fires } = await withWork();
    const tidy = await turnedOn(t.ctx, ada.principal, await installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'tidy-up' }));
    const a = await fireInstall(t.ctx, tidy, null, { items: 1, first: 'SW-1' });
    expect(await sendFires(t.ctx, org)).toMatchObject({ sent: 0, failed: 1 });
    expect((await fires())[0]).toMatchObject({ run: a.run, attempts: 1, sent_at: null, refused: null, last_error: "the runtime's shared host line is down" });
    expect((await sendFires(t.ctx, org)).failed).toBe(0);
    expect((await sendFires(t.ctx, org, later(10))).failed).toBe(1);
    expect((await fires())[0]).toMatchObject({ run: a.run, attempts: 2, sent_at: null });
    // Back up, on a runtime older than the list of agents: an admin installed the job, so it runs.
    await t.ctx.db.query('insert into sprout_shared_hosts (org_id, seen_at) values ($1, now())', [org]);
    await t.ctx.db.query('delete from agent_templates');
    expect(await sendFires(t.ctx, org, later(60))).toMatchObject({ sent: 1, refused: 0 });
    expect(net.calls.filter((c) => c.url === RUNNER.events)).toEqual([]);
  });
  test('a draft plan that gains work fires its planner once for that set of work, and a running plan that stops moving once for that standstill', async () => {
    const { t, ada, bob, org, fires } = await withWork();
    const p = ada.principal;
    expect((await t.json('/api/v1/workspaces/shop-floor/documents', { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: BUILT }) })).status).toBe(201);
    const planner = await turnedOn(t.ctx, p, await installJob(t.ctx, p, { workspace: 'shop-floor', template: 'tidy-up', trigger: { on: 'plan' } }));
    const plan = (await put(t.ctx, p, { kind: 'shop-floor/plans', title: 'Sprint 1' }, 'plan')).key;
    const made = async (title: string, by = p): Promise<string> => (await put(t.ctx, by, { kind: 'BW', title, owner: 'me' }, `bw-${title}`)).key;
    const [api, page] = [await made('Build the cart API'), await made('Show the cart')];
    const outside = await made('Pick the cart store', bob.principal);
    for (const k of [api, page]) await put(t.ctx, p, { item: k, plan }, `in-${k}`);
    await goPass(t.ctx, org);
    const looks = async (): Promise<PlanLookJob[]> => (await t.ctx.db.query<{ payload: PlanLookJob }>("select payload from jobs where kind = 'job-plan' and state = 'queued' order by created_at")).map((r) => r.payload);
    const planned = async (): Promise<unknown[]> => (await fires()).filter((f) => f.key?.startsWith('plan:')).map((f) => (f.event as { data: { trigger: unknown } }).data.trigger);
    const [draft, ...more] = await looks();
    expect([draft?.look, more]).toEqual(['waits', []]);
    const first = await planLook(t.ctx, org, draft!);
    expect(first.map((f) => f.install)).toEqual([planner.id]);
    // The same set of work is never handed to a run twice.
    expect((await planLook(t.ctx, org, draft!))[0]?.run).toBe(first[0]!.run!);
    expect(await planned()).toEqual([{ on: 'plan', plan, look: 'waits', items: 2, read: `?plan: ${plan}` }]);
    // Every open item waits, on work outside the plan that nobody moves: the running plan stopped.
    await link(t.ctx, p, api, { rel: 'waits-on', target: outside }, 'w1');
    await link(t.ctx, p, page, { rel: 'waits-on', target: api }, 'w2');
    await move(t.ctx, p, plan, { to: 'running' }, 'run');
    await goPass(t.ctx, org);
    await goPass(t.ctx, org);
    const stopped = (await looks()).find((l) => l.look === 'stalled');
    expect(stopped?.shape).toMatch(/^[0-9a-f]{16}$/);
    await planLook(t.ctx, org, stopped!);
    await planLook(t.ctx, org, stopped!);
    expect(await planned()).toEqual([{ on: 'plan', plan, look: 'waits', items: 2, read: `?plan: ${plan}` }, { on: 'plan', plan, look: 'stalled', items: 2, read: `?plan: ${plan}` }]);
    // A person's Work it out again has it read once more, whatever was read before.
    expect((await workOutAgain(t.ctx, p, plan, 'again-1')).line).toContain('the planner job reads it now');
    await planLook(t.ctx, org, (await looks()).find((l) => l.again)!);
    expect((await planned()).map((x) => (x as { look: string }).look)).toEqual(['waits', 'stalled', 'waits']);
  });
});
