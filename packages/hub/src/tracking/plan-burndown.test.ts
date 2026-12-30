/** A sprint's burndown (VAN-3044): the open work it held, day by day, read from the events of its work. */
import { expect, test } from 'bun:test';
import { setTimeZone } from '../day.ts';
import { burndownOf } from './plan-burndown.ts';
import type { Ev } from './plan-review.ts';

test('a burndown counts only what the sprint held open: work that joins raises it, work that ships, is dropped, or leaves lowers it, and nothing after its close moves it', () => {
  setTimeZone('UTC');
  const plan = 'p1';
  let n = 0;
  const ev = (day: string, type: string, data: Record<string, unknown>): Ev => ({ item_id: 'x', position: String(++n), type, at: `${day}T15:00:00Z`, data });
  const into = (day: string, id: string | null = plan): Ev => ev(day, 'planned', { plan: id ? { id } : null });
  const to = (day: string, cls: string): Ev => ev(day, 'moved', { class: cls });
  const made = (): Ev => ev('2026-02-27', 'created', { class: 'not-started' });
  // In the order they happened, since a position only grows.
  const [ships, opensAgain, carried, dropped, leaves, joins, before] = Array.from({ length: 7 }, () => [made()]) as [Ev[], Ev[], Ev[], Ev[], Ev[], Ev[], Ev[]];
  for (const e of [ships, opensAgain, carried, dropped, leaves, before]) e.push(into('2026-02-28'));
  before.push(to('2026-02-28', 'done'));
  const start = to('2026-03-02', 'in-progress');
  ships.push(to('2026-03-03', 'done'));
  opensAgain.push(to('2026-03-03', 'done'));
  joins.push(into('2026-03-04'));
  opensAgain.push(to('2026-03-04', 'in-progress'));
  // A new place in the same plan is no second join.
  joins.push(into('2026-03-05'));
  leaves.push(into('2026-03-05', null));
  dropped.push(to('2026-03-05', 'parked'));
  const close = to('2026-03-06', 'done');
  carried.push(into('2026-03-06', 'p2'));
  joins.push(to('2026-03-06', 'done'));
  const work = [ships, opensAgain, carried, dropped, leaves, joins, before].map((events) => ({ events, weight: 2 }));
  const read = { plan, start, end: '2026-03-08', today: '2026-03-04', work, unit: 'hours' as const, workdays: ['2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05', '2026-03-06'] };
  const b = burndownOf({ ...read, close });
  expect([b.opened, b.left, b.joined, b.out]).toEqual([10, 6, 1, 1]);
  expect(b.days.map((d) => [d.day.slice(8), d.left, d.even])).toEqual([['02', 10, 8], ['03', 6, 6], ['04', 10, 4], ['05', 6, 2], ['06', 6, 0], ['07', null, 0], ['08', null, 0]]);
});
