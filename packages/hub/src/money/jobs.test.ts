/** Why a day's job spend jumped: a wrong cause sends a person to tune the wrong thing, a schedule for a costlier version or instructions for more runs. */
import { expect, test } from 'bun:test';
import { dearVersions, movesOf, type JobSeries, type RunPoint } from './jobs.ts';

const DAYS = Array.from({ length: 10 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`);
const run = (day: number, cost: number | null, version: number): RunPoint => ({ day: DAYS[day - 1]!, hour: 2, at: `${DAYS[day - 1]}T08:00:00Z`, cost, version, state: 'done', person: null, model: null });
/** One run a day at the usual cost, on the version given for each day, with a day's runs swapped in. */
const job = (name: string, usual: number, versionOn: (day: number) => number, swap: Readonly<Record<number, readonly RunPoint[]>> = {}): JobSeries => ({
  job: name,
  runs: DAYS.flatMap((_, i) => swap[i + 1] ?? [run(i + 1, usual, versionOn(i + 1))]),
});

test('a jump names its cause: a new version that costs more, more runs at the usual price, or costlier runs on the same version', () => {
  const steady = job('steady', 1, () => 1);
  const version = job('review', 1.5, (d) => (d < 4 ? 40 : 41), { 4: [run(4, 20, 41), run(4, 2.4, 41)], 5: [run(5, 1.5, 41)] });
  const burst = job('status', 0.5, () => 7, { 6: Array.from({ length: 30 }, () => run(6, 0.5, 7)) });
  const dearer = job('brief', 0.2, () => 3, { 8: [run(8, 2.5, 3), run(8, 2.5, 3), run(8, 2.5, 3), run(8, 2.5, 3)] });
  const moves = movesOf([steady, version, burst, dearer], DAYS);
  expect(moves.map((m) => [m.day.slice(8), m.job, m.cause])).toEqual([
    ['08', 'brief', 'costlier'],
    ['06', 'status', 'runs'],
    ['04', 'review', 'version'],
  ]);
  expect(moves.find((m) => m.cause === 'version')).toMatchObject({ version: 41, top: 20, settled: true });
  // Unpriced runs never count as spend, so a day of them is no jump.
  expect(movesOf([steady, job('blind', 1, () => 1, { 3: Array.from({ length: 30 }, () => run(3, null, 1)) })], DAYS)).toEqual([]);
});

test('only a version whose runs cost more than the job usually does is marked dear', () => {
  const s = job('review', 1.5, (d) => (d < 4 ? 40 : d < 7 ? 41 : 42), { 4: [run(4, 20, 41)], 7: [run(7, 1.6, 42)] });
  expect([...dearVersions(s)]).toEqual([41]);
});
