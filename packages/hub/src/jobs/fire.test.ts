/** Firing installed jobs (ORC-0062): a journal day fires once, item events and schedules pass a plain check first, a budget holds a fire back, and each fire goes straight to the runtime over HTTPS, tried again until it is taken or refused. */
import { describe, expect, test } from 'bun:test';
import { put } from '../tracking/write.ts';
import { seeded, RUNNER } from './fixture.ts';
import { installJob, putJobSettings, switchInstall } from './install-write.ts';
import { check, fireInstall, jobPass, journalSaved, JOB_FIRED, JOURNAL_QUIET_MINUTES, scheduleDue } from './fire.ts';
import { sendFires } from './runner.ts';
import { runNow } from './run-now.ts';
import { pageModel } from '../testing.ts';
import { forgetRuns } from './meter.ts';
import type { Install } from './install.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;

async function withWork() {
  const s = await seeded();
  expect((await s.t.json('/api/v1/workspaces/shop-floor/documents', { method: 'POST', headers: s.ada.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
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
    // Its person's page offers the run only while the job is on.
    expect((await pageModel(t, '/settings/jobs', bob.headers, 'jobs')).view.personal.find((r) => r.id === coach.id)?.runs).toBe(true);
  });

  test('item events in the workspace check after a quiet spell, and the job never fires on history or on its own changes', async () => {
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
    expect((await scheduleDue(t.ctx, org, tidy.id, '2026-12-14T15:00'))[0]!.skipped).toBe("the workspace's jobs are stopped");
  });

  test("a fire past its install's budget or the organization's cap holds back and says why, and goes nowhere", async () => {
    const { t, net, ada, org, fires } = await withWork();
    const tidy = await turnedOn(t.ctx, ada.principal, await installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'tidy-up', budget: { amount: 5, per: '7d' } }));
    net.runs = [[tidy.id, null, 'done', '3.5', new Date().toISOString(), 'r1']];
    expect((await fireInstall(t.ctx, tidy, null, { items: 1, first: 'SW-1' })).held).toBeUndefined();
    forgetRuns();
    net.runs.push([tidy.id, null, 'failed', 2, new Date().toISOString(), 'r2']);
    const held = await fireInstall(t.ctx, tidy, null, { items: 1, first: 'SW-1' });
    expect(held.held).toBe('the job is at its budget of $5.00 per 7d');
    await putJobSettings(t.ctx, ada.principal, { cap: 4 });
    await t.json(`/api/v1/installs/${tidy.id}`, { method: 'PATCH', headers: ada.headers, body: JSON.stringify({ budget: null }) });
    const capped = await fireInstall(t.ctx, { ...tidy, budget: null }, null, { items: 1, first: 'SW-1' });
    expect(capped.held).toBe('the organization is at its cap for jobs this month');
    expect((await fires()).map((f) => f.held)).toEqual([null, 'the job is at its budget of $5.00 per 7d', 'the organization is at its cap for jobs this month']);
    const sent = await sendFires(t.ctx, org);
    expect(sent.sent).toBe(1);
    expect(net.calls.filter((c) => c.url === RUNNER.events)).toHaveLength(1);
    const listed = (await t.json('/api/v1/installs', { headers: ada.headers })).body['installs'] as { meter: { month: number; runs: number }; counts: { fired: number; held: number; holds: { why: string; n: number }[] } }[];
    expect(listed[0]!.meter).toMatchObject({ month: 5.5, runs: 2 });
    expect(listed[0]!.counts).toMatchObject({ fired: 1, held: 2 });
  });

  test("an install's budget counts only the runs in its window, and raising or lowering it moves the hold (VAN-3119)", async () => {
    const { t, net, ada } = await withWork();
    const tidy = await turnedOn(t.ctx, ada.principal, await installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'tidy-up', budget: { amount: 5, per: '7d' } }));
    const daysAgo = (n: number): string => new Date(Date.now() - n * 86_400_000).toISOString();
    net.runs = [[tidy.id, null, 'done', 4, daysAgo(10), 'old'], [tidy.id, null, 'done', 3, daysAgo(1), 'new']];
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

  test("each fire goes straight to the runtime with the hub's bearer; a busy runtime is tried again, a refusal is kept, and the run id never changes", async () => {
    const { t, net, ada, org, fires } = await withWork();
    const tidy = await turnedOn(t.ctx, ada.principal, await installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'tidy-up' }));
    const a = await fireInstall(t.ctx, tidy, null, { items: 1, first: 'SW-1' });
    net.statuses = [{ status: 503, error: 'the job was not taken; send it again' }];
    const first = await sendFires(t.ctx, org);
    expect(first).toMatchObject({ sent: 0, failed: 1 });
    expect((await fires())[0]).toMatchObject({ attempts: 1, sent_at: null, last_error: '503 the job was not taken; send it again' });
    expect((await sendFires(t.ctx, org)).failed).toBe(0);
    net.down = true;
    expect((await sendFires(t.ctx, org, later(1))).failed).toBe(1);
    net.down = false;
    net.statuses = [{ status: 200 }];
    expect((await sendFires(t.ctx, org, later(10))).sent).toBe(1);
    const posts = net.calls.filter((c) => c.url === RUNNER.events);
    expect(posts).toHaveLength(3);
    expect(posts.map((c) => (JSON.parse(c.body!) as { data: { run: string } }).data.run)).toEqual([a.run!, a.run!, a.run!]);
    expect(posts[0]!.headers).toMatchObject({ authorization: 'Bearer runner-secret', 'content-type': 'application/cloudevents+json; charset=utf-8' });
    expect((await fires())[0]).toMatchObject({ attempts: 3, last_error: null });

    await fireInstall(t.ctx, tidy, null, { items: 1, first: 'SW-2' });
    net.statuses = [{ status: 403, error: 'the install is off' }];
    expect((await sendFires(t.ctx, org)).refused).toBe(1);
    expect((await fires())[1]).toMatchObject({ refused: '403 the install is off', sent_at: null });
    expect((await sendFires(t.ctx, org, later(120))).sent).toBe(0);
    expect(net.calls.filter((c) => c.url === RUNNER.events)).toHaveLength(4);
  });
});
