import { describe, expect, test } from 'bun:test';
import { NO_WEIGHT } from '../desk/weight.ts';
import type { DeskRow } from '../desk/queue.ts';
import { sectionsOf, TODAY_SECTIONS } from '../prefs/today.ts';
import { questionsOf, rankAsks, todayGoal } from './today-model.ts';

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

  test("builds Sprout's questions from the page's own numbers, the most pressing first", () => {
    const quiet = { counts: { asks: 0, upkeep: 0, shipped: 0, behind: 0 }, programs: [], agents: { runs: [], stopped: 0 }, upkeep: [] };
    expect(questionsOf(quiet)).toEqual(['What should I work on today?']);
    const busy = questionsOf({
      counts: { asks: 3, upkeep: 0, shipped: 1, behind: 2 },
      programs: [{ scope: 'beacon', name: 'Beacon', href: '/program/beacon', grade: 'watch', why: 'two items are late', split: { 'not-started': 1, 'in-progress': 1, done: 0, parked: 0 } }],
      agents: { runs: [{ id: 'r1', kind: 'job', who: 'Budget agent', state: 'failed', at: '2026-12-09T00:00:00Z', text: 'failed', href: '/' }], stopped: 0 },
      upkeep: [{ form: 'freed', n: 4, title: 'are free to start', line: 'SW-1', act: 'Start all 4', result: '', keys: ['SW-1'] }],
    });
    expect(busy).toEqual(['Why are 2 goals behind pace?', 'What does Beacon need from me?', 'Why did Budget agent fail?', 'Plan the 4 items that are free to start']);
  });

  test('shows the sections in the order a person placed them, the rest at their default place, and none they hid', () => {
    expect(sectionsOf({ order: [], hidden: [] })).toEqual([...TODAY_SECTIONS]);
    expect(sectionsOf({ order: ['goals', 'asks'], hidden: ['shipped', 'ask'] })).toEqual(['goals', 'asks', 'day', 'programs', 'agents', 'upkeep']);
  });
});
