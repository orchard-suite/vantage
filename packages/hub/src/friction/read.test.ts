import { describe, expect, test } from 'bun:test';
import { needOf } from './cards.ts';
import { fateOf } from './lives.ts';
import { metricOf, turnsOf, type Day } from './read.ts';

const day = (d: string, filed: number, sameDay = 0): Day => ({ day: d, cards: null, typed: 0, chat: null, items: {}, steps: {}, stepsEnded: {}, stepsSeen: {}, filed, sameDay, runs: { finished: 0, stopped: 0, restarted: 0, sentBack: 0 }, raw: {} });
const days = [day('2026-12-10', 30), day('2026-12-11', 30), day('2026-12-12', 30), day('2026-12-13', 30), day('2026-12-14', 60), day('2026-12-15', 60), day('2026-12-16', 1)];

describe('a number that turns the wrong way after a release', () => {
  test('names the release when the days after are worse by more than a fifth', () => {
    const t = turnsOf(days, [{ version: '7.19.0', at: '', day: '2026-12-13' }], '2026-12-16');
    expect(t.map((x) => [x.metric, x.versions, x.before, x.after])).toEqual([['filed', ['7.19.0'], 30, 60]]);
  });
  test('never judges today, which is not over', () => {
    expect(turnsOf(days, [{ version: '7.19.1', at: '', day: '2026-12-15' }], '2026-12-16')).toEqual([]);
  });
  test('a number that got better is no turn', () => {
    expect(turnsOf([...days].reverse().map((d, i) => ({ ...d, day: days[i]!.day })), [{ version: '7.19.0', at: '', day: '2026-12-13' }], '2026-12-17').filter((x) => x.metric === 'filed')).toEqual([]);
  });
});

describe('what a card asks', () => {
  test('a question follows the asks its agent named, and an old one from an agent is unsorted, never a gate', () => {
    const q = (asks?: 'ruling' | 'choice' | 'yours', step?: boolean) => needOf({ form: 'question', lane: 'answer', who: { kind: 'agent', name: 'shop-agent', live: true } }, { ...(asks ? { asks } : {}), ...(step ? { step } : {}) });
    expect([q('ruling'), q('choice'), q('yours'), q(undefined, true), q()]).toEqual(['ruling', 'choice', 'step', 'step', 'unsorted']);
  });
});

test("a card's ending is its person's only when they or their own agent made it, and an approval is a move that keeps a pin", () => {
  const by = (actor_kind: string, actor_id: string | null, type = 'moved', pinned = false, cls: string | null = null) => fateOf({ actor_kind, actor_id, type, class: cls, pinned }, 'ada');
  expect([by('person', 'ada', 'moved', true), by('token', 'ada', 'answered'), by('agent', 'ada', 'moved', false, 'parked'), by('agent', 'ben'), by('person', 'ben'), by('system', null), by('import', null)]).toEqual([
    { fate: 'you', how: 'approved' },
    { fate: 'you', how: 'answered' },
    { fate: 'agent', how: 'dismissed' },
    { fate: 'someone', how: 'moved' },
    { fate: 'someone', how: 'moved' },
    { fate: 'hub', how: 'moved' },
    { fate: 'hub', how: 'moved' },
  ]);
});

test("questions the hub asks itself stay out of the agents' rate", () => {
  const d = { ...day('2026-12-13', 0), typed: 10, items: { yours: 2, unsorted: 1, hub: 4281, person: 3 } };
  expect(metricOf('itemRate', d)).toBe(30);
});
