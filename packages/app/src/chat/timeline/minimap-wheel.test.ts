// upstream: t3code apps/web/src/components/chat/timelineMinimapWheel.browser.test.ts@81067ae2c3be73c6986eb40c315527df1d700d67
import { withDom } from '../../testing/dom.ts';
import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { forwardWheelToTimeline } from './minimap-wheel.ts';

withDom();

// The test browser lays nothing out: the timeline says its own sizes, and frames run when the test says.
let frames: FrameRequestCallback[] = [];
let now = 0;
const advance = (ms: number) => {
  const end = now + ms;
  while (now < end) {
    now = Math.min(end, now + 16);
    const due = frames;
    frames = [];
    for (const frame of due) frame(now);
  }
};
beforeEach(() => {
  frames = [];
  now = 0;
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) => frames.push(cb);
  globalThis.cancelAnimationFrame = (id: number) => void (frames[id - 1] = () => {});
  performance.now = () => now;
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
});
afterEach(() => document.body.replaceChildren());

function mountTimeline(): HTMLElement {
  const timeline = document.createElement('div');
  let top = 0;
  Object.defineProperties(timeline, {
    scrollHeight: { value: 2000 },
    clientHeight: { value: 200 },
    scrollTop: { get: () => top, set: (v: number) => void (top = Math.max(0, Math.min(1800, v))) },
  });
  timeline.scrollBy = ((options: ScrollToOptions) => void (timeline.scrollTop += options.top ?? 0)) as typeof timeline.scrollBy;
  document.body.append(timeline);
  return timeline;
}

const wheel = (deltaY: number, wheelDeltaY: number): WheelEvent => Object.assign(new WheelEvent('wheel', { cancelable: true, deltaY }), { wheelDeltaY });

describe('forwardWheelToTimeline', () => {
  it.each([
    ['macOS', -360],
    ['Linux and Windows', -120],
  ])('scrolls %s trackpad deltas immediately', (_platform, wheelDeltaY) => {
    const timeline = mountTimeline();
    forwardWheelToTimeline(wheel(120, wheelDeltaY), timeline);
    expect(timeline.scrollTop).toBe(120);
  });

  it('glides mouse wheel notches and accumulates them', () => {
    const timeline = mountTimeline();
    forwardWheelToTimeline(wheel(100, -120), timeline);
    forwardWheelToTimeline(wheel(100, -120), timeline);
    expect(timeline.scrollTop).toBe(0);
    advance(75);
    expect(timeline.scrollTop).toBeGreaterThan(0);
    expect(timeline.scrollTop).toBeLessThan(200);
    advance(100);
    expect(timeline.scrollTop).toBe(200);
  });

  it('stops gliding when the user clicks or navigates', () => {
    const timeline = mountTimeline();
    forwardWheelToTimeline(wheel(100, -120), timeline);
    advance(50);
    timeline.scrollTop = 1000;
    window.dispatchEvent(new PointerEvent('pointerdown'));
    advance(200);
    expect(timeline.scrollTop).toBe(1000);
  });

  it.each([
    ['Shift-wheel', { deltaX: 0, deltaY: -80, shiftKey: true }],
    ['mostly horizontal trackpad gesture', { deltaX: 120, deltaY: -8, shiftKey: false }],
  ])('ignores %s without scrolling or canceling the event', (_label, init) => {
    const timeline = mountTimeline();
    timeline.scrollTop = 200;
    const forwarded = mock(() => {});
    timeline.addEventListener('wheel', forwarded);
    // The test browser's wheel event drops the Shift key it was made with.
    const event = Object.defineProperty(new WheelEvent('wheel', { cancelable: true, ...init }), 'shiftKey', { value: init.shiftKey });
    forwardWheelToTimeline(event, timeline);
    advance(200);
    expect(event.defaultPrevented).toBe(false);
    expect(forwarded).not.toHaveBeenCalled();
    expect(timeline.scrollTop).toBe(200);
  });
});
