import { beforeEach, describe, expect, it } from 'bun:test';
import { setTimeZone } from '../../../../hub/src/day.ts';
import type { ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { adjacentAfterRemoval, deriveShelves, partitionList } from './sections.ts';

const NOW = '2026-03-09T12:00:00.000Z';
const conversation = (id: string, more: Partial<ConversationSummary> = {}): ConversationSummary => ({ id, title: id, state: 'done', model: 'harbor-large', mode: 'default', createdAt: '2026-03-09T10:00:00.000Z', updatedAt: '2026-03-09T10:00:00.000Z', seq: 1, ...more });

// The day is read in the hub's zone, which a frame test in the same process may have set to its reader's.
beforeEach(() => setTimeZone('UTC'));

describe("the list's sections", () => {
  it('pins, then the rest, then the snoozed soonest first, then the settled; side chats never', () => {
    const list = partitionList(
      [
        conversation('harbor'),
        conversation('shop', { pinnedAt: NOW, pinKey: 'n' }),
        conversation('till', { snoozedUntil: '2026-03-09T18:00:00.000Z', snoozedAt: NOW }),
        conversation('dock', { snoozedUntil: '2026-03-09T13:00:00.000Z', snoozedAt: NOW, pinnedAt: NOW }),
        conversation('lantern', { settledAt: NOW }),
        conversation('newer', { createdAt: '2026-03-09T11:00:00.000Z' }),
        conversation('aside', { side: true, forkedFrom: 'harbor' }),
      ],
      NOW,
    );
    expect(list.pinned.map((c) => c.id)).toEqual(['shop']);
    expect(list.active.map((c) => c.id)).toEqual(['newer', 'harbor']);
    expect(list.snoozed.map((c) => c.id)).toEqual(['dock', 'till']);
    expect(list.settled.map((c) => c.id)).toEqual(['lantern']);
    expect(list.ordered.map((c) => c.id)).toEqual(['shop', 'newer', 'harbor', 'dock', 'till', 'lantern']);
    expect(list.nextWakeAt).toBe('2026-03-09T13:00:00.000Z');
  });

  it("today's conversation sits above every section, pinned or not; an earlier day's sits among the rest", () => {
    const list = partitionList([conversation('pins', { pinnedAt: NOW, pinKey: 'n' }), conversation('today', { day: '2026-03-09', settledAt: NOW }), conversation('monday', { day: '2026-03-08' })], NOW);
    expect(list.today?.id).toBe('today');
    expect(list.ordered.map((c) => c.id)).toEqual(['today', 'pins', 'monday']);
    expect(list.settled).toEqual([]);
    expect(partitionList([conversation('monday', { day: '2026-03-08' })], NOW).today).toBeUndefined();
  });

  it('a snooze whose time came, and one woken by a question, are back where they were', () => {
    const list = partitionList([conversation('harbor', { snoozedUntil: '2026-03-09T11:00:00.000Z', snoozedAt: NOW }), conversation('shop', { state: 'waiting', stateAt: '2026-03-09T12:30:00.000Z', snoozedUntil: '2026-03-10T09:00:00.000Z', snoozedAt: NOW, pinnedAt: NOW })], '2026-03-09T13:00:00.000Z');
    expect(list.active.map((c) => c.id)).toEqual(['harbor']);
    expect(list.pinned.map((c) => c.id)).toEqual(['shop']);
  });
});

describe('the shelves', () => {
  const settled = Array.from({ length: 30 }, (_, i) => ({ id: `s${i}` }));
  it('show a page of the settled, and only the conversation on screen when closed', () => {
    const open = deriveShelves({ snoozed: [{ id: 'z' }], settled, snoozedExpanded: true, settledExpanded: true, shown: 's27', settledLimit: 10 });
    expect(open.visibleSettled.map((c) => c.id)).toEqual([...settled.slice(0, 10).map((c) => c.id), 's27']);
    expect(open.hiddenSettledCount).toBe(19);
    const closed = deriveShelves({ snoozed: [{ id: 'z' }], settled, snoozedExpanded: false, settledExpanded: false, shown: 's3', settledLimit: 10 });
    expect(closed.visibleSnoozed).toEqual([]);
    expect(closed.visibleSettled.map((c) => c.id)).toEqual(['s3']);
  });
});

describe('getting off a conversation that leaves the list', () => {
  const ordered = ['a', 'b', 'c', 'd'].map((id) => ({ id }));
  it('opens the next one below, skipping others leaving with it, else the one above', () => {
    expect(adjacentAfterRemoval(ordered, new Set(['b', 'c']), 'b')).toBe('d');
    expect(adjacentAfterRemoval(ordered, new Set(['c', 'd']), 'd')).toBe('b');
    expect(adjacentAfterRemoval(ordered, new Set(['a']), 'b')).toBe('b');
    expect(adjacentAfterRemoval([{ id: 'a' }], new Set(['a']), 'a')).toBeNull();
  });
});
