import { describe, expect, test } from "bun:test";

import { createPageScrollController, getTimelinePageScrollKey } from "./page-scroll-controller.ts";

describe("page scroll helpers", () => {
  const composerPageScrollEvent = (
    overrides: Partial<Parameters<typeof getTimelinePageScrollKey>[0]> = {},
  ) => ({
    altKey: false,
    clientHeight: 200,
    ctrlKey: false,
    defaultPrevented: false,
    isComposing: false,
    key: "PageDown",
    keyCode: 34,
    metaKey: false,
    scrollHeight: 200,
    scrollTop: 0,
    shiftKey: false,
    ...overrides,
  });

  test("leaves page keys to an overflowing composer until it reaches the boundary", () => {
    expect(
      getTimelinePageScrollKey(composerPageScrollEvent({ scrollHeight: 600, scrollTop: 0 })),
    ).toBeNull();
    expect(
      getTimelinePageScrollKey(
        composerPageScrollEvent({
          key: "PageUp",
          keyCode: 33,
          scrollHeight: 600,
          scrollTop: 400,
        }),
      ),
    ).toBeNull();

    expect(
      getTimelinePageScrollKey(
        composerPageScrollEvent({
          key: "PageUp",
          keyCode: 33,
          scrollHeight: 600,
          scrollTop: 0,
        }),
      ),
    ).toBe("PageUp");
    expect(
      getTimelinePageScrollKey(composerPageScrollEvent({ scrollHeight: 600, scrollTop: 400 })),
    ).toBe("PageDown");
  });
});

test("holding Page Down never moves up on the hold's first frame, when that frame's time is before the hold began", () => {
  const frames: FrameRequestCallback[] = [];
  const timers: (() => void)[] = [];
  const container = { clientHeight: 400, scrollHeight: 4000, scrollTop: 0, getBoundingClientRect: () => ({ height: 400 }) };
  const controller = createPageScrollController({
    getContainer: () => container,
    getScrollPaddingBottomPx: () => 0,
    env: { now: () => 1000, requestAnimationFrame: (f) => frames.push(f), cancelAnimationFrame: () => undefined, setTimeout: (f) => timers.push(f), clearTimeout: () => undefined, prefersReducedMotion: () => true },
  });
  controller.handleKeyDown("PageDown");
  const afterPage = container.scrollTop;
  timers.shift()!();
  frames.shift()!(990);
  expect(container.scrollTop).toBeGreaterThanOrEqual(afterPage);
});
