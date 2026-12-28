// upstream: t3code apps/web/src/components/Sidebar.logic.test.ts@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
import { describe, expect, it } from 'bun:test';
import { setTimeZone } from '../../../../hub/src/day.ts';
import type { ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { applyChange, dayDrop, dropChanges, insertAt, planDrop, resolveDropVerb } from './drag.ts';
import { groupByDay } from './sections.ts';
import { sortActive } from './sort.ts';

const keys = (entries: Record<string, string | undefined>) => new Map(Object.entries(entries));

describe('dragging in the list', () => {
  it('names what a drop into another section does, and never drops onto the snoozed', () => {
    expect(resolveDropVerb('active', 'pinned')).toBe('pin');
    expect(resolveDropVerb('pinned', 'active')).toBe('unpin');
    expect(resolveDropVerb('settled', 'active')).toBe('unsettle');
    expect(resolveDropVerb('snoozed', 'active')).toBe('wake');
    expect(resolveDropVerb('active', 'settled')).toBe('settle');
    expect(resolveDropVerb('active', 'snoozed')).toBeNull();
    expect(resolveDropVerb('active', 'active')).toBeNull();
  });

  it('moving among the pins writes only the one moved', () => {
    const pinnedKeys = keys({ harbor: 'g', shop: 'n', till: 't' });
    const order = insertAt(['harbor', 'shop', 'till'], 'till', 0);
    const plan = planDrop({ moved: 'till', from: 'pinned', to: 'pinned', order, pinnedOrder: ['harbor', 'shop', 'till'], pinnedKeys, activeOrder: [], activeKeys: keys({}) });
    expect(plan.kind).toBe('reorder-pinned');
    const changes = dropChanges(plan, 'till');
    expect(changes).toHaveLength(1);
    expect(changes[0]!.id).toBe('till');
    expect(changes[0]!.change.pinKey! < 'g').toBe(true);
    expect(planDrop({ moved: 'till', from: 'pinned', to: 'pinned', order: ['harbor', 'shop', 'till'], pinnedOrder: ['harbor', 'shop', 'till'], pinnedKeys, activeOrder: [], activeKeys: keys({}) })).toEqual({ kind: 'none' });
  });

  it('a drop into the pins pins it in place; out of them, unpins and places it among the rest', () => {
    const pin = planDrop({ moved: 'dock', from: 'active', to: 'pinned', order: ['harbor', 'dock'], pinnedOrder: ['harbor'], pinnedKeys: keys({ harbor: 'g' }), activeOrder: ['dock'], activeKeys: keys({}) });
    const [pinned] = dropChanges(pin, 'dock');
    expect(pinned!.change.pinned).toBe(true);
    expect(pinned!.change.pinKey! > 'g').toBe(true);
    const out = planDrop({ moved: 'harbor', from: 'pinned', to: 'active', order: ['dock', 'harbor'], pinnedOrder: ['harbor'], pinnedKeys: keys({ harbor: 'g' }), activeOrder: ['dock'], activeKeys: keys({ dock: '0abn' }) });
    const [moved] = dropChanges(out, 'harbor');
    expect(moved!.change.pinned).toBe(false);
    expect(moved!.change.activeKey! > '0abn').toBe(true);
  });

  it("a drop into a day stays in that day, at either end of it, and writes only the one moved", () => {
    setTimeZone('America/Chicago');
    const now = '2026-03-09T18:00:00.000Z';
    const row = (id: string, sentAt: string): ConversationSummary => ({ id, title: id, state: 'done', model: 'harbor-large', host: 'sandbox', createdAt: '2026-03-01T10:00:00.000Z', updatedAt: sentAt, sentAt, seq: 1 });
    const active = [row('harbor', '2026-03-09T17:00:00.000Z'), row('shop', '2026-03-09T01:00:00.000Z'), row('till', '2026-03-08T20:00:00.000Z'), row('dock', '2026-03-07T20:00:00.000Z')];
    const groups = groupByDay(active, now);
    expect(groups.map((g) => [g.label, g.conversations.map((c) => c.id)])).toEqual([['Today', ['harbor']], ['Yesterday', ['shop', 'till']], ['Saturday', ['dock']]]);
    const cases = [[0, 'dock', 0], [1, 'dock', 0], [1, 'harbor', 1], [1, 'harbor', 2], [1, 'till', 0], [2, 'harbor', 1]] as const;
    for (const [day, moved, index] of cases) {
      const changes = dropChanges(planDrop({ moved, from: 'active', to: 'active', pinnedOrder: [], pinnedKeys: keys({}), ...dayDrop(groups[day]!, moved, index) }), moved);
      expect(changes.map((c) => c.id)).toEqual([moved]);
      const after = groupByDay(sortActive(active.map((c) => (c.id === moved ? applyChange(c, changes[0]!.change, now) : c))), now).find((g) => g.day === groups[day]!.day)!;
      expect(after.conversations.map((c) => c.id)).toEqual(insertAt(groups[day]!.conversations.map((c) => c.id), moved, index));
    }
    setTimeZone('UTC');
  });

  it('a drop on the settled shelf settles; out of it, or out of the snoozed, brings it back', () => {
    expect(dropChanges(planDrop({ moved: 'till', from: 'active', to: 'settled', order: [], pinnedOrder: [], pinnedKeys: keys({}), activeOrder: [], activeKeys: keys({}) }), 'till')).toEqual([{ id: 'till', change: { settled: true, pinned: false, activeKey: null, snoozedUntil: null } }]);
    const back = planDrop({ moved: 'till', from: 'snoozed', to: 'active', order: ['till'], pinnedOrder: [], pinnedKeys: keys({}), activeOrder: [], activeKeys: keys({}) });
    expect(dropChanges(back, 'till')[0]!.change.snoozedUntil).toBeNull();
  });

  it('shows a change at once as the hub will keep it', () => {
    const c: ConversationSummary = { id: 'shop', title: 'Shop', state: 'done', model: 'harbor-large', host: 'sandbox', createdAt: 'x', updatedAt: 'x', seq: 1, settledAt: '2026-03-09T10:00:00.000Z', pinKey: 'g', pinnedAt: 'x', endedAt: '2026-03-09T11:00:00.000Z' };
    const now = '2026-03-09T12:00:00.000Z';
    const back = applyChange(c, { settled: false, pinned: false, snoozedUntil: '2026-03-10T09:00:00.000Z', visited: 'unread' }, now);
    expect(back.settledAt).toBeUndefined();
    expect(back.unsettledAt).toBe(now);
    expect(back.pinnedAt).toBeUndefined();
    expect(back.pinKey).toBeUndefined();
    expect(back.snoozedAt).toBe(now);
    expect(back.visitedAt).toBe('2026-03-09T10:59:59.999Z');
  });
});
