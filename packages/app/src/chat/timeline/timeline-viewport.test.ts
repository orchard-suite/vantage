// upstream: t3code timeline.follow@6026e70dbee666d2fb6d02cf76a5ada79417dd4c
import { withDom } from '../../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import '@testing-library/react';
import { attachTimelineViewport, FOLLOWING, navigationReleasesFollow, resolveTimelineIsAtEnd, transitionTimelineFollow, type TimelineFollow, type TimelineNavigation } from './timeline-viewport.ts';

withDom();

describe('transitionTimelineFollow', () => {
  const releasedAtEnd: TimelineFollow = { mode: 'released', atEnd: true };
  const releasedAway: TimelineFollow = { mode: 'released', atEnd: false };

  test('releases on navigation and stays released', () => {
    expect(transitionTimelineFollow(FOLLOWING, { type: 'navigated' })).toEqual(releasedAtEnd);
    expect(transitionTimelineFollow(releasedAway, { type: 'navigated' })).toBe(releasedAway);
  });

  test('ignores the end band flicker while following', () => {
    expect(transitionTimelineFollow(FOLLOWING, { type: 'leftEnd' })).toBe(FOLLOWING);
  });

  test('re-arms only after the released view leaves the end and comes back', () => {
    expect(transitionTimelineFollow(releasedAtEnd, { type: 'reachedEnd' })).toBe(releasedAtEnd);
    const away = transitionTimelineFollow(releasedAtEnd, { type: 'leftEnd' });
    expect(away).toEqual(releasedAway);
    expect(transitionTimelineFollow(away, { type: 'reachedEnd' })).toBe(FOLLOWING);
  });

  test('a command to follow the end re-arms from anywhere', () => {
    expect(transitionTimelineFollow(releasedAway, { type: 'followEnd' })).toBe(FOLLOWING);
  });
});

describe('navigationReleasesFollow', () => {
  const viewport = (contentScrollsUp: boolean, awayFromEnd: boolean) => ({ contentScrollsUp: () => contentScrollsUp, awayFromEnd: () => awayFromEnd });

  test('releases on upward input only when the content can scroll up', () => {
    const up = { source: 'wheel', direction: 'up' } as const;
    expect(navigationReleasesFollow(up, viewport(true, false))).toBe(true);
    expect(navigationReleasesFollow(up, viewport(false, true))).toBe(false);
    expect(navigationReleasesFollow({ source: 'wheel', direction: 'down' }, viewport(true, true))).toBe(false);
  });

  test('a finger that pulls the conversation up lets go at once, inside the end band too', () => {
    expect(navigationReleasesFollow({ source: 'touch', direction: 'up' }, viewport(true, false))).toBe(true);
    expect(navigationReleasesFollow({ source: 'touch', direction: 'up' }, viewport(false, false))).toBe(false);
  });

  test('releases on downward keys, touch and row clicks only away from the end', () => {
    const down = { source: 'key', key: 'PageDown', direction: 'down' } as const;
    expect(navigationReleasesFollow(down, viewport(true, false))).toBe(false);
    expect(navigationReleasesFollow(down, viewport(false, true))).toBe(true);
    expect(navigationReleasesFollow({ source: 'touch', direction: 'down' }, viewport(true, false))).toBe(false);
    expect(navigationReleasesFollow({ source: 'touch', direction: null }, viewport(true, false))).toBe(false);
    expect(navigationReleasesFollow({ source: 'touch', direction: null }, viewport(true, true))).toBe(true);
    expect(navigationReleasesFollow({ source: 'pointer', onScrollbar: false }, viewport(true, false))).toBe(false);
    expect(navigationReleasesFollow({ source: 'pointer', onScrollbar: true }, viewport(true, false))).toBe(true);
  });
});

test('the end is a band, so text that grows does not count as leaving it', () => {
  expect(resolveTimelineIsAtEnd({ scrollTop: 400, scrollHeight: 1000, clientHeight: 600 })).toBe(true);
  expect(resolveTimelineIsAtEnd({ scrollTop: 360, scrollHeight: 1000, clientHeight: 600 })).toBe(true);
  expect(resolveTimelineIsAtEnd({ scrollTop: 300, scrollHeight: 1000, clientHeight: 600 })).toBe(false);
});

