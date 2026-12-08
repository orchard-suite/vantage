// upstream: t3code apps/web/src/components/chat/ComposerCommandMenuLayer.tsx@5860bfcc94085d5f1496f85ad251960f8606aa6e
/**
 * Where the menu over the box floats: as wide as the box, its bottom on the
 * box's top edge, as tall as the room above allows. It follows the box as
 * the page scrolls or resizes.
 */
import { useDeferredValue, useLayoutEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { observeResize } from '../lib/observe-resize.ts';
import { composerFloatingLayerProps } from './event-scope.ts';

interface Position {
  readonly bottom: number;
  readonly left: number;
  readonly maxHeight: number;
  readonly width: number;
}

const samePosition = (a: Position, b: Position): boolean => a.bottom === b.bottom && a.left === b.left && a.maxHeight === b.maxHeight && a.width === b.width;

/** Mounts the layer one deferred render after `open` turns true, so the keystroke that opened it paints first. */
export function DeferredComposerCommandMenuLayer({ open, ...props }: Parameters<typeof ComposerCommandMenuLayer>[0] & { readonly open: boolean }) {
  const mounted = useDeferredValue(open, false);
  return open && mounted ? <ComposerCommandMenuLayer {...props} /> : null;
}

export function ComposerCommandMenuLayer(props: { readonly anchor: HTMLElement | null; readonly children: ReactNode }) {
  const { anchor } = props;
  const [position, setPosition] = useState<Position | null>(null);

  useLayoutEffect(() => {
    if (!anchor) return;
    const updatePosition = (): void => {
      const surface = anchor.closest<HTMLElement>('[data-chat-composer-surface="true"]') ?? anchor;
      const rect = surface.getBoundingClientRect();
      if (rect.width <= 0) {
        setPosition(null);
        return;
      }
      const spaceAbove = rect.top;
      const maxHeight = Math.min(Math.max(96, spaceAbove - 24), window.innerHeight);
      const next = { bottom: Math.min(window.innerHeight - spaceAbove, window.innerHeight - maxHeight), left: rect.left, maxHeight, width: rect.width };
      setPosition((current) => (current && samePosition(current, next) ? current : next));
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    const observed: Element[] = [];
    for (let element: Element | null = anchor; element; element = element.parentElement) observed.push(element);
    const stopObserving = observeResize(observed, updatePosition);
    return () => {
      stopObserving();
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [anchor]);

  if (!anchor || !position) return null;
  return createPortal(
    <div {...composerFloatingLayerProps} className="pointer-events-auto fixed z-50 flex flex-col pb-1" data-composer-drawer-layer="true" style={{ bottom: position.bottom, left: position.left, maxHeight: position.maxHeight, width: position.width }}>
      {props.children}
    </div>,
    document.body,
  );
}
