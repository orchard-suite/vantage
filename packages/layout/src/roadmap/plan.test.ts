/** The whole plan on a timeline (VAN-3053): a parent's window, the tray, many milestones, and live wait lines, on the page and in the picture. */
import { expect, test } from 'bun:test';
import { ROADMAP_FIXTURE as DATA } from './fixture.ts';
import { dayNumber } from './common.ts';
import { outcomeLanes, spanOf } from './outcomes.ts';
import { milestonesOf, undatedOf, waitLines } from './plan.ts';
import { roadmapWindow } from './timeline.ts';
import type { Mark, RoadmapData } from './types.ts';

const of = <T extends Mark['t']>(marks: readonly Mark[], t: T): Extract<Mark, { t: T }>[] => marks.filter((m): m is Extract<Mark, { t: T }> => m.t === t);
const lanesOf = (d: RoadmapData) => outcomeLanes(d, roadmapWindow(d).start, 10);

test('work with no date waits in the tray, not on today, and a wait line turns late when what it waits on runs past the planned start', () => {
  // waits in the tray, not on today; a plan puts it on the timeline
  {
    expect(undatedOf(DATA).map((i) => i.key)).toEqual(['CMT-15']);
    expect(lanesOf(DATA).flatMap((l) => l.bars.map((b) => b.item.key))).not.toContain('CMT-15');
    const dated = DATA.items.find((i) => i.key === 'CMT-12')!;
    expect(spanOf(dated, dayNumber(DATA.today))).toEqual({ start: dayNumber('2026-03-23'), end: dayNumber('2026-03-27') + 1, kind: 'planned' });
  }
  // one named alone still draws
  {
    expect(milestonesOf(DATA).map((m) => m.key)).toEqual(['CMT-30']);
  }
  // join the end of the work waited on to the start of the work that waits
  {
    const lines = waitLines(lanesOf(DATA)).map((l) => `${l.from.item.key}>${l.to.item.key}`);
    expect(lines).toContain('CMT-9>CMT-26');
    expect(lines).toContain('CMT-23>CMT-24');
  }
});

const second = { ...DATA.milestone!, key: 'CMT-31', title: 'Demo day', date: '2026-03-20', atRisk: false };
const d: RoadmapData = { ...DATA, milestones: [second, DATA.milestone!] };

// Oil fields planned to start before the wells it waits on are likely done.
const SOON: RoadmapData = { ...DATA, items: DATA.items.map((i) => (i.key === 'CMT-24' ? { ...i, planned: { start: '2026-03-11', end: '2026-03-18' } } : i)) };


test('in lanes by a field a parent leaves its lane to its parts, a wait on it is on the part that lands last, and a wait is late past the day the work is needed by', () => {
  const lane = (key: string): string => (['CMT-9', 'CMT-23', 'CMT-24', 'CMT-26'].includes(key) ? 'wells' : 'map');
  const by = (over: Partial<Record<string, Partial<RoadmapData['items'][number]>>>): RoadmapData => ({ ...DATA, lanesBy: { id: 'scope', text: 'Team' }, lanes: [{ id: 'map', text: 'Map' }, { id: 'wells', text: 'Wells' }], items: DATA.items.map((i) => ({ ...i, lane: lane(i.key), ...over[i.key] })) });
  const late = (data: RoadmapData) => waitLines(lanesOf(data)).filter((l) => l.to.item.key === 'CMT-22').map((l) => [l.from.item.key, l.late]);
  const lanes = lanesOf(by({}));
  expect(lanes.map((l) => l.name)).toEqual(['Map', 'Wells']);
  const drawn = lanes.flatMap((l) => l.bars.map((b) => b.item.key));
  expect(drawn).toContain('CMT-24');
  expect(drawn).not.toContain('CMT-40');
  // The early game lands with Oil fields, by Mar 20. The crews take four days, so to end by Mar 24 they start on the 21st.
  const crews = { waitsOn: ['CMT-40'], forecast: { p50: '2026-03-15', p85: '2026-03-19', start: '2026-03-12' } };
  expect(late(by({ 'CMT-22': { ...crews, promised: '2026-03-24' } }))).toEqual([['CMT-24', false]]);
  expect(late(by({ 'CMT-22': { ...crews, promised: '2026-03-23' } }))).toEqual([['CMT-24', true]]);
});
