// upstream: t3code timeline.minimap@6bf0941c9a070d2fedd63d683c51b645a20ec65d
/**
 * What the minimap reads off the timeline as the reader scrolls: which
 * turns are in view, which one they are on, whether they are at the end,
 * and how wide the gutter beside the conversation is. It measures once a
 * frame at most, after a scroll, a resize, or a draw.
 */
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { observeResize } from '../lib/observe-resize.ts';
import { useStableCallback } from '../lib/use-stable-callback.ts';
import { deriveTimelineMinimapItems, isTimelineMinimapTurnVisible, resolveTimelineMinimapCurrentIndex, resolveTimelineMinimapHasPersistentGutter, resolveTimelineMinimapHitStrip, TIMELINE_MINIMAP_TARGET_OFFSET, visibleRowRange, type TimelineMinimapItem } from './minimap.logic.ts';
import type { TimelineRow } from './rows.ts';

export interface TimelineMinimapState {
  readonly items: readonly TimelineMinimapItem[];
  readonly stripMap: Map<string, HTMLSpanElement>;
  readonly hasPersistentGutter: boolean;
  readonly hitStrip: { readonly left: number; readonly width: number };
  readonly currentIndex: number | null;
  readonly atEnd: boolean;
}

const sameStrip = (a: { readonly left: number; readonly width: number }, b: { readonly left: number; readonly width: number }) => a.left === b.left && a.width === b.width;

export function useTimelineMinimap(rows: readonly TimelineRow[], scroller: RefObject<HTMLDivElement | null>, column: RefObject<HTMLDivElement | null>): TimelineMinimapState {
  const items = useMemo(() => deriveTimelineMinimapItems(rows), [rows]);
  const [stripMap] = useState(() => new Map<string, HTMLSpanElement>());
  const [hasPersistentGutter, setHasPersistentGutter] = useState(false);
  const [hitStrip, setHitStrip] = useState({ left: 0, width: 0 });
  const [currentIndex, setCurrentIndex] = useState<number | null>(null);
  const [atEnd, setAtEnd] = useState(false);

  const refresh = useStableCallback(() => {
    const s = scroller.current;
    const col = column.current;
    if (!s || !col) return;
    const view = s.getBoundingClientRect();
    const gutter = col.getBoundingClientRect().left - view.left;
    setHasPersistentGutter(resolveTimelineMinimapHasPersistentGutter(gutter));
    const strip = resolveTimelineMinimapHitStrip(gutter);
    setHitStrip((was) => (sameStrip(was, strip) ? was : strip));
    if (items.length === 0) return;

    const byId = new Map<string, HTMLElement>();
    for (const el of col.querySelectorAll<HTMLElement>('[data-timeline-row-id]')) byId.set(el.dataset['timelineRowId'] ?? '', el);
    const rects = rows.map((row) => {
      const box = byId.get(row.id)?.getBoundingClientRect();
      return box ? { top: box.top - view.top, bottom: box.bottom - view.top } : { top: Number.POSITIVE_INFINITY, bottom: Number.POSITIVE_INFINITY };
    });
    const visible = visibleRowRange(rects, 0, s.clientHeight);
    const lit = new Map<HTMLSpanElement, boolean>();
    // A question that waits starts no turn, so it neither lights nor ends the turn it sits in.
    const said = items.flatMap((item, index) => (item.waits ? [] : [{ item, index }]));
    said.forEach(({ item }, at) => {
      const node = stripMap.get(item.id);
      if (node) lit.set(node, (lit.get(node) ?? false) || isTimelineMinimapTurnVisible(item.rowIndex, said[at + 1]?.item.rowIndex, visible.start, visible.end));
    });
    for (const [node, inView] of lit) node.dataset['inView'] = String(inView);
    // A row that ends inside the room a jump leaves above its target is behind the reader.
    const reading = visibleRowRange(rects, TIMELINE_MINIMAP_TARGET_OFFSET + 1, s.clientHeight);
    const current = resolveTimelineMinimapCurrentIndex({ visibleStart: reading.start, visibleEnd: reading.end, rowIndices: said.map(({ item }) => item.rowIndex) });
    setCurrentIndex(current === null ? null : (said[current]?.index ?? null));
    setAtEnd(s.scrollHeight - s.scrollTop - s.clientHeight <= 1);
  });

  const frame = useRef<number | null>(null);
  const schedule = useStableCallback(() => {
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      refresh();
    });
  });

  useEffect(() => {
    const s = scroller.current;
    if (!s) return;
    s.addEventListener('scroll', schedule, { passive: true });
    const unobserve = observeResize(s, schedule);
    return () => {
      s.removeEventListener('scroll', schedule);
      unobserve();
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
    };
  }, [scroller, schedule]);
  // A draw moves the rows under a reader who holds still.
  useEffect(schedule, [rows, schedule]);

  return { items, stripMap, hasPersistentGutter, hitStrip, currentIndex, atEnd };
}
