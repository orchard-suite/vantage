// upstream: t3code thread.right-panel@6242f8283bcbffb3e0535547093687cd05c75127
/**
 * A side panel's width, from T3's preview panel size and resizable width: a
 * drag on the edge it shares with the page, kept between a floor and a cap
 * that leaves the page beside it room, and saved in the browser when the
 * drag ends. The chat's own panel, Sprout's dock, and the conversations
 * beside the chat each pass their own limits.
 */
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { observeResize } from '../lib/observe-resize.ts';

/** One panel's limits: where its width is kept, its floor, its width before any drag, and its cap. */
export interface EdgeWidthSpec {
  readonly key: string;
  readonly min: number;
  readonly initial: number;
  /** The edge the handle is on; the left when it says none. */
  readonly edge?: 'left' | 'right';
  /** The widest it may be, from the window's width and the element `rowRef` measures. */
  readonly maxOf: (viewportWidth: number, row: HTMLElement | null) => number;
}

/** The chat's narrowest beside the person's conversations: past it the list gives way. */
const CHAT_MIN_WIDTH = 480;
const LIST_MAX_WIDTH = 520;

/** The conversations beside the chat, which is what it measures: the two share one width, so what the chat has over its floor is the list's to take. */
export const LIST_WIDTH: EdgeWidthSpec = {
  key: 'sprout.list-width',
  min: 240,
  initial: 320,
  edge: 'right',
  maxOf: (_, chat) => {
    const list = chat?.previousElementSibling;
    // The chat is out of sight while the panel fills the page.
    if (!chat || !chat.offsetWidth || !(list instanceof HTMLElement)) return LIST_MAX_WIDTH;
    return Math.min(LIST_MAX_WIDTH, list.offsetWidth + chat.offsetWidth - CHAT_MIN_WIDTH);
  },
};

export const PANEL_WIDTH_STORAGE_KEY = 'sprout.panel-width';
const PREVIEW_PANEL_MIN_WIDTH = 360;
const PREVIEW_PANEL_MAX_WIDTH_FRACTION = 0.7;
/** Below this, the sibling chat column's composer overflows. */
const SIBLING_COLUMN_MIN_WIDTH = 360;
const PREVIEW_PANEL_DEFAULT_WIDTH = 540;

export function getPreviewPanelMaxWidth(viewportWidth: number, containerWidth?: number): number {
  const fractionCap = Math.floor(viewportWidth * PREVIEW_PANEL_MAX_WIDTH_FRACTION);
  const containerCap = containerWidth === undefined ? Infinity : Math.floor(containerWidth) - SIBLING_COLUMN_MIN_WIDTH;
  // Keep max >= min; an inverted clamp would overwrite the saved width on drag end.
  return Math.max(PREVIEW_PANEL_MIN_WIDTH, Math.min(fractionCap, containerCap));
}

/** The chat's panel: the row it shares with the chat is what it measures. */
const PREVIEW_PANEL: EdgeWidthSpec = {
  key: PANEL_WIDTH_STORAGE_KEY,
  min: PREVIEW_PANEL_MIN_WIDTH,
  initial: PREVIEW_PANEL_DEFAULT_WIDTH,
  // The conversations share the row, and give way to the chat down to their own floor.
  maxOf: (viewportWidth, row) => getPreviewPanelMaxWidth(viewportWidth, row ? row.clientWidth - ((row.firstElementChild as HTMLElement | null)?.offsetWidth ? LIST_WIDTH.min : 0) : undefined),
};

export function clampWidth(width: number, spec: EdgeWidthSpec, maxWidth: number): number {
  if (!Number.isFinite(width)) return spec.initial;
  // Keep max >= min, so a window too narrow for the panel never saves a width under its floor.
  return Math.max(spec.min, Math.min(Math.max(spec.min, maxWidth), width));
}

function readWidth(spec: EdgeWidthSpec): number {
  try {
    const raw = Number(localStorage.getItem(spec.key));
    return raw > 0 ? raw : spec.initial;
  } catch {
    return spec.initial;
  }
}

export interface PanelWidth {
  readonly width: number;
  readonly max: number;
  /** Sets the width with no drag; none is the width before any drag. */
  readonly set: (width?: number) => void;
  /** Takes the element the cap is measured from, and measures again when it resizes. */
  readonly rowRef: (row: HTMLElement | null) => void;
  readonly handle: {
    readonly onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
    readonly onPointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
    readonly onPointerUp: (event: ReactPointerEvent<HTMLElement>) => void;
    readonly onPointerCancel: (event: ReactPointerEvent<HTMLElement>) => void;
  };
}

export function useEdgeWidth(spec: EdgeWidthSpec): PanelWidth {
  const [saved, setSaved] = useState(() => readWidth(spec));
  const [row, setRow] = useState<HTMLElement | null>(null);
  const [maxWidth, setMaxWidth] = useState(() => spec.maxOf(typeof window === 'undefined' ? 1280 : window.innerWidth, null));
  const drag = useRef<{ readonly startX: number; readonly startWidth: number; readonly max: number; width: number } | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);

  useEffect(() => {
    const measure = () => setMaxWidth(spec.maxOf(window.innerWidth, row));
    measure();
    window.addEventListener('resize', measure);
    const stop = row ? observeResize(row, measure) : undefined;
    return () => {
      window.removeEventListener('resize', measure);
      stop?.();
    };
  }, [row, spec]);

  const width = clampWidth(dragging ?? saved, spec, maxWidth);
  const keep = (to: number) => {
    setSaved(to);
    try {
      localStorage.setItem(spec.key, String(to));
    } catch {
      // Resizing remains usable for this visit when browser storage is unavailable.
    }
  };
  const end = (commit: boolean) => {
    const held = drag.current;
    drag.current = null;
    setDragging(null);
    if (!commit || held === null || held.width === held.startWidth) return;
    keep(held.width);
  };
  return {
    width,
    max: Math.max(spec.min, maxWidth),
    set: (to = spec.initial) => keep(clampWidth(to, spec, spec.maxOf(window.innerWidth, row))),
    rowRef: setRow,
    handle: {
      onPointerDown: (event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        // Measured now, so a drag never runs past a cap that moved since the last measure.
        const max = spec.maxOf(window.innerWidth, row);
        setMaxWidth(max);
        drag.current = { startX: event.clientX, startWidth: width, max, width };
        setDragging(width);
      },
      onPointerMove: (event) => {
        const held = drag.current;
        if (held === null) return;
        // Moving away from the panel widens it.
        const moved = spec.edge === 'right' ? event.clientX - held.startX : held.startX - event.clientX;
        held.width = clampWidth(held.startWidth + moved, spec, held.max);
        setDragging(held.width);
      },
      onPointerUp: () => end(true),
      onPointerCancel: () => end(false),
    },
  };
}

export function usePanelWidth(): PanelWidth {
  return useEdgeWidth(PREVIEW_PANEL);
}
