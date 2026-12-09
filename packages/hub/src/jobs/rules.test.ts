/** Job templates by kind of space (VAN-3112): where a template fits, installs into every workspace of a kind, the values each person picks, and a briefing that runs at the times picked. */
import { describe, expect, test } from 'bun:test';
import { seeded } from './fixture.ts';
import type { HttpError } from '../http.ts';
import { checkValues, fitsOf, optionsOf, templateFits, timesOf } from './fit.ts';
import { installJob, setValues } from './install-write.ts';
import { liveInstalls } from './install.ts';
import { applyRules, makeRule, removeRule } from './rules.ts';
import { dueFor, scheduleDue } from './fire.ts';
import { cronMatches, minuteKey } from '../worker/cron.ts';

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);
const TIMES = 'times: morning 07:00, afternoon 13:00, end of day 17:00';

/** The instant on 2026-12-02 when the estate's clock reads a time. */
const when = (cron: string): Date => {
  for (let m = 0; m < 48 * 60; m++) {
    const at = new Date(Date.UTC(2026, 11, 2, 0, m));
    if (cronMatches(cron, at)) return at;
  }
  throw new Error(`no minute for ${cron}`);
};

describe('job templates by kind of space', () => {
  test("a template's catalog fields read as kinds of space, settings, and choices", () => {
    expect(fitsOf('personal; Program:SHOP, nonsense here')).toEqual(['personal', 'program:SHOP']);
    const tree = { parents: new Map<string, string | null>([['team:floor', 'program:shop'], ['program:shop', 'dept:retail'], ['dept:retail', null], ['finance', null]]), kinds: new Map([['team:floor', 'team'], ['program:shop', 'Program'], ['dept:retail', 'department'], ['finance', 'department']]) };
    expect(templateFits(fitsOf('program'), { kind: 'team', slug: 'shop', program: 'SHOP', scope: null }, tree)).toBe(true);
    expect(templateFits(fitsOf('program'), { kind: 'team', slug: 'shop', program: null, scope: null }, tree)).toBe(false);
    expect(templateFits(fitsOf('scope:finance'), { kind: 'team', slug: 'books', program: null, scope: 'finance' }, tree)).toBe(true);
    expect(templateFits([], { kind: 'personal', slug: 'me', program: null, scope: null }, tree)).toBe(true);
    // A workspace a program scope owns, or one under it, is that program's, by the scope's whole id or its key.
    const owned = { kind: 'team' as const, slug: 'shop', program: null, scope: 'program:shop' };
    const under = { kind: 'team' as const, slug: 'floor', program: null, scope: 'team:floor' };
    const beside = { kind: 'team' as const, slug: 'retail', program: null, scope: 'dept:retail' };
    expect([owned, under, beside].map((w) => templateFits(fitsOf('program'), w, tree))).toEqual([true, true, false]);
    expect([owned, under, beside].map((w) => templateFits(fitsOf('program:shop'), w, tree))).toEqual([true, true, false]);
    expect(templateFits(fitsOf('program:SHOP'), { kind: 'team', slug: 'web', program: 'program:shop', scope: 'dept:retail' }, tree)).toBe(true);
    expect(templateFits(fitsOf('program:other'), owned, tree)).toBe(false);
    expect(templateFits(fitsOf('scope:floor'), under, tree)).toBe(true);
    expect(templateFits(fitsOf('scope:shop'), under, tree)).toBe(false);
    const options = optionsOf(`${TIMES}; tone: short, full`);
    expect(options).toEqual([
      { name: 'times', choices: [{ name: 'morning', at: '07:00' }, { name: 'afternoon', at: '13:00' }, { name: 'end of day', at: '17:00' }] },
      { name: 'tone', choices: [{ name: 'short' }, { name: 'full' }] },
    ]);
    expect(timesOf(options, undefined)).toEqual(['07:00']);
    expect(timesOf(options, { times: ['afternoon', 'end of day'] })).toEqual(['13:00', '17:00']);
    expect(checkValues(options, { times: ['noon'] })).toContain('no choice noon');
    expect(checkValues(options, { times: [] })).toContain('at least one');
    expect(checkValues(options, { color: ['red'] })).toContain('no setting color');
  });

  test('a template goes only where it fits, a rule installs it into every workspace of its kind, now and later, and taking the rule away takes those installs', async () => {
    const { t, ada, bob } = await seeded();
    expect((await refusal(installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'day-brief', people: ['bob@example.com'] }))).message).toContain('fits personal');
    expect((await refusal(makeRule(t.ctx, bob.principal, { template: 'day-brief', fit: 'personal' }))).status).toBe(403);
    expect((await refusal(makeRule(t.ctx, ada.principal, { template: 'day-brief', fit: 'team' }))).message).toContain('fits personal, not team');
    const { rule, applied } = await makeRule(t.ctx, ada.principal, { template: 'day-brief', fit: 'personal' });
    const personal = await t.ctx.db.query<{ id: string }>("select id from workspaces where kind = 'personal' and disabled_at is null");
    expect(applied.filter((a) => a.install)).toHaveLength(personal.length);
    const bobs = (await liveInstalls(t.ctx.db, ada.principal.orgId)).find((i) => i.template === 'day-brief' && i.people.some((x) => x.user === bob.principal.userId))!;
    expect(bobs).toMatchObject({ rule: rule.id, mode: 'personal', trigger: { on: 'times', each: true }, people: [{ user: bob.principal.userId, on: false }] });
    expect((await refusal(makeRule(t.ctx, ada.principal, { template: 'day-brief', fit: 'personal' }))).status).toBe(409);

    // A person who signs in later has a personal workspace, and the rule's queued job installs it there.
    const dee = await t.bearer('dee');
    const queued = await t.ctx.db.query<{ payload: { workspace: string } }>("select payload from jobs where kind = 'job-rules'");
    expect(queued.length).toBeGreaterThan(0);
    const deeSpace = (await t.ctx.db.query<{ id: string }>("select id from workspaces where kind = 'personal' and owner_user_id = $1", [dee.principal.userId]))[0]!.id;
    expect(queued.some((q) => q.payload.workspace === deeSpace)).toBe(true);
    expect((await applyRules(t.ctx, ada.principal.orgId, deeSpace))[0]).toMatchObject({ install: expect.any(String) });

    expect((await removeRule(t.ctx, ada.principal, rule.id)).removed).toBe(personal.length + 1);
    expect((await liveInstalls(t.ctx.db, ada.principal.orgId)).filter((i) => i.template === 'day-brief')).toHaveLength(0);
  });

  test("a rule carries what fires its installs, into each workspace now and later, and refuses a trigger its template cannot take", async () => {
    const { t, ada } = await seeded();
    expect((await refusal(makeRule(t.ctx, ada.principal, { template: 'goal-coach', fit: 'personal', trigger: { on: 'showcase' } }))).message).toContain('only a workspace job');
    expect((await refusal(makeRule(t.ctx, ada.principal, { template: 'day-brief', fit: 'personal', trigger: { on: 'journal' } }))).message).toContain('takes no trigger');
    expect(await t.ctx.db.query('select 1 from job_rules')).toHaveLength(0);

    const { rule, applied } = await makeRule(t.ctx, ada.principal, { template: 'tidy-up', fit: 'team', trigger: { on: 'showcase' }, budget: { amount: 40, per: '7d' } });
    expect(applied.some((a) => a.workspace === 'shop-floor' && a.install)).toBe(true);
    const made = await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Back office', slug: 'back-office' }) });
    expect(made.status).toBe(201);
    const later = (await t.ctx.db.query<{ id: string }>("select id from workspaces where slug = 'back-office'"))[0]!.id;
    await applyRules(t.ctx, ada.principal.orgId, later);
    const installs = (await liveInstalls(t.ctx.db, ada.principal.orgId)).filter((i) => i.rule === rule.id);
    expect(installs.map((i) => i.workspaceId)).toContain(later);
    for (const i of installs) expect(i).toMatchObject({ trigger: { on: 'showcase' }, budget: { amount: 40, per: '7d' } });
  });

  test('each person picks when their briefing runs, and it fires at each time they picked', async () => {
    const { t, ada, bob, cy, net } = await seeded();
    await makeRule(t.ctx, ada.principal, { template: 'day-brief', fit: 'personal' });
    const mine = (await liveInstalls(t.ctx.db, ada.principal.orgId)).find((i) => i.template === 'day-brief' && i.people.some((x) => x.user === bob.principal.userId))!;
    expect((await refusal(setValues(t.ctx, bob.principal, mine.id, { times: ['noon'] }))).message).toContain('no choice noon');
    expect((await refusal(setValues(t.ctx, cy.principal, mine.id, { times: ['afternoon'] }, 'bob@example.com'))).status).toBeGreaterThanOrEqual(403);
    const put = await t.json(`/api/v1/installs/${mine.id}/values`, { method: 'PUT', headers: bob.headers, body: JSON.stringify({ values: { times: ['afternoon', 'end of day'] } }) });
    expect(put.status).toBe(200);
    expect((put.body['people'] as { values: unknown }[])[0]!.values).toEqual({ times: ['afternoon', 'end of day'] });

    const afternoon = when('0 13 * * *');
    // Off, it is due for no one; on, at the times picked and not at the others.
    expect(dueFor((await liveInstalls(t.ctx.db, ada.principal.orgId)).find((i) => i.id === mine.id)!, afternoon)).toEqual([]);
    await t.json(`/api/v1/installs/${mine.id}/switch`, { method: 'POST', headers: bob.headers, body: JSON.stringify({ on: true }) });
    const on = (await liveInstalls(t.ctx.db, ada.principal.orgId)).find((i) => i.id === mine.id)!;
    expect(dueFor(on, afternoon)).toEqual([bob.principal.userId]);
    expect(dueFor(on, when('0 7 * * *'))).toEqual([]);

    // A briefing runs at each time picked, with no change needed, and tells the runtime what its person picked.
    const fired = await scheduleDue(t.ctx, ada.principal.orgId, mine.id, minuteKey(afternoon));
    expect(fired).toMatchObject([{ person: bob.principal.userId, run: expect.any(String) }]);
    const event = (await t.ctx.db.query<{ event: { data: Record<string, unknown> } }>('select event from job_fires where install_id = $1', [mine.id]))[0]!.event;
    expect(event.data).toMatchObject({ template: 'day-brief', trigger: { on: 'times' }, settings: { times: ['afternoon', 'end of day'] } });
    expect(await scheduleDue(t.ctx, ada.principal.orgId, mine.id, minuteKey(afternoon))).toMatchObject([{ run: fired[0]!.run }]);
    expect(net.calls.length).toBeGreaterThan(0);
  });
});
