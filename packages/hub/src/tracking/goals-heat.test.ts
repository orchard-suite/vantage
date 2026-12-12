import { describe, expect, test } from 'bun:test';
import { heatRows, markOf, progressAt } from './goals-heat.ts';

const YEAR = { start: '2026-01-01', end: '2026-12-31' };
const H1 = { start: '2026-01-01', end: '2026-06-30' };

describe('the Goals heat map', () => {
  test('a goal reads at a day by the newest point that day or before, held at the whole', () => {
    const history = [
      { at: '2026-02-10T09:00:00.000Z', attested: 0.2 },
      { at: '2026-03-31T23:00:00.000Z', attributed: 0.5, attested: 0.1 },
      { at: '2026-05-02T08:00:00.000Z', attributed: 0.9, attested: 0.4 },
    ];
    expect([progressAt(history, '2026-01-31'), progressAt(history, '2026-02-28'), progressAt(history, '2026-03-31'), progressAt(history, '2026-05-31'), progressAt(history)]).toEqual([0, 0.2, 0.6, 1, 1]);
  });

  test('a cell is behind by the rule every goal reads by, ahead by as much the other way, else on pace', () => {
    expect([markOf(0.3, 0.5), markOf(0.4, 0.5), markOf(0.62, 0.5), markOf(0.63, 0.5)]).toEqual(['behind', 'pace', 'pace', 'ahead']);
  });

  test('each scope row has twelve months; a month to come or with no goal running is empty, and a cell is the mean of the goals that ran', () => {
    const goals = [
      // Ahead all year: a third done by the end of January.
      { scope: 'checkout', period: YEAR, history: [{ at: '2026-01-20T10:00:00.000Z', attested: 0.34 }] },
      // Half a year with nothing done: behind from its first month, gone after June.
      { scope: 'ledger', period: H1, history: [] },
      // A goal with no period has no pace and fills no cell.
      { scope: 'ledger', history: [{ at: '2026-01-02T10:00:00.000Z', attested: 1 }] },
    ];
    const [checkout, ledger, none] = heatRows(goals, ['checkout', 'ledger', 'shop'], 2026, '2026-04-15');
    expect(checkout!.cells.map((c) => c.mark ?? '')).toEqual(['ahead', 'ahead', 'pace', 'pace', '', '', '', '', '', '', '', '']);
    expect(checkout!.cells[3]).toMatchObject({ month: 4, goals: 1, behind: 0, progress: 0.34 });
    // April reads at today, not the month's end, and takes every point written so far, even one whose UTC day is past the hub's today.
    expect(Math.round(checkout!.cells[3]!.pace! * 365)).toBe(105);
    const late = heatRows([{ scope: 'shop', period: YEAR, history: [{ at: '2026-04-16T03:00:00.000Z', attested: 0.5 }] }], ['shop'], 2026, '2026-04-15')[0]!;
    expect([late.cells[2]!.progress, late.cells[3]!.progress]).toEqual([0, 0.5]);
    expect(ledger!.cells.map((c) => c.mark ?? '')).toEqual(['behind', 'behind', 'behind', 'behind', '', '', '', '', '', '', '', '']);
    expect(ledger!.cells[1]).toMatchObject({ goals: 1, behind: 1, progress: 0 });
    expect(none!.cells.every((c) => c.goals === 0 && !c.mark)).toBe(true);
    // A month past the goal's period, a year later, is empty for it.
    expect(heatRows(goals, ['ledger'], 2026, '2027-01-05')[0]!.cells.map((c) => c.goals)).toEqual([1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0]);
  });
});
