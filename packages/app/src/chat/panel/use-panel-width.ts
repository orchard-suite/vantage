// upstream: t3code thread.right-panel@6242f8283bcbffb3e0535547093687cd05c75127
/**
 * The panel's width, from T3's preview panel size and resizable width: a
 * drag on its left edge, kept between a floor and a cap that leaves the
 * chat room for its message box, and saved when the drag ends.
 */
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { observeResize } from '../lib/observe-resize.ts';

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

export function clampPanelWidth(width: number, maxWidth: number): number {
  if (!Number.isFinite(width)) return PREVIEW_PANEL_DEFAULT_WIDTH;
  return Math.max(PREVIEW_PANEL_MIN_WIDTH, Math.min(maxWidth, width));
}

function readWidth(): number {
  try {
    const raw = Number(localStorage.getItem(PANEL_WIDTH_STORAGE_KEY));
    return raw > 0 ? raw : PREVIEW_PANEL_DEFAULT_WIDTH;
  } catch {
    return PREVIEW_PANEL_DEFAULT_WIDTH;
  }
}

export interface PanelWidth {
  readonly width: number;
  /** Measures the row the panel shares with the chat. */
  readonly rowRef: (row: HTMLElement | null) => void;
  readonly handle: {
    readonly onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
    readonly onPointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
    readonly onPointerUp: (event: ReactPointerEvent<HTMLElement>) => void;
    readonly onPointerCancel: (event: ReactPointerEvent<HTMLElement>) => void;
  };
}

export function usePanelWidth(): PanelWidth {
  const [saved, setSaved] = useState(readWidth);
  const [row, setRow] = useState<HTMLElement | null>(null);
  const [maxWidth, setMaxWidth] = useState(() => getPreviewPanelMaxWidth(typeof window === 'undefined' ? 1280 : window.innerWidth));
  const drag = useRef<{ readonly startX: number; readonly startWidth: number; width: number } | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);

  useEffect(() => {
    const measure = () => setMaxWidth(getPreviewPanelMaxWidth(window.innerWidth, row?.clientWidth));
    measure();
    window.addEventListener('resize', measure);
    const stop = row ? observeResize(row, measure) : undefined;
    return () => {
      window.removeEventListener('resize', measure);
      stop?.();
    };
  }, [row]);

  const width = clampPanelWidth(dragging ?? saved, maxWidth);
  const end = (commit: boolean) => {
    const held = drag.current;
    drag.current = null;
    setDragging(null);
    if (!commit || held === null || held.width === held.startWidth) return;
    setSaved(held.width);
    try {
      localStorage.setItem(PANEL_WIDTH_STORAGE_KEY, String(held.width));
    } catch {
      // Resizing remains usable for this visit when browser storage is unavailable.
    }
  };
  return {
    width,
    rowRef: setRow,
    handle: {
      onPointerDown: (event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { startX: event.clientX, startWidth: width, width };
        setDragging(width);
      },
      onPointerMove: (event) => {
        const held = drag.current;
        if (held === null) return;
        // The handle is on the panel's left edge, so moving left widens it.
        held.width = clampPanelWidth(held.startWidth + held.startX - event.clientX, maxWidth);
        setDragging(held.width);
      },
      onPointerUp: () => end(true),
      onPointerCancel: () => end(false),
    },
  };
}
