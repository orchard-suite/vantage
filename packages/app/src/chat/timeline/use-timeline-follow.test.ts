import { withDom } from '../../testing/dom.ts';
import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test';
import '@testing-library/react';
import type { EventBody } from '../../../../hub/src/sprout/contract.ts';
import { conversationOf } from '../testing/stream.ts';
import type { TimelineRow } from './rows.ts';
import { forgetTimelinePosition, readTimelinePosition } from './timeline-scroll-anchoring.ts';
import { createTimelineFollower, timelineRun, type TimelineDisclosures, type TimelineFollowDraw } from './use-timeline-follow.ts';
import { createWorkGroupViewState } from './work-log-context.ts';

withDom();

/** A resize observer the test drives. */
class FakeResizeObserver {
  static last: FakeResizeObserver | null = null;
  constructor(readonly deliver: (entries: readonly ResizeObserverEntry[]) => void) {
    FakeResizeObserver.last = this;
  }
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

/** Animation frames the test runs by hand. */
const frames = new Map<number, FrameRequestCallback>();
let frameIds = 0;
const runFrames = (): void => {
  for (let ran = 0; ran < 200 && frames.size > 0; ran += 1) {
    const [id, next] = frames.entries().next().value!;
    frames.delete(id);
    next(0);
  }
};
/** Lets what a frame started finish, then runs the frames it asked for. */
const settles = async (): Promise<void> => {
  for (let turn = 0; turn < 8; turn += 1) {
    await Promise.resolve();
    await Promise.resolve();
    runFrames();
  }
};

let reducedMotion = true;
const stand = {
  ResizeObserver: FakeResizeObserver,
  requestAnimationFrame: (callback: FrameRequestCallback): number => {
    frames.set(++frameIds, callback);
    return frameIds;
  },
  cancelAnimationFrame: (id: number): void => void frames.delete(id),
  matchMedia: () => ({ matches: reducedMotion }),
};
type StandIn = keyof typeof stand;
const real = new Map<object, Partial<Record<StandIn, unknown>>>();
// Set and put back around each test, while the test DOM is still there.
beforeEach(() => {
  frames.clear();
  reducedMotion = true;
  for (const target of new Set<object>([globalThis, window])) {
    real.set(target, Object.fromEntries(Object.keys(stand).map((name) => [name, Reflect.get(target, name)])));
    Object.assign(target, stand);
  }
});

const TOP = 24;
const VIEW = 600;
const NOTHING_OPEN: TimelineDisclosures = { turns: new Set(), workGroups: new Set(), workGroupState: createWorkGroupViewState() };

type Laid = readonly [id: string, height: number, who?: 'user' | 'sprout'];
const rowOf = ([id, , who = 'sprout']: Laid): TimelineRow =>
  who === 'user' ? { kind: 'message', role: 'user', id, text: '', at: null, delivery: 'sent', groupedWithPrevious: false, groupedWithNext: false } : { kind: 'message', role: 'assistant', id, text: '', at: '', streaming: false, showMeta: false, stopped: false };
const rect = (top: number, height: number): DOMRect => ({ top, bottom: top + height, left: 0, right: 320, width: 320, height, x: 0, y: top, toJSON: () => ({}) });

const leave: (() => void)[] = [];
afterEach(() => {
  for (const undo of leave.splice(0)) undo();
  for (const [target, was] of real) Object.assign(target, was);
  real.clear();
  jest.useRealTimers();
});

/**
 * A timeline with a layout the test sets: a view 600 tall, rows of the
 * heights it lays, the room over the first row and under the last, and a
 * scroller that never scrolls past its end.
 */
function stage() {
  const scroller = document.createElement('div');
  const column = document.createElement('div');
  const spacer = document.createElement('div');
  column.append(spacer);
  scroller.append(column);
  document.body.append(scroller);
  let laid: readonly Laid[] = [];
  let endInset = 0;
  let scrolledTo = 0;
  const smooth: number[] = [];
  const rowsHeight = (): number => laid.reduce((sum, [, height]) => sum + height, 0);
  const spacerHeight = (): number => Number.parseFloat(spacer.style.height || '0');
  const scrollHeight = (): number => Math.max(VIEW, TOP + rowsHeight() + spacerHeight() + endInset + 24);
  const end = (): number => scrollHeight() - VIEW;
  const scrollTop = (): number => Math.min(scrolledTo, end());
  Object.defineProperties(scroller, {
    clientHeight: { get: () => VIEW },
    scrollHeight: { get: scrollHeight },
    scrollTop: {
      get: scrollTop,
      set: (value: number) => {
        scrolledTo = Math.max(0, Math.min(value, end()));
      },
    },
  });
  scroller.getBoundingClientRect = () => rect(0, VIEW);
  spacer.getBoundingClientRect = () => rect(TOP + rowsHeight() - scrollTop(), spacerHeight());
  scroller.scrollTo = ((options: ScrollToOptions) => {
    if (options.behavior === 'smooth') smooth.push(options.top ?? 0);
    else scroller.scrollTop = options.top ?? 0;
  }) as typeof scroller.scrollTo;

  const shows: boolean[] = [];
  const follower = createTimelineFollower((show) => shows.push(show));
  const detach = follower.attach({ scroller, column, spacer });
  leave.push(() => {
    detach();
    scroller.remove();
  });

  const lay = (next: readonly Laid[]): TimelineRow[] => {
    for (const row of column.querySelectorAll('[data-timeline-row-id]')) row.remove();
    laid = next;
    next.forEach(([id], index) => {
      const row = document.createElement('div');
      row.dataset['timelineRowId'] = id;
      row.getBoundingClientRect = () => rect(TOP + laid.slice(0, index).reduce((sum, [, height]) => sum + height, 0) - scrollTop(), laid[index]?.[1] ?? 0);
      column.insertBefore(row, spacer);
    });
    return next.map(rowOf);
  };
  /** Lays the rows and tells the follow they were drawn. */
  let last: TimelineFollowDraw | null = null;
  const draws = (rows: readonly Laid[], more: Partial<TimelineFollowDraw> = {}): void => {
    endInset = more.endInset ?? 0;
    last = { threadKey: 'c1', hydrated: true, working: false, rows: lay(rows), run: null, endInset, disclosures: NOTHING_OPEN, ...more };
    follower.draw(last);
  };
  const row = (id: string): HTMLElement => column.querySelector<HTMLElement>(`[data-timeline-row-id="${id}"]`)!;
  return {
    scroller,
    follower,
    shows,
    smooth,
    draws,
    row,
    end,
    spacerHeight,
    /** Where a row sits in the view, from its top. */
    onScreen: (id: string): number => row(id).getBoundingClientRect().top,
    /** The reader turns the wheel and the view moves there. */
    wheelsTo(top: number, on: string): void {
      row(on).dispatchEvent(new WheelEvent('wheel', { deltaY: top < scroller.scrollTop ? -30 : 30, bubbles: true }));
      scroller.scrollTop = top;
      scroller.dispatchEvent(new Event('scroll'));
    },
    /** The timeline renders again with nothing new to show: the minimap marked where the reader is. */
    redraws(): void {
      if (last) follower.draw({ ...last });
    },
    /** The reader's finger drags the conversation to `top`, and holds. */
    dragsTo(top: number, on: string): void {
      const touch = (type: string, y: number) => row(on).dispatchEvent(Object.defineProperty(new Event(type, { bubbles: true }), 'touches', { value: [{ clientX: 100, clientY: y }] }));
      touch('touchstart', 300);
      touch('touchmove', 300 + scroller.scrollTop - top);
      scroller.scrollTop = top;
      scroller.dispatchEvent(new Event('scroll'));
    },
    /** The rows grew with no draw: a picture loaded. */
    grows(rows: readonly Laid[]): void {
      lay(rows);
      FakeResizeObserver.last?.deliver([{ target: column, contentRect: { width: 320, height: rowsHeight() } } as unknown as ResizeObserverEntry]);
    },
  };
}

const HISTORY: readonly Laid[] = [['m1', 100, 'user'], ['a1', 900]];

describe('following the newest text', () => {
  test('a reader at the end stays there as text arrives, with a draw or without one', () => {
    const view = stage();
    view.draws(HISTORY);
    expect(view.scroller.scrollTop).toBe(448);
    view.draws([['m1', 100, 'user'], ['a1', 1_300]]);
    expect(view.scroller.scrollTop).toBe(848);
    view.grows([['m1', 100, 'user'], ['a1', 1_500]]);
    expect(view.scroller.scrollTop).toBe(1_048);
    // The message box grew over the end: the end stays in sight.
    view.draws([['m1', 100, 'user'], ['a1', 1_500]], { endInset: 120 });
    expect(view.scroller.scrollTop).toBe(1_168);
    expect(view.shows).toEqual([false]);
  });

  test('turning the wheel up lets go, the way back shows after a moment, and the end takes hold again', () => {
    jest.useFakeTimers();
    const view = stage();
    view.draws(HISTORY);
    view.wheelsTo(200, 'a1');
    expect(view.follower.following()).toBe(false);
    expect(view.shows).toEqual([false]);
    jest.advanceTimersByTime(150);
    expect(view.shows).toEqual([false, true]);

    view.draws([['m1', 100, 'user'], ['a1', 1_300]]);
    expect(view.scroller.scrollTop).toBe(200);

    view.wheelsTo(view.end(), 'a1');
    expect(view.follower.following()).toBe(true);
    expect(view.shows).toEqual([false, true, false]);
    view.draws([['m1', 100, 'user'], ['a1', 1_700]]);
    expect(view.scroller.scrollTop).toBe(view.end());
  });

  test('a finger that pulls the conversation up lets go at once, and holds through a render and new text', () => {
    const view = stage();
    view.draws(HISTORY);
    // Ten pixels: still inside the band that counts as the end.
    view.dragsTo(438, 'a1');
    expect(view.follower.following()).toBe(false);
    view.redraws();
    expect(view.scroller.scrollTop).toBe(438);
    view.draws([['m1', 100, 'user'], ['a1', 1_300]]);
    expect(view.scroller.scrollTop).toBe(438);
  });

  test('a render with nothing new does not pull the reader back to the end', () => {
    const view = stage();
    view.draws(HISTORY);
    // A move nothing heard, such as momentum after the finger lifts.
    view.scroller.scrollTop = 430;
    view.scroller.dispatchEvent(new Event('scroll'));
    view.redraws();
    expect(view.scroller.scrollTop).toBe(430);
  });

  test('the wheel lets go of nothing while everything fits in the view', () => {
    const view = stage();
    view.draws([['m1', 100, 'user'], ['a1', 200]]);
    view.wheelsTo(0, 'a1');
    expect(view.follower.following()).toBe(true);
  });

  test('the way back goes to the end and follows it again', () => {
    const view = stage();
    view.draws(HISTORY);
    view.wheelsTo(100, 'a1');
    view.follower.scrollToEnd(true);
    expect(view.scroller.scrollTop).toBe(448);
    expect(view.follower.following()).toBe(true);
    expect(view.shows.at(-1)).toBe(false);
  });

  test('a page key from the message box lets go of the end', () => {
    const view = stage();
    view.draws(HISTORY);
    view.follower.onPageScrollKeyDown('PageUp');
    expect(view.follower.following()).toBe(false);
    view.follower.onPageScrollKeyUp('PageUp');
    view.follower.onPageScrollRelease();
  });
});

describe('a message just sent', () => {
  const sent: readonly Laid[] = [...HISTORY, ['send-1', 60, 'user']];

  test('is framed near the top, and keeps its place while the answer under it is short', () => {
    const view = stage();
    view.draws(HISTORY);
    view.follower.anchorNewTurn('send-1');
    // The row is not drawn yet: nothing moves, and the frame waits for it.
    view.draws(HISTORY);
    expect(view.spacerHeight()).toBe(0);

    view.draws(sent);
    expect(view.onScreen('send-1')).toBe(24);
    expect(view.spacerHeight()).toBe(492);
    expect(view.smooth).toEqual([]);

    view.draws([...sent, ['a2', 200]]);
    expect(view.onScreen('send-1')).toBe(24);
    expect(view.spacerHeight()).toBe(292);

    // The hub shows the message: its row has another id, and it keeps the frame.
    view.draws([...HISTORY, ['m2', 60, 'user'], ['a2', 200]], { working: true, run: { id: 't2', messageId: 'm2' } });
    expect(view.onScreen('m2')).toBe(24);
    view.grows([...HISTORY, ['m2', 60, 'user'], ['a2', 400]]);
    expect(view.onScreen('m2')).toBe(24);
    expect(view.spacerHeight()).toBe(92);

    // The answer fills the view: the room is gone, and the end is followed as ever.
    view.draws([...HISTORY, ['m2', 60, 'user'], ['a2', 900]], { working: true, run: { id: 't2', messageId: 'm2' } });
    expect(view.spacerHeight()).toBe(0);
    expect(view.scroller.scrollTop).toBe(view.end());
    expect(view.onScreen('m2')).toBe(-384);
  });

  test('moves there smoothly once, where motion is welcome', () => {
    reducedMotion = false;
    const view = stage();
    view.draws(HISTORY);
    view.follower.anchorNewTurn('send-1');
    view.draws(sent);
    expect(view.smooth).toEqual([1_000]);
    expect(view.scroller.scrollTop).toBe(448);
    // A draw on the way neither snaps nor starts over.
    view.draws([...sent, ['a2', 100]]);
    expect(view.smooth).toEqual([1_000]);
    expect(view.scroller.scrollTop).toBe(448);

    view.scroller.scrollTop = 1_000;
    view.scroller.dispatchEvent(new Event('scrollend'));
    view.draws([...sent, ['a2', 200]]);
    expect(view.smooth).toEqual([1_000]);
    expect(view.onScreen('send-1')).toBe(24);
  });

  test('keeps its frame while the turn thinks and uses tools, and through rows that fold away', () => {
    const view = stage();
    view.draws(HISTORY);
    view.follower.anchorNewTurn('send-1');
    view.draws(sent);
    const working = { working: true, run: { id: 't2', messageId: 'm2' } };
    view.draws([...HISTORY, ['m2', 60, 'user'], ['thinking', 30]], working);
    expect(view.onScreen('m2')).toBe(24);
    view.draws([...HISTORY, ['m2', 60, 'user'], ['steps', 300], ['a2', 100]], working);
    expect(view.onScreen('m2')).toBe(24);
    expect(view.spacerHeight()).toBe(92);
    // The turn ends and its steps fold behind one row: the room comes back, and nothing jumps.
    view.draws([...HISTORY, ['m2', 60, 'user'], ['fold', 30], ['a2', 100]]);
    expect(view.onScreen('m2')).toBe(24);
    expect(view.spacerHeight()).toBe(362);
  });

  test('keeps its frame for a reader who scrolled away, and loses it when they come back to the end', () => {
    const view = stage();
    view.draws(HISTORY);
    view.follower.anchorNewTurn('send-1');
    view.draws(sent);
    view.wheelsTo(700, 'a1');
    expect(view.follower.following()).toBe(false);
    view.draws([...sent, ['a2', 100]]);
    expect(view.scroller.scrollTop).toBe(700);
    expect(view.spacerHeight()).toBe(392);

    view.wheelsTo(view.end(), 'a1');
    expect(view.follower.following()).toBe(true);
    expect(view.spacerHeight()).toBe(0);
  });

  test('a turn that starts from a message that waited frames it, and a conversation opened mid-turn frames nothing', () => {
    const waited = stage();
    waited.draws(HISTORY);
    waited.draws([...HISTORY, ['m2', 60, 'user']], { working: true, run: { id: 't2', messageId: 'm2' } });
    expect(waited.onScreen('m2')).toBe(24);

    const opened = stage();
    opened.draws([...HISTORY, ['m2', 60, 'user']], { threadKey: 'c2', working: true, run: { id: 't2', messageId: 'm2' } });
    expect(opened.spacerHeight()).toBe(0);
    expect(opened.scroller.scrollTop).toBe(opened.end());
  });
});

describe('a row the reader pressed', () => {
  const folded: readonly Laid[] = [['m1', 100, 'user'], ['a0', 700], ['fold', 30], ['a1', 100]];
  const unfolded: readonly Laid[] = [['m1', 100, 'user'], ['a0', 700], ['fold', 30], ['steps', 300], ['a1', 100]];

  test('stays under the pointer while what it opens is drawn, and the view is then the reader\'s', () => {
    const view = stage();
    view.draws(folded);
    expect(view.onScreen('fold')).toBe(446);
    view.follower.holdRow('fold');
    view.draws(unfolded);
    expect(view.onScreen('fold')).toBe(446);
    expect(view.follower.following()).toBe(false);
  });

  test('does not hold a reader who follows a turn at work', () => {
    const view = stage();
    view.draws(folded, { working: true });
    view.follower.holdRow('fold');
    view.draws(unfolded, { working: true });
    expect(view.scroller.scrollTop).toBe(view.end());
    expect(view.follower.following()).toBe(true);
  });
});

describe('where a conversation was left', () => {
  afterEach(() => {
    forgetTimelinePosition('left');
    forgetTimelinePosition('other');
  });

  test('is where it opens again, with the way back to its end offered at once', async () => {
    const view = stage();
    view.draws(HISTORY, { threadKey: 'left' });
    await settles();
    view.wheelsTo(300, 'a1');
    runFrames();
    // 300 down: 176 into the second row, which starts 124 down.
    expect(readTimelinePosition('left')).toEqual({ rowId: 'a1', offsetWithinRow: 176, scrollOffset: 300, atEnd: false, disclosures: NOTHING_OPEN });

    view.draws([['m9', 2_000, 'user']], { threadKey: 'other' });
    expect(view.scroller.scrollTop).toBe(view.end());
    expect(view.follower.following()).toBe(true);
    await settles();

    view.draws(HISTORY, { threadKey: 'left' });
    expect(view.scroller.scrollTop).toBe(300);
    expect(view.follower.following()).toBe(false);
    expect(view.shows.at(-1)).toBe(true);
    await settles();
    expect(view.scroller.scrollTop).toBe(300);
    // Text that arrives leaves the reader where they are.
    view.draws([['m1', 100, 'user'], ['a1', 1_500]], { threadKey: 'left' });
    expect(view.scroller.scrollTop).toBe(300);
  });

  test('a conversation followed to its end opens at its end, however long it grew', async () => {
    const view = stage();
    view.draws(HISTORY, { threadKey: 'left' });
    await settles();
    view.wheelsTo(300, 'a1');
    view.wheelsTo(view.end(), 'a1');
    runFrames();
    expect(readTimelinePosition('left')?.atEnd).toBe(true);
    view.draws([['m9', 200, 'user']], { threadKey: 'other' });
    view.draws([['m1', 100, 'user'], ['a1', 2_000]], { threadKey: 'left' });
    expect(view.scroller.scrollTop).toBe(view.end());
  });

  test('waits for the conversation to arrive before it puts the reader anywhere', async () => {
    const view = stage();
    view.draws(HISTORY, { threadKey: 'left' });
    await settles();
    view.wheelsTo(300, 'a1');
    runFrames();
    view.draws([['m9', 200, 'user']], { threadKey: 'other' });
    await settles();
    view.draws([], { threadKey: 'left', hydrated: false });
    expect(view.scroller.scrollTop).toBe(0);
    view.draws(HISTORY, { threadKey: 'left' });
    expect(view.scroller.scrollTop).toBe(300);
  });

  test('what the reader opens is kept with it', async () => {
    const view = stage();
    view.draws(HISTORY, { threadKey: 'left' });
    await settles();
    const opened: TimelineDisclosures = { ...NOTHING_OPEN, turns: new Set(['t1']) };
    view.draws(HISTORY, { threadKey: 'left', disclosures: opened });
    runFrames();
    expect(readTimelinePosition('left')?.disclosures).toBe(opened);
  });
});

describe('the turn at work', () => {
  const sent = (id: string, turn: string): EventBody[] => [{ kind: 'sent', id, text: 'Draw the shop' }, { kind: 'turn.started', turn, model: 'harbor-large' }, { kind: 'state', state: 'working' }];
  const TOKENS = { input: 10, output: 20, cacheRead: 0, cacheWrite: 0 };

  test('is named with the message that began it', () => {
    expect(timelineRun(undefined)).toBeNull();
    expect(timelineRun(conversationOf(sent('m1', 't1')))).toEqual({ id: 't1', messageId: 'm1' });
    const done: EventBody[] = [...sent('m1', 't1'), { kind: 'text', turn: 't1', block: 0, delta: 'Here' }, { kind: 'turn.ended', turn: 't1', outcome: 'done', model: 'harbor-large', tokens: TOKENS, costUsd: 0.01, ms: 900 }, { kind: 'state', state: 'done' }];
    expect(timelineRun(conversationOf(done))).toBeNull();
    expect(timelineRun(conversationOf([...done, ...sent('m2', 't2')]))).toEqual({ id: 't2', messageId: 'm2' });
  });
});