describe('attachTimelineViewport', () => {
  function mount() {
    const timeline = document.createElement('div');
    const row = document.createElement('p');
    const box = document.createElement('textarea');
    timeline.append(row);
    document.body.append(timeline, box);
    const viewport = attachTimelineViewport(timeline);
    const navigations: TimelineNavigation[] = [];
    viewport.subscribe((navigation) => navigations.push(navigation));
    return { timeline, row, box, viewport, navigations };
  }
  const key = (name: string, init: KeyboardEventInit = {}) => new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init });

  test('hears a wheel, a touch, and a press, and says which way', () => {
    const { timeline, row, viewport, navigations } = mount();
    row.dispatchEvent(new WheelEvent('wheel', { deltaY: -30, bubbles: true }));
    row.dispatchEvent(new WheelEvent('wheel', { deltaY: 30, bubbles: true }));
    // A pinch, and a wheel that goes sideways, move nothing here.
    // The test DOM's wheel event carries no modifier keys, so the pinch says so itself.
    row.dispatchEvent(Object.defineProperty(new WheelEvent('wheel', { deltaY: -30, bubbles: true }), 'ctrlKey', { value: true }));
    row.dispatchEvent(new WheelEvent('wheel', { deltaY: -30, deltaX: 80, bubbles: true }));
    timeline.dispatchEvent(Object.defineProperty(new Event('touchmove'), 'touches', { value: [] }));
    row.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(navigations).toEqual([{ source: 'wheel', direction: 'up' }, { source: 'wheel', direction: 'down' }, { source: 'touch', direction: null }, { source: 'pointer', onScrollbar: false }]);
    viewport.dispose();
  });

  test('says which way a finger moves the conversation', () => {
    const { row, viewport, navigations } = mount();
    const touch = (type: string, x: number, y: number) => row.dispatchEvent(Object.defineProperty(new Event(type, { bubbles: true }), 'touches', { value: [{ clientX: x, clientY: y }] }));
    touch('touchstart', 100, 300);
    // The finger moves down: the conversation moves up.
    touch('touchmove', 100, 310);
    touch('touchmove', 100, 290);
    // A sideways swipe moves no line.
    touch('touchmove', 160, 292);
    expect(navigations).toEqual([{ source: 'touch', direction: 'up' }, { source: 'touch', direction: 'down' }, { source: 'touch', direction: null }]);
    viewport.dispose();
  });

  test("reports a scrollbar press but not a click on the scroller's empty padding", () => {
    const { timeline, viewport, navigations } = mount();
    // A 400 wide scroller with 42 of padding each side, whose scrollbar takes no layout space.
    timeline.getBoundingClientRect = () => DOMRect.fromRect({ x: 0, y: 0, width: 400, height: 300 });
    Object.defineProperties(timeline, { offsetWidth: { value: 400 }, clientWidth: { value: 400 } });
    const press = (clientX: number) => timeline.dispatchEvent(Object.assign(new Event('pointerdown', { bubbles: true }), { clientX }));
    press(10);
    press(398);
    expect(navigations).toEqual([
      { source: 'pointer', onScrollbar: false },
      { source: 'pointer', onScrollbar: true },
    ]);
    viewport.dispose();
  });

  test('Shift+Space pages up, and Space on a control presses it instead', () => {
    const { timeline, viewport, navigations } = mount();
    const link = document.createElement('a');
    link.href = 'https://example.com';
    const button = document.createElement('button');
    timeline.append(link, button);
    link.dispatchEvent(key(' ', { shiftKey: true }));
    link.dispatchEvent(key(' '));
    link.dispatchEvent(key('ArrowUp', { shiftKey: true }));
    link.dispatchEvent(key(' ', { shiftKey: true, ctrlKey: true }));
    button.dispatchEvent(key(' '));
    button.dispatchEvent(key(' ', { shiftKey: true }));
    expect(navigations).toEqual([
      { source: 'key', key: ' ', direction: 'up' },
      { source: 'key', key: ' ', direction: 'down' },
    ]);
    viewport.dispose();
  });

  test('hears scroll keys from the page and the conversation, and leaves typing alone', () => {
    const { row, box, viewport, navigations } = mount();
    document.body.dispatchEvent(key('PageUp'));
    row.dispatchEvent(key('End'));
    box.dispatchEvent(key('ArrowUp'));
    document.body.dispatchEvent(key('PageUp', { shiftKey: true }));
    document.body.dispatchEvent(key('a'));
    const taken = key('PageDown');
    taken.preventDefault();
    document.body.dispatchEvent(taken);
    expect(navigations).toEqual([
      { source: 'key', key: 'PageUp', direction: 'up' },
      { source: 'key', key: 'End', direction: 'down' },
    ]);
    viewport.dispose();
  });

  test('a text selection dragged up past the edge counts as the reader scrolling, while the mouse is held', () => {
    const { timeline, row, viewport, navigations } = mount();
    row.textContent = 'The till closes at six.';
    let top = 2400;
    Object.defineProperties(timeline, { scrollHeight: { value: 3000 }, clientHeight: { value: 600 }, scrollTop: { get: () => top, set: (v: number) => void (top = v) } });
    const scrollTo = (next: number) => {
      top = next;
      timeline.dispatchEvent(new Event('scroll'));
    };
    // A scroll up with nothing held is not the reader's.
    scrollTo(2300);
    expect(navigations).toEqual([]);
    row.dispatchEvent(Object.assign(new Event('pointerdown', { bubbles: true }), { button: 0, pointerType: 'mouse' }));
    getSelection()!.selectAllChildren(row);
    scrollTo(1500);
    expect(navigations.at(-1)).toEqual({ source: 'scroll' });
    const heard = navigations.length;
    window.dispatchEvent(new Event('pointerup'));
    scrollTo(1200);
    expect(navigations).toHaveLength(heard);
    getSelection()!.removeAllRanges();
    viewport.dispose();
  });

  test('a command is a navigation, and a hold is let go once', () => {
    const { viewport, navigations } = mount();
    viewport.navigate({ releasesFollow: true });
    expect(navigations).toEqual([{ source: 'command', releasesFollow: true }]);
    let released = 0;
    viewport.onFollowReleased(() => (released += 1));
    viewport.followReleased();
    expect(released).toBe(1);
    const release = viewport.holdProgrammaticScroll();
    release();
    release();
    viewport.dispose();
    document.body.dispatchEvent(key('PageUp'));
    expect(navigations).toHaveLength(1);
  });
});
