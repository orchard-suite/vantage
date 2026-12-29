/**
 * A finger held on a row, where a mouse would hover: after half a second it
 * says which element was held, and the tap that ends it does nothing else.
 * A finger that moves is a scroll.
 */
import { useRef, type MouseEvent, type PointerEvent } from 'react';

const HOLD_MS = 500;
const SLOP_PX = 10;

export interface LongPress {
  readonly onPointerDown: (e: PointerEvent) => void;
  readonly onPointerMove: (e: PointerEvent) => void;
  readonly onPointerUp: () => void;
  readonly onPointerCancel: () => void;
  readonly onClickCapture: (e: MouseEvent) => void;
  readonly onContextMenu: (e: MouseEvent) => void;
}

/** `match` is the selector of what can be held. */
export function useLongPress(match: string, onHold: (held: HTMLElement) => void): LongPress {
  const at = useRef<{ readonly x: number; readonly y: number; readonly timer: ReturnType<typeof setTimeout> } | null>(null);
  const held = useRef(false);
  const stop = () => {
    clearTimeout(at.current?.timer);
    at.current = null;
  };
  return {
    onPointerDown: (e) => {
      stop();
      held.current = false;
      const el = e.pointerType === 'mouse' ? null : (e.target as Element).closest<HTMLElement>(match);
      if (!el) return;
      const timer = setTimeout(() => {
        held.current = true;
        onHold(el);
      }, HOLD_MS);
      at.current = { x: e.clientX, y: e.clientY, timer };
    },
    onPointerMove: (e) => {
      if (at.current && Math.hypot(e.clientX - at.current.x, e.clientY - at.current.y) > SLOP_PX) stop();
    },
    onPointerUp: stop,
    onPointerCancel: stop,
    onClickCapture: (e) => {
      if (!held.current) return;
      held.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
    // A phone's own menu for a held thing would cover the card.
    onContextMenu: (e) => {
      if (at.current || held.current) e.preventDefault();
    },
  };
}
