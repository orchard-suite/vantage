/** Job templates by kind of space (VAN-3112): where a template fits, installs into every workspace of a kind, the values each person picks, and a briefing that runs at the times picked. */
import { describe, expect, test } from 'bun:test';
import { seeded } from './fixture.ts';
import type { HttpError } from '../http.ts';
import { checkValues, fitsOf, optionsOf, periodsOf, templateFits, timesOf } from './fit.ts';
import { installJob, putJobSettings, setValues, switchInstall } from './install-write.ts';
import { liveInstalls } from './install.ts';
import { applyRules, makeRule, removeRule } from './rules.ts';
import { dueFor, fireInstall, scheduleDue } from './fire.ts';
import { cronMatches, minuteKey } from '../worker/cron.ts';
import { followTemplates, releaseWaiting } from './after.ts';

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

  test('a template goes only where it fits, a rule installs it into every space of its kind, now and later, and taking the rule away takes those installs', async () => {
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

  test("a rule carries what fires its installs, into each space now and later, and refuses a trigger its template cannot take", async () => {
    const { t, ada } = await seeded();
    expect((await refusal(makeRule(t.ctx, ada.principal, { template: 'goal-coach', fit: 'personal', trigger: { on: 'showcase' } }))).message).toContain('only a space job');
    expect((await refusal(makeRule(t.ctx, ada.principal, { template: 'day-brief', fit: 'personal', trigger: { on: 'journal' } }))).message).toContain('takes no trigger');
    expect(await t.ctx.db.query('select 1 from job_rules')).toHaveLength(0);

    // A rule that says on turns each space job on as its maker, so a space made later runs it with nobody switching it (VANW-6777).
    const { rule, applied } = await makeRule(t.ctx, ada.principal, { template: 'tidy-up', fit: 'team', trigger: { on: 'showcase' }, budget: { amount: 40, per: '7d' }, on: true });
    expect(applied.some((a) => a.workspace === 'shop-floor' && a.install)).toBe(true);
    const made = await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Back office', slug: 'back-office' }) });
    expect(made.status).toBe(201);
    const later = (await t.ctx.db.query<{ id: string }>("select id from workspaces where slug = 'back-office'"))[0]!.id;
    await applyRules(t.ctx, ada.principal.orgId, later);
    const installs = (await liveInstalls(t.ctx.db, ada.principal.orgId)).filter((i) => i.rule === rule.id);
    expect(installs.map((i) => i.workspaceId)).toContain(later);
    for (const i of installs) expect(i).toMatchObject({ trigger: { on: 'showcase' }, budget: { amount: 40, per: '7d' }, onBy: ada.principal.userId });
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
    expect(dueFor((await liveInstalls(t.ctx.db, ada.principal.orgId)).find((i) => i.id === mine.id)!, afternoon, true)).toEqual([]);
    await t.json(`/api/v1/installs/${mine.id}/switch`, { method: 'POST', headers: bob.headers, body: JSON.stringify({ on: true }) });
    const on = (await liveInstalls(t.ctx.db, ada.principal.orgId)).find((i) => i.id === mine.id)!;
    expect(dueFor(on, afternoon, true)).toEqual([bob.principal.userId]);
    expect(dueFor(on, when('0 7 * * *'), true)).toEqual([]);
    // A weekend runs no briefing: the organization expects no hours on Saturday, so a time picked does not come due there.
    expect(await scheduleDue(t.ctx, ada.principal.orgId, mine.id, minuteKey(new Date(afternoon.getTime() + 3 * 86_400_000)))).toEqual([]);

    // A briefing runs at each time picked, with no change needed, and tells the runtime what its person picked.
    const fired = await scheduleDue(t.ctx, ada.principal.orgId, mine.id, minuteKey(afternoon));
    expect(fired).toMatchObject([{ person: bob.principal.userId, run: expect.any(String) }]);
    const event = (await t.ctx.db.query<{ event: { data: Record<string, unknown> } }>('select event from job_fires where install_id = $1', [mine.id]))[0]!.event;
    expect(event.data).toMatchObject({ template: 'day-brief', trigger: { on: 'times' }, settings: { times: ['afternoon', 'end of day'] } });
    expect(await scheduleDue(t.ctx, ada.principal.orgId, mine.id, minuteKey(afternoon))).toMatchObject([{ run: fired[0]!.run }]);
    expect(net.calls.length).toBeGreaterThan(0);
  });

  test("a briefing waits for its person's triage run at the time of the same name, goes when that run ends, and goes on the clock when there is none", async () => {
    const { t, ada, bob, net } = await seeded();
    const sorter = { blueprint: 'agent_template', key: 'sorter', title: 'Sorter', fields: { version: 1, owner: 'lead@example.com', runs: 'personal', tools: 'journal: machine', model: 'claude-model', tested: 'passed', fits: 'personal', settings: 'times: morning 07:00, afternoon 13:00, end of day 16:30; cleanup: sort, archive', work: 'each' } };
    net.templates = [...net.templates.map((x) => ((x as { key: string }).key === 'day-brief' ? { ...(x as object), fields: { ...(x as { fields: object }).fields, after: 'sorter' } } : x)), sorter];
    await makeRule(t.ctx, ada.principal, { template: 'day-brief', fit: 'personal' });
    await makeRule(t.ctx, ada.principal, { template: 'sorter', fit: 'personal' });
    const mine = async (name: string) => (await liveInstalls(t.ctx.db, ada.principal.orgId)).find((i) => i.template === name && i.people.some((x) => x.user === bob.principal.userId))!;
    const brief = await mine('day-brief');
    const sort = await mine('sorter');
    expect(brief.after).toBe('sorter');
    for (const i of [brief, sort]) await switchInstall(t.ctx, bob.principal, i.id, true);
    await setValues(t.ctx, bob.principal, brief.id, { times: ['afternoon', 'end of day'] });
    // One pick leaves the others as they were.
    await setValues(t.ctx, bob.principal, sort.id, { cleanup: ['archive'] });
    await setValues(t.ctx, bob.principal, sort.id, { times: ['afternoon'] });
    expect((await mine('sorter')).people[0]!.values).toEqual({ cleanup: ['archive'], times: ['afternoon'] });

    const afternoon = when('0 13 * * *');
    const fire = async (install: string) => (await t.ctx.db.query<{ held: string | null; waits_on: string | null; told_at: Date | null; sent_at: Date | null }>('select held, waits_on, told_at, sent_at from job_fires where install_id = $1 order by at desc', [install]))[0]!;
    // The briefing's minute came first: it waits, and the sorter run not yet come is no reason to go while it may still come.
    await scheduleDue(t.ctx, ada.principal.orgId, brief.id, minuteKey(afternoon));
    expect(await fire(brief.id)).toMatchObject({ held: expect.stringContaining('after its sorter run ends'), waits_on: expect.stringContaining(`times:${sort.id}:`), sent_at: null });
    expect(await releaseWaiting(t.ctx, ada.principal.orgId, new Date(afternoon.getTime() + 60_000))).toBe(0);
    await scheduleDue(t.ctx, ada.principal.orgId, sort.id, minuteKey(afternoon));
    expect((await fire(brief.id)).waits_on).toBe((await t.ctx.db.query<{ key: string }>('select key from job_fires where install_id = $1', [sort.id]))[0]!.key);
    expect(await releaseWaiting(t.ctx, ada.principal.orgId, new Date(afternoon.getTime() + 60_000))).toBe(0);
    await t.ctx.db.query('update job_fires set told_at = now() where install_id = $1', [sort.id]);
    expect(await releaseWaiting(t.ctx, ada.principal.orgId, new Date(afternoon.getTime() + 600_000))).toBe(1);
    expect(await fire(brief.id)).toMatchObject({ held: null, waits_on: null });
    expect(await t.ctx.db.query("select 1 from jobs where kind = 'job-send'")).not.toHaveLength(0);

    // At end of day Bob runs no sorter, so the briefing goes on the clock.
    await scheduleDue(t.ctx, ada.principal.orgId, brief.id, minuteKey(when('0 17 * * *')));
    expect(await fire(brief.id)).toMatchObject({ held: null, waits_on: null });

    // A new version of a template moves every install made before it.
    net.templates = net.templates.map((x) => ((x as { key: string }).key === 'day-brief' ? { ...(x as object), fields: { ...(x as { fields: object }).fields, after: '', settings: 'times: morning 07:00, afternoon 13:00, end of day 16:30' } } : x));
    expect(await followTemplates(t.ctx, ada.principal.orgId)).toBeGreaterThan(0);
    const moved = await mine('day-brief');
    expect(moved).toMatchObject({ after: null, people: [{ values: { times: ['afternoon', 'end of day'] } }] });
    expect(moved.options[0]!.choices.at(-1)).toEqual({ name: 'end of day', at: '16:30' });
    expect(await followTemplates(t.ctx, ada.principal.orgId)).toBe(0);
  });

  test("a template that offers how often runs as often as its space's owner picks, and one that names the strongest model runs on the one the estate names", async () => {
    const { t, net, ada, bob, cy, wsId } = await seeded();
    net.templates.push({ blueprint: 'agent_template', key: 'whole-look', title: 'Whole look', fields: { version: 1, owner: 'lead@example.com', runs: 'workspace', tools: 'vantage: machine', model: 'strongest', tested: 'passed', settings: 'every: month, quarter, week, fortnight' } });
    // How often is one of the periods the hub knows, each due in the morning of its first day.
    const options = optionsOf('every: month, quarter, week, fortnight');
    expect(options).toEqual([{ name: 'every', choices: [{ name: 'month' }, { name: 'quarter' }, { name: 'week' }] }]);
    expect(periodsOf(options, undefined)).toEqual(['0 6 1 * *']);
    expect(periodsOf(options, { every: ['quarter'] })).toEqual(['0 6 1 1,4,7,10 *']);

    // A template that asks for the strongest model waits for the estate to name one.
    expect((await refusal(installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'whole-look' }))).message).toContain('names no strongest model yet');
    expect(await putJobSettings(t.ctx, ada.principal, { models: ['model-a'], strongest: 'model-big' })).toEqual({ models: ['model-a'], strongest: 'model-big', cap: null, shareScores: false });
    const made = await installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'whole-look' });
    expect(made).toMatchObject({ model: 'strongest', trigger: { on: 'times' } });

    // The space's owner turns it on and picks how often; a member does neither.
    await t.ctx.db.query('update workspaces set owner_user_id = $1 where id = $2', [bob.principal.userId, wsId]);
    expect((await refusal(setValues(t.ctx, cy.principal, made.id, { every: ['quarter'] }))).status).toBeGreaterThanOrEqual(403);
    expect((await refusal(setValues(t.ctx, bob.principal, made.id, { every: ['fortnight'] }))).message).toContain('no choice fortnight');
    await switchInstall(t.ctx, bob.principal, made.id, true);
    await setValues(t.ctx, bob.principal, made.id, { every: ['quarter'] });
    const on = (await liveInstalls(t.ctx.db, ada.principal.orgId)).find((i) => i.id === made.id)!;
    const morning = (month: number, day: number): Date => {
      for (let m = 0; m < 48 * 60; m++) {
        const at = new Date(Date.UTC(2027, month - 1, day - 1, 12, m));
        if (cronMatches(`0 6 ${day} ${month} *`, at)) return at;
      }
      throw new Error('no such morning');
    };
    expect(dueFor(on, morning(4, 1), true)).toEqual([null]);
    expect(dueFor(on, morning(5, 1), true)).toEqual([]);
    expect(dueFor(on, morning(4, 2), true)).toEqual([]);

    // Its run names the model the estate calls strongest now, and the estate cannot name none while an install runs on it.
    await fireInstall(t.ctx, on, null, { items: 1, first: 'SW-1' });
    const event = (await t.ctx.db.query<{ event: { data: Record<string, unknown> } }>('select event from job_fires where install_id = $1', [made.id]))[0]!.event;
    expect(event.data).toMatchObject({ template: 'whole-look', model: 'model-big', settings: { every: ['quarter'] } });
    expect((await refusal(putJobSettings(t.ctx, ada.principal, { strongest: null }))).message).toContain('1 install runs on the strongest model');
    await putJobSettings(t.ctx, ada.principal, { strongest: 'model-bigger' });
    await fireInstall(t.ctx, on, null, { items: 1, first: 'SW-2' });
    const models = (await t.ctx.db.query<{ model: string }>("select event -> 'data' ->> 'model' as model from job_fires where install_id = $1 order by id", [made.id])).map((r) => r.model);
    expect(models).toEqual(['model-big', 'model-bigger']);
  });
});
