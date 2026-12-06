import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { measuredEndOffset, settleListScroll, startTimelinePositionRestore, type ScrollList } from './timeline-position-restore.ts';
import type { TimelineNavigation, TimelineViewport } from './timeline-viewport.ts';

/** Animation frames the test runs by hand, one at a time. */
const frames: FrameRequestCallback[] = [];
const globals = globalThis as { requestAnimationFrame?: unknown };
let realFrame: unknown;
beforeEach(() => {
  frames.length = 0;
  realFrame = globals.requestAnimationFrame;
  globals.requestAnimationFrame = (callback: FrameRequestCallback) => frames.push(callback);
});
afterEach(() => {
  globals.requestAnimationFrame = realFrame;
});

/** Runs frames until none is asked for, or `most` have run. */
async function run(most = 200): Promise<number> {
  let ran = 0;
  while (ran < most) {
    await Promise.resolve();
    await Promise.resolve();
    const next = frames.shift();
    if (!next) break;
    next(0);
    ran += 1;
  }
  return ran;
}

interface Box {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
  getBoundingClientRect(): { top: number };
}
const box = (fields: Partial<Box> = {}): Box => ({ scrollTop: 0, scrollHeight: 5_000, clientHeight: 800, getBoundingClientRect: () => ({ top: 0 }), ...fields });
const listOf = (element: Box, grow = 0): ScrollList => ({
  getScrollableNode: () => element as unknown as HTMLElement,
  scrollToOffset: async ({ offset }) => {
    element.scrollTop = offset;
    element.scrollHeight += grow;
  },
});

function viewportOf(element: Box) {
  const listeners = new Set<(navigation: TimelineNavigation) => void>();
  const heard: TimelineNavigation[] = [];
  let holds = 0;
  const viewport: TimelineViewport = {
    scrollNode: element as unknown as HTMLElement,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    navigate: ({ releasesFollow }) => {
      const navigation = { source: 'command', releasesFollow } as const;
      heard.push(navigation);
      for (const listener of [...listeners]) listener(navigation);
    },
    holdProgrammaticScroll: () => {
      holds += 1;
      return () => {
        holds -= 1;
      };
    },
    followReleased: () => undefined,
    onFollowReleased: () => () => undefined,
  };
  return { viewport, heard, holds: () => holds };
}

describe('settleListScroll', () => {
  test('hands off when a streaming reply keeps moving the end', async () => {
    // Every correction lands, then the reply grows before the next frame.
    const element = box();
    let settled = false;
    void settleListScroll(listOf(element, 40), measuredEndOffset, () => false).then(() => {
      settled = true;
    });
    expect(await run()).toBeLessThanOrEqual(61);
    await Promise.resolve();
    expect(settled).toBe(true);
  });

  test('stops once the view holds its target for two frames', async () => {
    const element = box();
    let settled = false;
    void settleListScroll(listOf(element), measuredEndOffset, () => false).then(() => {
      settled = true;
    });
    expect(await run()).toBe(3);
    await Promise.resolve();
    expect(settled).toBe(true);
    expect(element.scrollTop).toBe(4_200);
  });
});

describe('startTimelinePositionRestore', () => {
  const row = (top: number) => ({ getBoundingClientRect: () => ({ top }) }) as unknown as HTMLElement;

  test('a conversation with nothing remembered opens at its end', async () => {
    const element = box();
    const { viewport, heard, holds } = viewportOf(element);
    const positioned: (string | null)[] = [];
    startTimelinePositionRestore({ list: listOf(element), viewport, listIdentityKey: 'c1', rememberedPosition: undefined, rowElement: () => null, onPositioned: (key) => positioned.push(key) });
    expect(element.scrollTop).toBe(4_200);
    expect(holds()).toBe(1);
    await run();
    await Promise.resolve();
    expect(positioned).toEqual(['c1']);
    expect(heard).toEqual([]);
    expect(holds()).toBe(0);
  });

  test('a conversation left in its history opens at the row it was left at, and lets go of the end first', async () => {
    const element = box({ scrollTop: 0 });
    const { viewport, heard } = viewportOf(element);
    const positioned: (string | null)[] = [];
    // The saved row is drawn 1,500 down from the top of the view.
    startTimelinePositionRestore({ list: listOf(element), viewport, listIdentityKey: 'c1', rememberedPosition: { rowId: 'm4', offsetWithinRow: 30, scrollOffset: 900, atEnd: false }, rowElement: (id) => (id === 'm4' ? row(1_500 - element.scrollTop) : null), onPositioned: (key) => positioned.push(key) });
    expect(heard).toEqual([{ source: 'command', releasesFollow: true }]);
    expect(element.scrollTop).toBe(1_530);
    await run();
    await Promise.resolve();
    expect(positioned).toEqual(['c1']);
    expect(element.scrollTop).toBe(1_530);
  });

  test('a row that is gone falls back to how far the view was scrolled', () => {
    const element = box();
    const { viewport } = viewportOf(element);
    startTimelinePositionRestore({ list: listOf(element), viewport, listIdentityKey: 'c1', rememberedPosition: { rowId: 'gone', offsetWithinRow: 0, scrollOffset: 900, atEnd: false }, rowElement: () => null, onPositioned: () => undefined });
    expect(element.scrollTop).toBe(900);
  });

  test('the reader moving the view stops it where it is', async () => {
    const element = box();
    const { viewport, holds } = viewportOf(element);
    const positioned: (string | null)[] = [];
    startTimelinePositionRestore({ list: listOf(element, 40), viewport, listIdentityKey: 'c1', rememberedPosition: undefined, rowElement: () => null, onPositioned: (key) => positioned.push(key) });
    await run(3);
    viewport.navigate({ releasesFollow: true });
    expect(positioned).toEqual(['c1']);
    expect(holds()).toBe(0);
    const before = element.scrollTop;
    await run();
    expect(element.scrollTop).toBe(before);
    expect(positioned).toEqual(['c1']);
  });
});
