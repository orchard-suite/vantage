// upstream: t3code timeline.minimap@6bf0941c9a070d2fedd63d683c51b645a20ec65d
import { withDom } from '../../testing/dom.ts';
import { describe, expect, it, test } from 'bun:test';
import { deriveTimelineMinimapItems, resolveTimelineMinimapIndexFromPointer, resolveTimelineMinimapPreview, visibleRowRange } from './minimap.logic.ts';
import type { TimelineRow } from './rows.ts';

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

describe('resolveTimelineMinimapPreview', () => {

  it('does not split a surrogate pair at the preview slice boundary', () => {
    const linkStart = '[Build log](https://example.com/builds/1042/log?sig=';
    const linkEnd = ') ';
    const pad = 'a'.repeat(1_499 - linkStart.length - linkEnd.length);
    const preview = resolveTimelineMinimapPreview({ id: 'turn-1', rowIndex: 0, userText: `${linkStart}${pad}${linkEnd}🎉 the release build passed`, assistantText: null });
    expect(preview?.userText).toBe('Build log');
  });

  it('keeps angle-bracket text literal in user messages', () => {
    const preview = resolveTimelineMinimapPreview({ id: 'turn-1', rowIndex: 0, userText: 'Fix <Button> focus and Promise<string> handling', assistantText: null });
    expect(preview?.userText).toBe('Fix <Button> focus and Promise<string> handling');
  });
});

describe('the rail', () => {

  it('reads the item under the pointer', () => {
    expect(resolveTimelineMinimapIndexFromPointer({ itemCount: 5, railTop: 100, railHeight: 40, pointerY: 120 })).toBe(2);
    expect(resolveTimelineMinimapIndexFromPointer({ itemCount: 5, railTop: 100, railHeight: 40, pointerY: 0 })).toBe(0);
    expect(resolveTimelineMinimapIndexFromPointer({ itemCount: 0, railTop: 100, railHeight: 40, pointerY: 120 })).toBeNull();
  });

  it('finds the rows between the top and bottom of the view', () => {
    const rows = [{ top: 0, bottom: 100 }, { top: 100, bottom: 200 }, { top: 200, bottom: 300 }, { top: 300, bottom: 300 }];
    expect(visibleRowRange(rows, 150, 250)).toEqual({ start: 1, end: 2 });
    expect(visibleRowRange(rows, 400, 500)).toEqual({ start: null, end: null });
  });
});
