import { describe, expect, test } from 'bun:test';
import { NO_WEIGHT } from '../desk/weight.ts';
import type { DeskRow } from '../desk/queue.ts';
import { notYet, todayPicks } from '../prefs/today.ts';

const ALL = { agents: true, work: true, programs: true, goals: true };
import { WIDGET_KINDS, WIDGETS } from '../widgets/kinds.ts';
import { questionsOf, rankAsks, todayGoal, todayRows } from './today-model.ts';

const row = (id: string, score: number, lane: DeskRow['lane'] = 'answer'): DeskRow => ({ id, lane, form: lane === 'check' ? 'freed' : 'question', key: id, keyHref: '/', title: id, what: 'question', who: { kind: 'hub' }, where: 'Shop', at: '2026-12-01', href: '/', weight: { ...NO_WEIGHT, score } });

describe('Today', () => {
  test("draws a goal with its own pace as its card reads it, and none for a goal with no period", () => {
    expect(todayGoal({ key: 'SG-1', title: 'Open the shop', workspace: 'shop', goal: { progress: 0.3, pace: 0.51, behind: true } })).toEqual({ key: 'SG-1', title: 'Open the shop', href: '/w/shop/work/SG-1', progress: 0.3, pace: 0.51, behind: true });
    expect(todayGoal({ key: 'SG-2', title: 'Hire a baker', workspace: 'shop', goal: {} })).toEqual({ key: 'SG-2', title: 'Hire a baker', href: '/w/shop/work/SG-2', progress: 0, behind: false });
  });

  test('ranks the asks by what each frees and leaves upkeep out', () => {
    expect(rankAsks([row('a', 1), row('b', 5), row('c', 5), row('d', 9, 'check')]).map((r) => r.id)).toEqual(['b', 'c', 'a']);
  });

  test('puts an approval another system waits on, and a held gate, above heavier asks, as the Inbox does', () => {
    const approval: DeskRow = { ...row('orrery', 0, 'approve'), form: 'approval' };
    const gate: DeskRow = { ...row('gate', 0, 'approve'), form: 'gate' };
    expect(rankAsks([row('a', 9), approval, row('b', 5), gate]).map((r) => r.id)).toEqual(['orrery', 'gate', 'a', 'b']);
  });

  test('puts a stopped agent\'s question above heavier asks that start new work, and work in flight before the rest', () => {
    const stopped: DeskRow = { ...row('asked', 1), agent: 'stopped', class: 'in-progress' };
    const start: DeskRow = { ...row('start', 9, 'decide'), form: 'move', class: 'not-started' };
    const accept: DeskRow = { ...row('accept', 7, 'decide'), form: 'move', class: 'not-started' };
    const record: DeskRow = { ...row('record', 3, 'decide'), form: 'record' };
    const review: DeskRow = { ...row('review', 2, 'approve'), form: 'move', class: 'in-progress' };
    const approval: DeskRow = { ...row('orrery', 0, 'approve'), form: 'approval' };
    expect(rankAsks([start, accept, record, stopped, review, approval]).map((r) => r.id)).toEqual(['orrery', 'review', 'asked', 'record', 'start', 'accept']);
  });

  test('puts every approval above every other ask, one another system waits on leading them', () => {
    const stopped: DeskRow = { ...row('asked', 1), agent: 'stopped', class: 'in-progress' };
    const carry: DeskRow = { ...row('carry', 9, 'decide'), form: 'move', class: 'in-progress' };
    const plan: DeskRow = { ...row('plan', 0, 'approve'), form: 'proposal', class: 'not-started' };
    const accept: DeskRow = { ...row('accept', 1, 'approve'), form: 'move', class: 'not-started' };
    const approval: DeskRow = { ...row('orrery', 0, 'approve'), form: 'approval' };
    expect(rankAsks([carry, stopped, plan, accept, approval]).map((r) => r.id)).toEqual(['orrery', 'plan', 'accept', 'carry', 'asked']);
  });

  test("lists each lane's own first asks past the queue's first, so a lane's filter is never empty while the lane holds asks", () => {
    const decide = Array.from({ length: 8 }, (_, i) => ({ ...row(`d${i}`, 9 - i, 'decide'), form: 'record' as const }));
    const answers = [row('a0', 0), row('a1', 0), row('a2', 0)];
    const ids = todayRows([...answers, ...decide], 2).map((r) => r.id);
    // The next and two after it lead, then each lane's first two past the next: Decide's are already there.
    expect(ids).toEqual(['d0', 'd1', 'd2', 'a0', 'a1']);
    expect(todayRows([], 2)).toEqual([]);
    // Requests that share one need take one place, not one each, and never crowd the rest out.
    const shared = ['r0', 'r1', 'r2'].map((id): DeskRow => ({ ...row(id, 5, 'decide'), form: 'move', set: { id: 's', need: 'See prices' } }));
    expect(todayRows([...shared, row('d0', 1, 'decide')], 2).map((r) => r.id)).toEqual(['r0', 'd0']);
  });

  test("builds Sprout's questions from the page's own numbers, the most pressing first", () => {
    const quiet = { counts: { asks: 0, behind: 0 }, programs: [], agents: { runs: [], total: 0, working: 0, waiting: 0, stopped: 0, failed: 0 }, upkeep: [] };
    expect(questionsOf(quiet)).toEqual(['What should I work on today?']);
    const busy = questionsOf({
      counts: { asks: 3, behind: 2 },
      programs: [{ scope: 'beacon', name: 'Beacon', href: '/program/beacon', grade: 'watch', why: 'two items are late', split: { 'not-started': 1, 'in-progress': 1, done: 0, parked: 0 } }],
      agents: { runs: [{ id: 'r1', kind: 'job', who: 'Budget agent', state: 'failed', at: '2026-12-09T00:00:00Z', text: 'failed', href: '/' }], total: 1, working: 0, waiting: 0, stopped: 0, failed: 1 },
      upkeep: [{ form: 'freed', n: 4, title: 'are free to start', line: 'SW-1', act: 'Start all 4', result: '', keys: ['SW-1'], cards: [{ key: 'SW-1', open: 'check:SW-1' }] }],
    });
    expect(busy).toEqual(['Why are 2 goals behind pace?', 'What does Beacon need from me?', 'Why did Budget agent fail?', 'Plan the 4 items that are free to start']);
  });

  test('lists every widget kind with its sizes, each saying what it shows, and its size on Today among them', () => {
    for (const k of WIDGET_KINDS) {
      const w = WIDGETS[k];
      expect(w.sizes.length).toBeGreaterThan(0);
      if (w.today) expect(w.sizes).toContain(w.today);
      for (const z of w.sizes) expect(w.shows[z]?.length).toBeGreaterThan(0);
    }
  });

  test('places the widgets a person keeps, each at the size they picked, the day at its large size across the top', () => {
    expect(todayPicks({ hidden: [], sizes: {}, shown: [] }, ALL).map((p) => [p.kind, p.size, p.place])).toEqual([
      ['sprout', 'm', 'side'],
      ['day', 'l', 'top'],
      ['asks', 'm', 'main'],
      ['journal', 'm', 'side'],
      ['agents', 'm', 'side'],
      ['delivered', 'm', 'side'],
      ['goals', 'm', 'side'],
      ['upkeep', 'm', 'side'],
      ['shipped', 'm', 'side'],
      ['programs', 'm', 'side'],
    ]);
    // A small day is an instrument beside the asks; a size the kind does not offer falls back to its own.
    const picked = todayPicks({ hidden: ['sprout', 'shipped'], sizes: { day: 's', agents: 's', sprout: 'l', goals: 'l' }, shown: [] }, ALL);
    expect(picked.map((p) => [p.kind, p.size, p.place])).toEqual([
      ['day', 's', 'side'],
      ['asks', 'm', 'main'],
      ['journal', 'm', 'side'],
      ['agents', 's', 'side'],
      ['delivered', 'm', 'side'],
      ['goals', 'm', 'side'],
      ['upkeep', 'm', 'side'],
      ['programs', 'm', 'side'],
    ]);
    // A new person meets only what applies to them; Customize offers the rest, and a kind they show stays (VAN-5066).
    const none = { agents: false, work: false, programs: false, goals: false };
    const fresh = { hidden: ['sprout' as const], sizes: {}, shown: ['goals' as const] };
    expect([todayPicks(fresh, none).map((p) => p.kind), notYet(fresh, none)]).toEqual([['day', 'asks', 'journal', 'goals'], ['agents', 'delivered', 'upkeep', 'shipped', 'programs']]);
  });
});
