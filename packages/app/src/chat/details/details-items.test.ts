// upstream: t3code apps/web/src/components/chat/threadDetailsItems.test.ts@7d506d4d63e9dedb4fa6feee44b38ed2ed41436b
import { describe, expect, it } from 'bun:test';
import { moveThreadDetailsBlock, resolveThreadDetailsOrder, resolveThreadDetailsVisibility, setThreadDetailsItem, THREAD_DETAILS_ITEMS } from './details-items.ts';

describe('thread details items', () => {
  it('resolves each item from its override, or its default, and ignores ids it does not know', () => {
    const visibility = resolveThreadDetailsVisibility({ items: { usage: true, retired: false, lineage: false } });
    expect(visibility.usage).toBe(true);
    expect(visibility.context).toBe(false);
    expect(visibility.lineage).toBe(false);
    expect(visibility.sideChats).toBe(true);
    expect('retired' in visibility).toBe(false);
  });

  it('keeps only a choice that differs from the default', () => {
    const usage = THREAD_DETAILS_ITEMS.find((item) => item.id === 'usage')!;
    const on = setThreadDetailsItem({ items: {} }, usage, true);
    expect(on).toEqual({ usage: true });
    expect(setThreadDetailsItem({ items: on }, usage, false)).toEqual({});
  });

  it('orders blocks from the saved list, keeping unknown ids out and missing ones near their default neighbor', () => {
    expect(resolveThreadDetailsOrder({ order: ['usage', 'retired', 'relationships', 'usage'] })).toEqual(['usage', 'context', 'relationships', 'issues', 'tasks']);
  });

  it('saves an order equal to the default as empty', () => {
    const order = resolveThreadDetailsOrder({ order: [] });
    const moved = moveThreadDetailsBlock(order, 'usage', 'relationships');
    expect(moved[0]).toBe('usage');
    expect(moveThreadDetailsBlock(resolveThreadDetailsOrder({ order: moved }), 'usage', 'tasks')).toEqual([]);
    expect(moveThreadDetailsBlock(order, 'relationships', 'issues').slice(0, 2)).toEqual(['issues', 'relationships']);
  });
});
