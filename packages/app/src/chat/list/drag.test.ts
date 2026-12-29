// upstream: t3code apps/web/src/components/Sidebar.logic.test.ts@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
import { describe, expect, it } from 'bun:test';
import type { ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { applyChange, dropChanges, planDrop } from './drag.ts';

const keys = (entries: Record<string, string | undefined>) => new Map(Object.entries(entries));

describe('dragging in the list', () => {
  it('moving among the pins writes only the one moved', () => {
    const pins = { pinnedOrder: ['harbor', 'shop', 'till'], pinnedKeys: keys({ harbor: 'g', shop: 'n', till: 't' }) };
    const changes = dropChanges(planDrop({ moved: 'till', from: 'pinned', to: 'pinned', index: 0, ...pins }), 'till');
    expect(changes).toHaveLength(1);
    expect(changes[0]!.id).toBe('till');
    expect(changes[0]!.change.pinKey! < 'g').toBe(true);
    expect(planDrop({ moved: 'till', from: 'pinned', to: 'pinned', index: 2, ...pins })).toEqual({ kind: 'none' });
  });

  it('a drop into the pins pins it in place', () => {
    const [pinned] = dropChanges(planDrop({ moved: 'dock', from: 'active', to: 'pinned', index: 1, pinnedOrder: ['harbor'], pinnedKeys: keys({ harbor: 'g' }) }), 'dock');
    expect(pinned!.change).toMatchObject({ pinned: true, settled: false, snoozedUntil: null });
    expect(pinned!.change.pinKey! > 'g').toBe(true);
  });

  it('a drop on the settled shelf settles, and one onto the spaces brings it back from where it was and nothing more', () => {
    const drop = (from: 'pinned' | 'active' | 'snoozed' | 'settled', to: 'active' | 'settled') => dropChanges(planDrop({ moved: 'till', from, to, index: 0, pinnedOrder: [], pinnedKeys: keys({}) }), 'till').map((c) => c.change);
    expect(drop('active', 'settled')).toEqual([{ settled: true, pinned: false, snoozedUntil: null }]);
    expect(drop('snoozed', 'active')).toEqual([{ snoozedUntil: null }]);
    expect(drop('settled', 'active')).toEqual([{ settled: false }]);
    expect(drop('pinned', 'active')).toEqual([{ pinned: false }]);
    expect(drop('active', 'active')).toEqual([]);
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
