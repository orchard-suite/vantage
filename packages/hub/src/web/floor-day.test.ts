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
  job: null,
};
const day = (r: FloorRun, spans: Parameters<typeof dayLine>[1], marks: Parameters<typeof dayLine>[2] = []) => dayLine([r], spans, marks, () => null, 'u1', today, Date.now()).rows[0]!;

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

  test('a run that only wrote a note has its lane, and the note is a mark on it', () => {
    const touch: FloorRun = { ...run, id: 'run-t', state: 'finished', live: false, claimed: false, started: at(30), heard: at(29) };
    const line = dayLine([touch], [], [{ run: 'run-t', key: 'BCN-1', at: at(29.5), what: 'added a note: the cache warms on deploy' }], () => null, 'u1', today, Date.now());
    expect(line.rows.map((l) => l.id)).toEqual(['run-t']);
    expect(line.rows[0]!.marks).toHaveLength(1);
    expect(line.rows[0]!.marks[0]!.words).toContain('BCN-1: added a note: the cache warms on deploy');
    expect(line.rows[0]!.marks[0]!.at).toBeGreaterThan(line.rows[0]!.life.from);
    expect(floorHead([touch], today, 'u1').map((p) => p.text).join('')).toBe('No agent is at work. 1 ran today.');
  });

  test('acts close together are one mark that names the first few and counts the rest', () => {
    const acts = [0, 0.2, 0.4, 0.6, 0.8].map((m) => ({ run: 'run-a', key: 'BCN-1', at: at(60 - m), what: `added note ${m}` }));
    const lane = day(run, [], [...acts, { run: 'run-a', key: 'BCN-2', at: at(20), what: 'linked it' }]);
    expect(lane.marks).toHaveLength(2);
    expect(lane.marks[0]!.words).toMatch(/BCN-1: added note 0; BCN-1: added note 0.2; BCN-1: added note 0.4, and 2 more$/);
    expect(lane.marks[1]!.words).toMatch(/BCN-2: linked it$/);
  });

  test('a session that touched no item has its lane, by what its person first asked', () => {
    const lane = day({ ...run, name: 'Why is the build slow?', item: null, claimed: false, items: 0 }, []);
    expect([lane.title, lane.key, lane.state, lane.spans, lane.marks]).toEqual(['Why is the build slow?', undefined, 'idle', [], []]);
  });

  test('a run no person started is a job: its lane is apart, and the headline counts it apart', () => {
    const job: FloorRun = { ...run, id: 'job-1', job: 'routine', state: 'finished', live: false, claimed: false, started: at(50), heard: at(49) };
    const line = dayLine([run, job], [], [], () => null, 'u1', today, Date.now());
    expect([line.rows.map((l) => l.id), line.jobs.map((l) => [l.id, l.job])]).toEqual([['run-a'], [['job-1', 'routine']]]);
    expect(floorHead([run, job], today, 'u1').map((p) => p.text).join('')).toBe('1 working, and 1 ran today. 1 job ran.');
    expect(floorHead([job], today, 'u1').map((p) => p.text).join('')).toBe('No session ran today. 1 job ran.');
  });
});
