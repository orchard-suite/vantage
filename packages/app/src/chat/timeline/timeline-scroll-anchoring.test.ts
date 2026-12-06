import { describe, expect, test } from 'bun:test';
import { anchoredEndSpace, forgetTimelinePosition, observeTimelineRun, readTimelinePosition, rememberTimelinePosition, timelineContentOverflowsViewport } from './timeline-scroll-anchoring.ts';

describe('observeTimelineRun', () => {
  const existing = { threadKey: 'conversation', hydrated: true, runId: 'existing-run', queued: false, messageId: 'existing-message' };
  const next = { ...existing, runId: 'new-run', messageId: 'new-message' };

  test('does not mistake delayed hydration for a newly started turn', () => {
    const loading = { ...existing, hydrated: false, runId: null, messageId: null };
    const opened = observeTimelineRun(null, loading);
    const stillLoading = observeTimelineRun(opened.observation, loading);
    const hydrated = observeTimelineRun(stillLoading.observation, existing);
    expect(hydrated.anchorMessageId).toBeNull();
    expect(observeTimelineRun(hydrated.observation, next).anchorMessageId).toBe(next.messageId);
  });

  test("waits for a new run's user message and frames it only once", () => {
    const opened = observeTimelineRun(null, existing);
    const waiting = observeTimelineRun(opened.observation, { ...next, messageId: null });
    expect(waiting.anchorMessageId).toBeNull();
    const ready = observeTimelineRun(waiting.observation, next);
    expect(ready.anchorMessageId).toBe(next.messageId);
    expect(observeTimelineRun(ready.observation, next).anchorMessageId).toBeNull();
  });

  test('waits for a queued run to start before framing it', () => {
    const opened = observeTimelineRun(null, { ...existing, queued: true });
    expect(opened.anchorMessageId).toBeNull();
    expect(observeTimelineRun(opened.observation, existing).anchorMessageId).toBe(existing.messageId);
  });

  test('another conversation starts over', () => {
    const opened = observeTimelineRun(null, existing);
    expect(observeTimelineRun(opened.observation, { ...next, threadKey: 'other' }).anchorMessageId).toBeNull();
  });
});

describe('whether the rows reach past the view', () => {
  const room = { composerInset: 100, anchorOffset: 24 };

  test('counts the room the message box takes', () => {
    expect(timelineContentOverflowsViewport({ contentEnd: 470, scrollLength: 600 }, room)).toBe(false);
    expect(timelineContentOverflowsViewport({ contentEnd: 480, scrollLength: 600 }, room)).toBe(true);
  });

  test('no rows, or a view not yet measured, fits', () => {
    expect(timelineContentOverflowsViewport(undefined, room)).toBe(false);
    expect(timelineContentOverflowsViewport({ contentEnd: null, scrollLength: 600 }, room)).toBe(false);
    expect(timelineContentOverflowsViewport({ contentEnd: 900, scrollLength: 0 }, room)).toBe(false);
  });
});

describe('the room under a framed message', () => {
  const view = { scrollLength: 600, endPadding: 124, anchorOffset: 24 };

  test('lets the message sit near the top while the answer is short', () => {
    // The message starts 1000 down, and the rows end at 1100: scrolled to the end, it sits 24 from the top.
    const space = anchoredEndSpace({ ...view, anchorTop: 1000, contentEnd: 1100 });
    expect(space).toBe(352);
    expect(1100 + view.endPadding + space - view.scrollLength).toBe(1000 - view.anchorOffset);
  });

  test('shrinks as the answer grows, and is gone once it fills the view', () => {
    expect(anchoredEndSpace({ ...view, anchorTop: 1000, contentEnd: 1300 })).toBe(152);
    expect(anchoredEndSpace({ ...view, anchorTop: 1000, contentEnd: 1452 })).toBe(0);
    expect(anchoredEndSpace({ ...view, anchorTop: 1000, contentEnd: 4000 })).toBe(0);
    expect(anchoredEndSpace({ ...view, anchorTop: Number.NaN, contentEnd: 4000 })).toBe(0);
  });
});

describe('where a conversation was left', () => {
  const position = { rowId: 'm1', offsetWithinRow: 12, scrollOffset: 340, atEnd: false };

  test('is kept as it was, and reads as the end while the reader followed it', () => {
    rememberTimelinePosition('c1', position, false);
    expect(readTimelinePosition('c1')).toEqual(position);
    rememberTimelinePosition('c1', position, true);
    expect(readTimelinePosition('c1')).toEqual({ ...position, atEnd: true });
    forgetTimelinePosition('c1');
    expect(readTimelinePosition('c1')).toBeUndefined();
  });

  test('keeps the newest hundred', () => {
    for (let i = 0; i <= 100; i += 1) rememberTimelinePosition(`many-${i}`, position, false);
    expect(readTimelinePosition('many-0')).toBeUndefined();
    expect(readTimelinePosition('many-1')).toEqual(position);
    // One read again is the newest, so it outlasts those remembered before it.
    rememberTimelinePosition('many-1', position, false);
    rememberTimelinePosition('many-101', position, false);
    expect(readTimelinePosition('many-1')).toEqual(position);
    expect(readTimelinePosition('many-2')).toBeUndefined();
    for (let i = 0; i <= 101; i += 1) forgetTimelinePosition(`many-${i}`);
  });
});
