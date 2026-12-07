/**
 * A roadmap as a hub would answer it, for tests and for looking at the
 * timeline and the path: the Comet program's slices on one day, with work done,
 * under way, waiting, quiet, late, attested, and toward a milestone.
 */
import type { RoadmapData, RoadmapItem } from './types.ts';

const item = (key: string, title: string, lane: string, cls: RoadmapItem['class'], extra: Partial<RoadmapItem> = {}): RoadmapItem => ({
  key,
  title,
  state: cls === 'done' ? 'shipped' : cls === 'in-progress' ? 'building' : cls === 'parked' ? 'dropped' : 'planned',
  stateText: cls === 'done' ? 'Shipped' : cls === 'in-progress' ? 'Building' : cls === 'parked' ? 'Dropped' : 'Planned',
  class: cls,
  lane,
  url: `/w/comet/work/${key}`,
  parts: { done: 0, total: 0 },
  waitsOn: [],
  ...extra,
});

export const ROADMAP_FIXTURE: RoadmapData = {
  kind: { prefix: 'CMT', name: 'Comet slices' },
  lanes: [
    { id: 'now', text: 'Now' },
    { id: 'next', text: 'Next' },
    { id: 'later', text: 'Later' },
  ],
  today: '2026-03-12',
  items: [
    item('CMT-40', 'The early game: from a camp to a working lab', 'now', 'in-progress', { short: 'Early game', note: 'Does the first hour pull you in?', parts: { done: 4, total: 7 }, began: '2026-02-02', forecast: { p50: '2026-03-16', p85: '2026-03-20' } }),
    item('CMT-41', 'The late game: steam, fuels, the region, and the finish', 'next', 'in-progress', { short: 'Late game', note: 'Does it feel like a finished game?', parts: { done: 0, total: 6 }, began: '2026-03-10', forecast: { p50: '2026-04-06', p85: '2026-04-10' } }),
    item('CMT-9', 'Slice 9: The lab', 'now', 'in-progress', { parent: 'CMT-40',
      note: 'Does a lab that eats what you make pull you back?',
      parts: { done: 3, total: 5 },
      partList: [
        { key: 'CMW-15', title: 'Building is free', class: 'in-progress', stateText: 'Building' },
        { key: 'CMW-13', title: 'Play the lab', class: 'not-started', stateText: 'Planned' },
        { key: 'CMW-46', title: 'Flow gauges read per hour', class: 'done', stateText: 'Shipped' },
        { key: 'CMW-47', title: 'Research tree with a queue', class: 'done', stateText: 'Shipped' },
        { key: 'CMW-48', title: 'Research shows up on its trigger', class: 'done', stateText: 'Shipped' },
      ],
      proofAt: '2026-03-12',
      began: '2026-03-08',
      forecast: { p50: '2026-03-12', p85: '2026-03-14' },
      run: 'Builder for Ada',
    }),
    item('CMT-23', 'Drill wells', 'now', 'in-progress', { parent: 'CMT-40', state: 'reported', stateText: 'Reported', note: 'Is a new well worth spending on?', parts: { done: 4, total: 4 }, proofAt: '2026-03-09', began: '2026-03-06', asking: true }),
    item('CMT-24', 'Oil fields', 'now', 'not-started', { parent: 'CMT-40', note: 'Does choosing where to drill matter?', waitsOn: ['CMT-23'], forecast: { p50: '2026-03-16', p85: '2026-03-20' }, promised: '2026-03-18', planned: { start: '2026-03-13', end: '2026-03-18' } }),
    item('CMT-22', 'The crews', 'now', 'in-progress', { note: 'Can a player run trucks and towns at once?', parts: { done: 1, total: 3 }, proofAt: '2026-03-02', began: '2026-02-26', forecast: { p50: '2026-03-15', p85: '2026-03-19' } }),
    item('CMT-1', 'Slice 1: The camp', 'now', 'done', { parent: 'CMT-40', began: '2026-02-02', ended: '2026-02-06', endedBy: 'proof' }),
    item('CMT-2', 'Slice 2: The lot', 'now', 'done', { parent: 'CMT-40', began: '2026-02-05', ended: '2026-02-09', endedBy: 'ticket' }),
    item('CMT-3', 'Slice 3: The order', 'now', 'done', { parent: 'CMT-40', ended: '2026-02-11', endedBy: 'attested' }),
    item('CMT-26', 'Steam', 'next', 'in-progress', { parent: 'CMT-41', note: 'Does steam you route beat one fuel?', parts: { done: 2, total: 5 }, proofAt: '2026-03-11', began: '2026-03-11', waitsOn: ['CMT-9'], forecast: { p50: '2026-03-17', p85: '2026-03-19' } }),
    item('CMT-10', 'Slice 10: The zoom', 'next', 'in-progress', { parent: 'CMT-41', note: 'Is zooming out a thrill?', parts: { done: 3, total: 7 }, proofAt: '2026-03-12', began: '2026-03-10', forecast: { p50: '2026-03-17', p85: '2026-03-20' } }),
    item('CMT-6', 'Slice 6: The still', 'next', 'done', { parent: 'CMT-40', began: '2026-03-08', ended: '2026-03-12', endedBy: 'proof' }),
    item('CMT-7', 'Slice 7: The trunk', 'next', 'parked', { parent: 'CMT-41', }),
    item('CMT-14', 'Slice 14: Fuels and plants', 'later', 'not-started', { parent: 'CMT-41', note: 'Burn it, refine it, or sell it?', waitsOn: ['CMT-9', 'CMT-26'], forecast: { p50: '2026-03-22', p85: '2026-03-25' } }),
    item('CMT-16', 'Slice 16: The region', 'later', 'not-started', { parent: 'CMT-41', note: 'Ship the fuel, or ship the power?', waitsOn: ['CMT-14'], forecast: { p50: '2026-03-30', p85: '2026-04-04' } }),
    item('CMT-11', 'Slice 11: Blueprints', 'later', 'not-started', { parent: 'CMT-41', note: 'Does the snowball feel earned?', waitsOn: ['CMT-10'], forecast: { p50: '2026-03-26', p85: '2026-03-31' } }),
    item('CMT-12', 'Slice 12: The campaign', 'later', 'not-started', { note: 'Do you always know what to do next?', planned: { start: '2026-03-23', end: '2026-03-27' } }),
    item('CMT-15', 'Slice 15: The tutorial', 'later', 'not-started', { note: 'Does the first minute teach the game?' }),
    item('CMT-20', 'Slice 20: The finish', 'later', 'in-progress', { parent: 'CMT-41', note: 'Does it feel like a finished game?', parts: { done: 2, total: 9 }, proofAt: '2026-03-10', began: '2026-03-10', waitsOn: ['CMT-16', 'CMT-11'], forecast: { p50: '2026-04-06', p85: '2026-04-10' } }),
  ],
  milestone: {
    key: 'CMT-30',
    title: 'Playable start to finish',
    date: '2026-04-06',
    p50: '2026-04-06',
    p85: '2026-04-10',
    atRisk: true,
    path: ['CMT-9', 'CMT-26', 'CMT-14', 'CMT-16', 'CMT-20'],
    slack: { 'CMT-10': 4, 'CMT-11': 4 },
    toward: ['CMT-20'],
  },
};
