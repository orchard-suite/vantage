// upstream: t3code apps/web/src/components/Sidebar.logic.test.ts@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
import { describe, expect, it } from 'bun:test';
import type { ChatWork } from '../../../../hub/src/sprout/contract.ts';
import { isUnread, resolveStatusPill, windowTitleStatus, type StatusInput } from './status.ts';

describe('resolveStatusPill', () => {
  it('shows awaiting input and working whatever was seen', () => {
    expect(resolveStatusPill({ state: 'waiting', visitedAt: '2026-03-09T12:00:00.000Z' })?.label).toBe('Needs your answer');
    expect(resolveStatusPill({ state: 'working' })?.label).toBe('Working');
  });

  it('shows completed when there is an unseen completion', () => {
    expect(resolveStatusPill({ state: 'done', endedAt: '2026-03-09T12:00:00.000Z', visitedAt: '2026-03-09T11:00:00.000Z' })?.kind).toBe('completed');
    expect(resolveStatusPill({ state: 'done', endedAt: '2026-03-09T12:00:00.000Z', visitedAt: '2026-03-09T12:00:01.000Z' })).toBeNull();
  });

  it('shows failed, not completed, when the unseen turn failed', () => {
    const failed = { state: 'failed' as const, stateAt: '2026-03-09T12:00:00.000Z', endedAt: '2026-03-09T12:00:00.000Z' };
    expect(resolveStatusPill(failed)?.kind).toBe('failed');
    expect(isUnread(failed)).toBe(true);
    expect(resolveStatusPill({ ...failed, visitedAt: '2026-03-09T13:00:00.000Z' })).toBeNull();
  });

  it('speaks of the work the chat started where that is more pressing than its own turn, and of work that is done until it was seen', () => {
    const at = '2026-03-09T12:00:00.000Z';
    const work = (...stands: ChatWork['stand'][]): ChatWork[] => stands.map((stand, i) => ({ key: `SHOP-${i}`, title: 'The till', href: `/w/shop/work/SHOP-${i}`, stand, at }));
    const kind = (c: StatusInput) => resolveStatusPill(c)?.kind;
    const unread = { state: 'done' as const, endedAt: at };
    const seen = { ...unread, visitedAt: at };
    expect(kind({ state: 'working', work: work('answer') })).toBe('waiting');
    expect(kind({ ...unread, work: work('approval') })).toBe('approval');
    expect(kind({ ...unread, work: work('working') })).toBe('completed');
    expect(kind({ ...seen, work: work('working') })).toBe('working');
    expect(kind({ ...seen, visitedAt: '2026-03-09T11:59:00.000Z', endedAt: '2026-03-09T11:00:00.000Z', work: work('done', 'working') })).toBe('completed');
    expect(kind({ ...seen, work: work('done', 'working') })).toBe('working');
    expect(isUnread({ ...seen, work: work('done') })).toBe(false);
  });

  it('marks the page while a conversation needs the person', () => {
    expect(windowTitleStatus([{ state: 'done' }, { state: 'failed', stateAt: '2026-03-09T12:00:00.000Z' }])).toBe('failed');
    expect(windowTitleStatus([{ state: 'failed', stateAt: '2026-03-09T12:00:00.000Z' }, { state: 'waiting' }])).toBe('waiting');
    expect(windowTitleStatus([{ state: 'working' }])).toBeNull();
  });
});
