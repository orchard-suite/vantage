/** The day on the Agents page (VANW-1357): a lane's bars, and how a run stands in words. */
import { describe, expect, test } from 'bun:test';
import type { FloorRun } from '../floor/read.ts';
import { dayLine } from './floor-day.ts';
import { floorHead } from './floor-page.ts';

const today = new Date(Date.now() - 6 * 3_600_000);
const at = (min: number): string => new Date(Date.now() - min * 60_000).toISOString();
const run: FloorRun = {
  id: 'run-a',
  name: 'Take the next item',
  agent: { id: 'agt_1', name: 'beacon', host: 'studio-mac', client: 'claude-code' },
  person: { id: 'u1', name: 'Ada Example' },
  state: 'working',
  live: true,
  item: { key: 'BCN-1', workspace: 'beacon', title: 'A reader sees what waits on them', state: 'doing', class: 'in-progress' },
  claimed: true,
  items: 1,
  last: null,
  started: at(120),
  heard: at(0),
  ended: null,
  stop: null,
  spend: null,
  asks: null,
  summary: null,
  resumed: false,
  waits: null,
};
const day = (r: FloorRun, spans: Parameters<typeof dayLine>[1]) => dayLine([r], spans, () => null, 'u1', today, Date.now()).rows[0]!;

describe('the day', () => {
  test('an item let go of and taken back at once is one bar, held to now', () => {
    const lane = day(run, [
      { run: 'run-a', key: 'BCN-1', from: at(100), to: at(40) },
      { run: 'run-a', key: 'BCN-1', from: at(40), to: null },
    ]);
    expect(lane.spans.map((s) => [s.key, s.open])).toEqual([['BCN-1', true]]);
    expect(lane.spans[0]!.to).toBe(lane.life.to);
  });

  test('a gap between two holds draws as two bars', () => {
    const lane = day(run, [
      { run: 'run-a', key: 'BCN-1', from: at(100), to: at(80) },
      { run: 'run-a', key: 'BCN-1', from: at(30), to: null },
    ]);
    expect(lane.spans.map((s) => s.open)).toEqual([false, true]);
  });

  test('a session open that holds no item is idle, and says so', () => {
    const lane = day({ ...run, claimed: false }, []);
    expect([lane.state, lane.status]).toEqual(['idle', 'open 2 h, holds no item']);
  });

  test('the headline counts an idle session apart from the runs at work', () => {
    const head = floorHead([run, { ...run, id: 'run-b', claimed: false }], today, 'u1');
    expect(head.map((p) => p.text).join('')).toBe('1 working, 1 idle, and 2 ran today.');
  });

  test('a run that only touched an item takes no lane, and still counts in the day', () => {
    const touch: FloorRun = { ...run, id: 'run-t', state: 'finished', live: false, claimed: false, started: at(30), heard: at(29) };
    const ids = (spans: Parameters<typeof dayLine>[1], r: FloorRun = touch) => dayLine([r], spans, () => null, 'u1', today, Date.now()).rows.map((l) => l.id);
    expect(ids([])).toEqual([]);
    expect(ids([{ run: 'run-t', key: 'BCN-1', from: at(30), to: at(29) }])).toEqual(['run-t']);
    expect(ids([], { ...touch, heard: at(10) })).toEqual(['run-t']);
    expect(ids([], { ...touch, state: 'stopped' })).toEqual(['run-t']);
    expect(floorHead([touch], today, 'u1').map((p) => p.text).join('')).toContain('1 ran today');
  });
});
