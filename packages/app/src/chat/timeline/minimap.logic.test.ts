// upstream: t3code timeline.minimap@6bf0941c9a070d2fedd63d683c51b645a20ec65d
import { withDom } from '../../testing/dom.ts';
import { describe, expect, it, test } from 'bun:test';
import { deriveTimelineMinimapItems, isTimelineMinimapTurnVisible, resolveTimelineMinimapCurrentIndex, resolveTimelineMinimapHitStrip, resolveTimelineMinimapIndexFromPointer, resolveTimelineMinimapMarkCount, resolveTimelineMinimapMarkIndex, resolveTimelineMinimapPreview, visibleRowRange } from './minimap.logic.ts';
import type { TimelineRow } from './rows.ts';
import { serializeQuote } from '../../../../hub/src/sprout/quotes.ts';

withDom();

const at = '2026-10-01T00:00:00Z';
const user = (id: string, text: string): TimelineRow => ({ kind: 'message', role: 'user', id, text, at, delivery: 'sent', groupedWithPrevious: false, groupedWithNext: false });
const answer = (id: string, text: string): TimelineRow => ({ kind: 'message', role: 'assistant', id, text, at, streaming: false, showMeta: true, stopped: false });

describe('deriveTimelineMinimapItems', () => {
  it("takes one item per message the person sent, with the turn's last answer", () => {
    const items = deriveTimelineMinimapItems([user('u1', 'First'), answer('a1', 'Looking.'), answer('a2', 'Done.'), user('u2', 'Second'), { kind: 'working', id: 'w', since: null }]);
    expect(items).toEqual([
      { id: 'u1', rowIndex: 0, userText: 'First', assistantText: 'Done.' },
      { id: 'u2', rowIndex: 3, userText: 'Second', assistantText: null },
    ]);
  });
});

describe('a blank later answer', () => {
  it("keeps the turn's reply when a later answer is blank", () => {
    const items = deriveTimelineMinimapItems([user('u1', 'First'), answer('a1', 'Done.'), answer('a2', '  \n')]);
    expect(items[0]?.assistantText).toBe('Done.');
  });
});

describe('resolveTimelineMinimapPreview', () => {
  it("previews a quote and a link in the person's message as their text", () => {
    const quote = serializeQuote({ version: 1, conversationId: 'c-1', messageId: 't1:0', text: 'The cache misses on a cold start.', start: 0, end: 33, prefix: '', suffix: '' });
    const preview = resolveTimelineMinimapPreview({ id: 'turn-1', rowIndex: 0, userText: `${quote}\nWhere do [the docs](https://example.com/docs) cover this?`, assistantText: null });
    expect(preview?.userText).toBe('The cache misses on a cold start. Where do the docs cover this?');
  });
  it('previews a conversation autolink as prose, not its address', () => {
    const preview = resolveTimelineMinimapPreview({ id: 'turn-1', rowIndex: 0, userText: null, assistantText: 'Started <https://hub.example/sprout/c1> and [Fix CI](https://hub.example/sprout/c2).' });
    expect(preview?.assistantText).toBe('Started a conversation and Fix CI.');
  });

  it("runs a tight list item's inline text together, as in a paragraph", () => {
    const preview = resolveTimelineMinimapPreview({ id: 'turn-1', rowIndex: 0, userText: null, assistantText: 'Done:\n\n- **Cache**: warm on start.\n- Run `vp test`, then [ship](https://example.com/ship).' });
    expect(preview?.assistantText).toBe('Done: Cache: warm on start. Run vp test, then ship.');
    const nested = resolveTimelineMinimapPreview({ id: 'turn-1', rowIndex: 0, userText: null, assistantText: '- **One**\n  - two\n\n  three\n- ```\n  four\n  ```' });
    expect(nested?.assistantText).toBe('One two three four');
  });

  it('does not split a surrogate pair at the preview slice boundary', () => {
    const linkStart = '[Build log](https://example.com/builds/1042/log?sig=';
    const linkEnd = ') ';
    const pad = 'a'.repeat(1_499 - linkStart.length - linkEnd.length);
    const preview = resolveTimelineMinimapPreview({ id: 'turn-1', rowIndex: 0, userText: `${linkStart}${pad}${linkEnd}🎉 the release build passed`, assistantText: null });
    expect(preview?.userText).toBe('Build log');
  });

  it('keeps single tildes as the message bubble shows them', () => {
    const preview = resolveTimelineMinimapPreview({ id: 'turn-1', rowIndex: 0, userText: 'Deploy takes 2~3 days, review 4~5 days', assistantText: null });
    expect(preview?.userText).toBe('Deploy takes 2~3 days, review 4~5 days');
  });

  it('keeps angle-bracket text literal in user messages', () => {
    const preview = resolveTimelineMinimapPreview({ id: 'turn-1', rowIndex: 0, userText: 'Fix <Button> focus and Promise<string> handling', assistantText: null });
    expect(preview?.userText).toBe('Fix <Button> focus and Promise<string> handling');
  });
});

