import { describe, expect, it } from 'bun:test';
import type { ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { awayWords, dotOf, foldRows, groupBySpace, NO_SPACE, placeOf, placeSpace } from './turns.ts';

const NOW = '2026-03-09T12:00:00.000Z';
const ago = (minutes: number): string => new Date(Date.parse(NOW) - minutes * 60_000).toISOString();
const HARBOR = { slug: 'harbor', name: 'Harbor' };
const SHOP = { slug: 'shop', name: 'Shop' };
/** A chat that last moved `minutes` ago, seen since unless `more` says otherwise. */
const chat = (id: string, minutes: number, more: Partial<ConversationSummary> = {}): ConversationSummary => ({ id, title: id, state: 'done', model: 'harbor-large', host: 'sandbox', createdAt: ago(9000), updatedAt: ago(minutes), sentAt: ago(minutes), visitedAt: NOW, seq: 1, space: HARBOR, ...more });
const done = (id: string, minutes: number): ConversationSummary => chat(id, minutes, { endedAt: ago(minutes), visitedAt: ago(minutes + 5) });
const step = (id: string, minutes: number, stand: NonNullable<ConversationSummary['mark']>['stand']): ConversationSummary => chat(id, minutes, { mark: { key: 'SHOP-12', href: '/i/SHOP-12', title: id, works: 'step', ...(stand ? { stand } : {}) } });

const ids = (list: readonly ConversationSummary[]): string[] => list.map((c) => c.id);

describe('the order in a space', () => {
  const list = [
    chat('quiet-old', 500),
    chat('working', 1, { state: 'working' }),
    step('theirs', 2, { kind: 'paused', theirs: true, needs: 'an answer' }),
    done('done', 40),
    step('paused', 300, { kind: 'paused' }),
    chat('asked-new', 5, { state: 'waiting' }),
    chat('quiet-new', 10),
    step('approve-old', 90, { kind: 'approval' }),
    chat('woke', 700, { visitedAt: ago(600), snoozedAt: ago(650), snoozedUntil: ago(20) }),
  ];
  const [group] = groupBySpace(list, NOW, []);

  it('puts what needs the person first, longest waiting on top, then paused, done, and quiet; what goes on by itself is apart', () => {
    expect(ids(group!.rows)).toEqual(['approve-old', 'woke', 'asked-new', 'paused', 'done', 'quiet-new', 'quiet-old']);
    expect(ids(group!.away)).toEqual(['theirs', 'working']);
    expect(awayWords(group!.away, NOW)).toBe('1 working, 1 waiting');
  });

  it('keeps each row in its place while they are held, and a new one still finds its own', () => {
    const held = new Map(list.map((c) => [c.id, placeOf(c, NOW)]));
    const moved = [...list.map((c) => (c.id === 'asked-new' ? chat('asked-new', 0) : c)), chat('brand-new', 0, { state: 'waiting' })];
    expect(ids(groupBySpace(moved, NOW, [], held)[0]!.rows)).toEqual(['approve-old', 'woke', 'asked-new', 'brand-new', 'paused', 'done', 'quiet-new', 'quiet-old']);
    expect(ids(groupBySpace(moved, NOW, [])[0]!.rows).indexOf('asked-new')).toBe(5);
  });

  it('holds back what is past six rows, never the one on screen, and says the most pressing thing held back', () => {
    const { seen, hidden } = foldRows(group!.rows, false, 'quiet-old');
    expect([seen.length, hidden.length]).toEqual([7, 0]);
    const rest = foldRows([...group!.rows, done('late', 800)], false, null).hidden;
    expect(ids(rest)).toEqual(['quiet-old', 'late']);
    expect(dotOf(rest, NOW)).toBe('done');
  });
});

describe('the order of the spaces', () => {
  const { space: _, ...homeless } = chat('a', 1);
  const at = (order: readonly string[]) => groupBySpace([homeless, chat('b', 2, { space: SHOP }), chat('c', 3), chat('d', 4, { space: { slug: 'quay', name: 'Quay' } })], NOW, order).map((g) => g.key);

  it('is the one the person dragged them to, then by name, and no space is always last', () => {
    expect(at([])).toEqual(['harbor', 'quay', 'shop', NO_SPACE]);
    expect(at(['shop'])).toEqual(['shop', 'harbor', 'quay', NO_SPACE]);
  });

  it('a drag places one and keeps the place of a space with nothing in it now', () => {
    const shown = ['harbor', 'quay', 'shop', NO_SPACE];
    const order = placeSpace(['till'], shown, 'shop', 'harbor');
    expect(order).toEqual(['till', 'shop', 'harbor', 'quay']);
    expect(at(order)).toEqual(['shop', 'harbor', 'quay', NO_SPACE]);
    expect(placeSpace(order, shown, 'shop', NO_SPACE)).toEqual(['till', 'harbor', 'quay', 'shop']);
  });
});
