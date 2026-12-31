/** The page a message carries, as Sprout reads it (VAN-5042 point 10). */
import { describe, expect, test } from 'bun:test';
import { withPlace } from './instructions.ts';
import { isPageRef, PAGE_LIMITS, pageLine, type PageRef } from './page-ref.ts';

const ITEM: PageRef = {
  href: '/w/harbor/work/HAR-12',
  title: 'Fix the dock lights',
  things: [{ kind: 'item', title: 'Fix the dock lights', address: 'HAR-12' }],
  selected: 'berth four',
  acts: [
    { act: 'go', says: 'scroll to a heading', targets: ['Done when'] },
    { act: 'mark', says: 'light a passage, by its exact words' },
  ],
};

describe('the page a message carries', () => {
  test('Sprout reads its things, the words selected, and the acts open on it', () => {
    expect(pageLine(ITEM).split('\n')).toEqual([
      '[On the page "Fix the dock lights" (/w/harbor/work/HAR-12)]',
      '[On it: item "Fix the dock lights" (HAR-12)]',
      '[Selected: "berth four"]',
      '[show_on_page acts here: go: scroll to a heading ["Done when"]; mark: light a passage, by its exact words]',
    ]);
    expect(withPlace('What is left?', { day: { at: new Date('2026-12-09T15:00:00Z'), zone: 'America/Chicago' }, page: ITEM })).toMatch(/\[Selected: "berth four"\]\n\[show_on_page[^\n]*\]\n\nWhat is left\?$/);
    // On a machine that holds only the hub's tools, the same acts are taken by the hub's door.
    expect(pageLine(ITEM, 'door')).toMatch(/\[Acts on this page, each taken with vantage_tool [^\n]*"vantage_show_on_page"[^\n]*: go: scroll to a heading \["Done when"\]; mark: light a passage, by its exact words\]$/);
    // A bare page reads as it always did.
    expect(pageLine({ href: '/', title: 'Inbox' })).toBe('[On the page "Inbox" (/)]');
  });

  test('a stored page holds no more than its limits, and only the acts there are', () => {
    expect(isPageRef(ITEM)).toBe(true);
    expect(isPageRef(undefined)).toBe(true);
    expect(isPageRef({ ...ITEM, things: Array.from({ length: PAGE_LIMITS.things + 1 }, () => ITEM.things![0]) })).toBe(false);
    expect(isPageRef({ ...ITEM, acts: [{ act: 'delete', says: 'drop it' }] })).toBe(false);
    expect(isPageRef({ ...ITEM, selected: 'x'.repeat(PAGE_LIMITS.selected + 1) })).toBe(false);
  });
});