describe('resolveTimelineMinimapHitStrip', () => {
  test.each([
    { gutter: 256, left: 32, width: 40 },
    { gutter: 48, left: 32, width: 16 },
    { gutter: 32, left: 0, width: 8 },
    { gutter: 24, left: 0, width: 8 },
    { gutter: 6, left: 0, width: 6 },
    { gutter: 0, left: 0, width: 0 },
    { gutter: -4, left: 0, width: 0 },
  ])('keeps the minimap inside a $gutter px gutter', ({ gutter, left, width }) => {
    expect(resolveTimelineMinimapHitStrip(gutter)).toEqual({ left, width });
  });
});

describe('isTimelineMinimapTurnVisible', () => {
  it('keeps a turn lit while only its reply is on screen', () => {
    expect(isTimelineMinimapTurnVisible(10, 500, 200, 210)).toBe(true);
    expect(isTimelineMinimapTurnVisible(500, undefined, 600, 610)).toBe(true);
    expect(isTimelineMinimapTurnVisible(500, undefined, 200, 210)).toBe(false);
    expect(isTimelineMinimapTurnVisible(10, 500, 500, 510)).toBe(false);
    expect(isTimelineMinimapTurnVisible(10, 500, null, null)).toBe(false);
  });
});

describe('the rail', () => {
  it('groups neighbours onto one strip when the rail is short', () => {
    expect(resolveTimelineMinimapMarkCount(100, 0)).toBe(100);
    expect(resolveTimelineMinimapMarkCount(100, 50)).toBe(11);
    expect(resolveTimelineMinimapMarkIndex(99, 100, 11)).toBe(10);
    expect(resolveTimelineMinimapMarkIndex(3, 5, 5)).toBe(3);
  });

  it('reads the item under the pointer', () => {
    expect(resolveTimelineMinimapIndexFromPointer({ itemCount: 5, railTop: 100, railHeight: 40, pointerY: 120 })).toBe(2);
    expect(resolveTimelineMinimapIndexFromPointer({ itemCount: 5, railTop: 100, railHeight: 40, pointerY: 0 })).toBe(0);
    expect(resolveTimelineMinimapIndexFromPointer({ itemCount: 0, railTop: 100, railHeight: 40, pointerY: 120 })).toBeNull();
  });

  it('names the first message in view, else the turn being read', () => {
    expect(resolveTimelineMinimapCurrentIndex({ visibleStart: 4, visibleEnd: 9, rowIndices: [0, 5, 12] })).toBe(1);
    expect(resolveTimelineMinimapCurrentIndex({ visibleStart: 6, visibleEnd: 9, rowIndices: [0, 5, 12] })).toBe(1);
    expect(resolveTimelineMinimapCurrentIndex({ visibleStart: 13, visibleEnd: 20, rowIndices: [0, 5, 12] })).toBe(2);
    expect(resolveTimelineMinimapCurrentIndex({ visibleStart: null, visibleEnd: null, rowIndices: [0] })).toBeNull();
  });

  it('finds the rows between the top and bottom of the view', () => {
    const rows = [{ top: 0, bottom: 100 }, { top: 100, bottom: 200 }, { top: 200, bottom: 300 }, { top: 300, bottom: 300 }];
    expect(visibleRowRange(rows, 150, 250)).toEqual({ start: 1, end: 2 });
    expect(visibleRowRange(rows, 400, 500)).toEqual({ start: null, end: null });
  });
});
