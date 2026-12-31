/** A checkpoint's ask (VAN-3161): one task for each person when a round opens, shown once on Today and in the Inbox, the person's own fields kept on it, the whole pack kept as sent when they mark it done, and a week that asks only about goals that need their owner, and no second ask for one its person discarded. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { accessibleWorkspaces } from '../authz.ts';
import { todayModel } from '../web/today.ts';
import { todayAsks } from '../web/today-model.ts';
import { dayOf } from '../day.ts';
import { readDesk } from '../desk/read.ts';
import { HttpError } from '../http.ts';
import type { Principal } from '../auth/principal.ts';
import { read as readText } from '../text/read.ts';
import { workspaceAt } from '../text/workspace-at.ts';
import { fileAsks } from './checkpoint-ask.ts';
import { packHref } from './checkpoint-read.ts';
import { keepCheckpoint } from './checkpoint.ts';
import { setConfidence } from './confidence.ts';
import { discard } from './discard.ts';
import { mondayOf, roundYear } from './goal-checkpoint.ts';
import { packOf } from './goal-pack.ts';
import { measure } from './measure.ts';
import { listsFor } from './projects.ts';
import { find } from './read.ts';
import { move, put } from './write.ts';

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

const CHECKPOINTS = `[ { id: mid-year, name: Mid-year review, due: { month: 6 }, system: the review system, goal: [ { id: status, name: Status, reads: percent, map: [ { from: 100, says: Completed }, { from: 0, says: In Progress } ] }, { id: comment, name: Comment, drafted: true } ], person: [ { id: overall, name: Overall percent, reads: percent }, { id: story, name: Narrative, drafted: true } ] }, { id: check-in, name: Weekly check-in, every: week, goal: [ { id: confidence, name: Confidence, reads: confidence } ] } ]`;

const years = new Map<number, ReturnType<typeof yearOf>>();

/** Ada owns three goals for a year: a department goal and two of her own, the last with a number nobody measured. Bob is her manager. */
function yearOf(year: number) {
  return world(async (t) => {
    const ada = await t.bearer('ada');
    const bob = await t.bearer('bob');
    const mine = (await workspaceAt(t.ctx, ada.principal, '~', 'author')).slug;
    const team = ((await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Checkout Team' }) })).body as { slug: string }).slug;
    const kind = async (slug: string, yaml: string): Promise<void> => {
      expect((await t.json(`/api/v1/workspaces/${slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
    };
    await kind(team, `title: Department goals\nkind: { prefix: DEPT, name: Department goals, base: goal, goals: { checkpoints: ${CHECKPOINTS} } }\nviews: []\n`);
    await kind(mine, 'title: My goals\nkind: { prefix: PER, name: My goals, base: goal }\nviews: []\n');
    // The worker gives a person's own space its task list; the ask goes there.
    for (const w of await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [mine])) await listsFor(t.ctx, w.id);
    await t.ctx.db.query('insert into person_managers (org_id, user_id, manager_id) values ($1, $2, $3)', [ada.principal.orgId, ada.principal.userId, bob.principal.userId]);
    const a = ada.principal;
    const dept = (await put(t.ctx, a, { kind: 'DEPT', title: 'Ship faster', owner: 'me', labels: { year, weight: 50, baseline: 0, target: 100 } }, 'd1')).key;
    const own = (await put(t.ctx, a, { kind: 'PER', title: 'Learn Go', owner: 'me', labels: { year, weight: 30, baseline: 0, target: 10 } }, 'p1')).key;
    const never = (await put(t.ctx, a, { kind: 'PER', title: 'Mentor two people', owner: 'me', labels: { year, weight: 20, baseline: 0, target: 2 } }, 'p2')).key;
    await measure(t.ctx, a, dept, { value: 100, note: 'Every service ships daily.' }, 'm1');
    await measure(t.ctx, a, own, { value: 5, note: 'Half the course.' }, 'm2');
    return { a, org: a.orgId, bob: bob.principal, mine, dept, own, never };
  });
}

async function seeded(year: number) {
  if (!years.has(year)) years.set(year, yearOf(year));
  const t = await years.get(year)!();
  const { a } = t.made;
  const asks = async (checkpoint: string): Promise<{ key: string; title: string; state: string; labels: Record<string, unknown> }[]> => (await find(t.ctx, a, { owner: 'me', limit: 50 })).rows.filter((r) => r.labels['checkpoint'] === checkpoint).map((r) => ({ key: r.key, title: r.title, state: r.state, labels: { ...r.labels } }));
  return { t, ...t.made, asks };
}

describe("a checkpoint asks its person once (VAN-3161)", () => {
  test('an open round files one task for a person with three goals, due on its day, and the Inbox shows it as one ask that opens the pack', async () => {
    const { t, a, org, mine, asks } = await seeded(2027);
    // The mid-year review is due June 30 and opens fourteen days before.
    await fileAsks(t.ctx, org, '2027-06-15');
    expect(await asks('mid-year')).toEqual([]);
    const filed = await fileAsks(t.ctx, org, '2027-06-16');
    const [ask, ...more] = await asks('mid-year');
    expect(more).toEqual([]);
    expect(filed).toContain(ask!.key);
    expect([ask!.title, ask!.state, ask!.labels['due'], ask!.labels['round']]).toEqual(['Copy your goals into the review system for the Mid-year review 2027', 'todo', '2027-06-30', '2027']);
    // A later day files no second one.
    await fileAsks(t.ctx, org, '2027-06-17');
    expect((await asks('mid-year')).length).toBe(1);
    // The Inbox holds it once, in the Do lane, and it opens the pack; Today's asks read the same row.
    const href = packHref(mine, 'mid-year', '2027');
    const rows = (await readDesk(t.ctx, a, (s) => s)).desk.rows.filter((r) => r.key === ask!.key);
    expect(rows.map((r) => [r.lane, r.form, r.href])).toEqual([['do', 'task', href]]);
    const today = await todayModel(t.ctx, a, { workspaces: await accessibleWorkspaces(t.ctx.db, a), widgets: { hidden: [], sizes: {}, shown: [] }, hiddenTabs: [], named: true });
    expect(todayAsks(today!).filter((x) => x.row.href === href).map((x) => x.row.key)).toEqual([ask!.key]);
    // The pack names its ask.
    expect((await packOf(t.ctx, a, mine, 'mid-year', '2027')).ask).toEqual({ key: ask!.key, done: false });
  });

  test("the person's own fields are kept on the ask, a job's draft never writes over their words, and marking the ask done keeps the whole pack as sent", async () => {
    const { t, a, org, bob, mine, dept, own, never, asks } = await seeded(2027);
    await fileAsks(t.ctx, org, '2027-06-16');
    const ask = (await asks('mid-year'))[0]!.key;
    const job: Principal = { ...a, background: { kind: 'routine', ref: 'r1' } };
    const agent: Principal = { ...a, agent: { id: 'ag1', label: 'vantage on laptop-1' } };
    expect((await keepCheckpoint(t.ctx, job, ask, { checkpoint: 'mid-year', fields: { story: 'A draft from the record.' } }, 'k1')).line).toBe(`${ask} drafted Mid-year review for 2027: story`);
    expect((await keepCheckpoint(t.ctx, a, ask, { checkpoint: 'mid-year', fields: { story: 'We ship every day now.' } }, 'k2')).line).toBe(`${ask} kept Mid-year review for 2027: story`);
    expect((await keepCheckpoint(t.ctx, job, ask, { checkpoint: 'mid-year', fields: { story: 'A newer draft.' } }, 'k3')).line).toBe(`unchanged: ${ask} Mid-year review for 2027: story stands as its owner wrote it`);
    await keepCheckpoint(t.ctx, a, dept, { checkpoint: 'mid-year', fields: { comment: 'Weekly became daily.' } }, 'k4');
    // The ask keeps only its own round's fields for its person, and the computed one is never written.
    expect((await refusal(keepCheckpoint(t.ctx, a, ask, { checkpoint: 'mid-year', fields: { comment: 'x' } }, 'k5'))).message).toBe('Mid-year review has no field comment for its person; its drafted fields are story');
    expect((await refusal(keepCheckpoint(t.ctx, a, ask, { checkpoint: 'check-in', fields: { story: 'x' } }, 'k6'))).message).toBe(`${ask} asks for mid-year, round 2027; it keeps no other checkpoint`);
    expect((await refusal(keepCheckpoint(t.ctx, a, ask, { checkpoint: 'mid-year', sent: true }, 'k7'))).message).toBe(`mark ${ask} done to send Mid-year review on: that keeps every goal of the pack as it stood`);
    // Before it is sent: the pack shows the person's words, the percent of the goals that have one by weight, and the goal whose number nobody measured.
    const before = await packOf(t.ctx, a, mine, 'mid-year', '2027');
    expect(before.own.map((f) => [f.id, f.how, f.text])).toEqual([['overall', 'computed', '81%'], ['story', 'written', 'We ship every day now.']]);
    expect(before.goals.map((g) => [g.key, g.stale, g.sent !== undefined])).toEqual([[dept, undefined, false], [own, undefined, false], [never, 'its number was never measured', false]]);
    // Only the person marks it done, by their own hand.
    for (const p of [agent, job, bob]) expect((await refusal(move(t.ctx, p, ask, { to: 'done' }, `x-${p.agent ? 'agent' : p.background ? 'job' : 'bob'}`))).status).toBeGreaterThanOrEqual(403);
    expect((await refusal(move(t.ctx, agent, ask, { to: 'done' }, 'x2'))).message).toBe(`only its person marks ${ask} done, by their own hand: it says they sent the round on`);
    expect((await move(t.ctx, a, ask, { to: 'done' }, 'k8')).line).toContain('; Mid-year review for 2027 is kept as sent, 3 goals');
    const after = await packOf(t.ctx, a, mine, 'mid-year', '2027');
    expect([after.ask, after.sent, after.goals.every((g) => g.sent && !g.sent.changed)]).toEqual([{ key: ask, done: true }, 3, true]);
    // The record moves on; the pack still says what was sent. Their manager reads it and changes nothing.
    await measure(t.ctx, a, own, { value: 10, note: 'The course is done.' }, 'm3');
    const theirs = await packOf(t.ctx, bob, mine, 'mid-year', '2027');
    expect(theirs.readOnly).toBe(true);
    expect(theirs.goals.find((g) => g.key === own)!.fields.find((f) => f.id === 'status')).toEqual({ id: 'status', name: 'Status', how: 'computed', text: 'Completed', sentAs: 'In Progress' });
    const text = (await readText(t.ctx, a, [`${mine}#goals.mid-year:2027`])).text;
    expect(text).toContain(`asked by ${ask}, done: the round is sent`);
    expect(text).toContain('Narrative (written ');
  });

  test('a weekly check-in asks only about goals with no confidence this week or a stale number, and never twice in a week', async () => {
    const week = mondayOf(dayOf());
    const { t, a, org, mine, dept, own, never, asks } = await seeded(roundYear(week));
    // Ada says how sure she is of two goals; the third she does not, and its number was never measured.
    await setConfidence(t.ctx, a, dept, { level: 'high' }, 'c1');
    await setConfidence(t.ctx, a, own, { level: 'high' }, 'c2');
    await fileAsks(t.ctx, org, dayOf());
    const [ask, ...more] = await asks('check-in');
    expect(more).toEqual([]);
    expect([ask!.title, ask!.labels['round']]).toEqual([`Update your goal for the weekly check-in, week of ${week}`, week]);
    const pack = await packOf(t.ctx, a, mine, 'check-in', week);
    expect(pack.goals.map((g) => [g.key, g.unsure, g.stale])).toEqual([[never, true, 'its number was never measured']]);
    expect(pack.quiet).toBe(2);
    // A person who discards the week's ask is not asked again that week, though the goal still needs them.
    await move(t.ctx, a, ask!.key, { to: 'done' }, 'k1');
    await discard(t.ctx, a, ask!.key, { note: 'Nothing to say this week.' }, 'k2');
    await fileAsks(t.ctx, org, dayOf());
    expect(await asks('check-in')).toEqual([]);
    // Sure of it and measured, it needs nothing: the week lists no goal.
    await setConfidence(t.ctx, a, never, { level: 'medium', note: 'One mentee moved teams.' }, 'c3');
    await measure(t.ctx, a, never, { value: 1, note: 'One mentee is through.' }, 'm3');
    const quiet = await packOf(t.ctx, a, mine, 'check-in', week);
    expect([quiet.goals.length, quiet.quiet]).toEqual([0, 3]);
  });
});
