import { describe, expect, test } from 'bun:test';
import { needOf } from './cards.ts';
import { fateOf } from './lives.ts';
import { metricOf, turnsOf, type Day } from './read.ts';
import { frictionText } from './text.ts';

const day = (d: string, filed: number, sameDay = 0): Day => ({ day: d, cards: null, typed: 0, chat: null, items: {}, steps: {}, stepsEnded: {}, stepsSeen: {}, filed, sameDay, changes: { made: 0, named: 0 }, runs: { finished: 0, stopped: 0, restarted: 0, sentBack: 0 }, raw: {} });
/** Seven days by their steps asked, with more filed on the later ones. */
const days = [30, 30, 30, 30, 60, 60, 1].map((n, i) => ({ ...day(`2026-12-${10 + i}`, n, n), steps: { body: n } }));

describe('a number that turns the wrong way after a release', () => {
  test('names the release when the days after are worse by more than a fifth', () => {
    const t = turnsOf(days, [{ version: '7.19.0', at: '', day: '2026-12-13' }], '2026-12-16');
    expect(t.map((x) => [x.metric, x.versions, x.before, x.after])).toEqual([['steps', ['7.19.0'], 30, 60]]);
  });
  test('fewer changes that name their work is a turn, and more items filed is none', () => {
    const named = days.map((d, i) => ({ ...d, steps: {}, changes: { made: 10, named: i < 4 ? 9 : 5 } }));
    expect(turnsOf(named, [{ version: '7.19.0', at: '', day: '2026-12-13' }], '2026-12-16').map((x) => x.metric)).toEqual(['named']);
  });
  test('never judges today, which is not over', () => {
    expect(turnsOf(days, [{ version: '7.19.1', at: '', day: '2026-12-15' }], '2026-12-16')).toEqual([]);
  });
  test('a number that got better is no turn', () => {
    expect(turnsOf([...days].reverse().map((d, i) => ({ ...d, day: days[i]!.day })), [{ version: '7.19.0', at: '', day: '2026-12-13' }], '2026-12-17').filter((x) => x.metric === 'steps')).toEqual([]);
  });
});

describe('what a card asks', () => {
  test('a question follows the asks its agent named, and an old one from an agent is unsorted, never a gate', () => {
    const q = (asks?: 'ruling' | 'choice' | 'yours' | 'yes', step?: boolean) => needOf({ form: 'question', lane: 'answer', who: { kind: 'agent', name: 'shop-agent', live: true } }, { ...(asks ? { asks } : {}), ...(step ? { step } : {}) });
    expect([q('ruling'), q('choice'), q('yours'), q(undefined, true), q(), q('yes')]).toEqual(['ruling', 'choice', 'step', 'step', 'unsorted', 'gate']);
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

test('steps show by what they needed, and one ended as not needed counts as a miss', () => {
  const s: Parameters<typeof frictionText>[0] = { zone: 'UTC', today: '2026-12-16', releases: [], turned: [], kinds: [], days: [{ ...day('2026-12-15', 0), steps: { body: 2, 'sign-in': 1, hands: 1 }, stepsEnded: { did: 1, 'not-needed': 2 } }] };
  const text = frictionText(s, null);
  expect(text).toContain('## Steps by what they needed');
  expect(text).toContain('- your body, being there: 2\n- your own sign-in: 1\n- hands (before ORC-2007): 1');
  expect(text).toContain('you ended 2 as not needed');
});

test("questions the hub asks itself stay out of the agents' rate", () => {
  const d = { ...day('2026-12-13', 0), typed: 10, items: { yours: 2, unsorted: 1, hub: 4281, person: 3 } };
  expect(metricOf('itemRate', d)).toBe(30);
});
