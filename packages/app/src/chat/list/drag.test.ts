// upstream: t3code apps/web/src/components/Sidebar.logic.test.ts@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
import { describe, expect, it } from 'bun:test';
import type { ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { applyChange, dropChanges, insertAt, planDrop, resolveDropVerb } from './drag.ts';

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
    const out = planDrop({ moved: 'harbor', from: 'pinned', to: 'active', order: ['dock', 'harbor'], pinnedOrder: ['harbor'], pinnedKeys: keys({ harbor: 'g' }), activeOrder: ['dock'], activeKeys: keys({ dock: '0abn' }), now: Date.parse('2026-03-09T12:00:00.000Z') });
    const [moved] = dropChanges(out, 'harbor');
    expect(moved!.change.pinned).toBe(false);
    expect(moved!.change.activeKey! > '0abn').toBe(true);
  });

  it('a drop on the settled shelf settles; out of it, or out of the snoozed, brings it back', () => {
    expect(dropChanges(planDrop({ moved: 'till', from: 'active', to: 'settled', order: [], pinnedOrder: [], pinnedKeys: keys({}), activeOrder: [], activeKeys: keys({}) }), 'till')).toEqual([{ id: 'till', change: { settled: true, pinned: false, activeKey: null, snoozedUntil: null } }]);
    const back = planDrop({ moved: 'till', from: 'snoozed', to: 'active', order: ['till'], pinnedOrder: [], pinnedKeys: keys({}), activeOrder: [], activeKeys: keys({}) });
    expect(dropChanges(back, 'till')[0]!.change.snoozedUntil).toBeNull();
  });

  it('shows a change at once as the hub will keep it', () => {
    const c: ConversationSummary = { id: 'shop', title: 'Shop', state: 'done', model: 'harbor-large', mode: 'default', createdAt: 'x', updatedAt: 'x', seq: 1, settledAt: '2026-03-09T10:00:00.000Z', pinKey: 'g', pinnedAt: 'x', endedAt: '2026-03-09T11:00:00.000Z' };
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
