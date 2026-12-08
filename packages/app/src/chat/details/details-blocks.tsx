// upstream: t3code thread.details@7d506d4d63e9dedb4fa6feee44b38ed2ed41436b
/**
 * The card's blocks in the person's order, from T3's details blocks: each
 * one drags by the grip in its left gutter, with the pointer or the keys
 * (Space or Enter picks it up, the arrows move it, Space or Enter drops it,
 * Escape puts it back), and a line marks where it lands. Blocks stay put
 * while one moves; the order changes on the drop. A block that renders
 * nothing hides, and a divider follows only a block that shows.
 */
import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { cn } from '../ui/cn.ts';
import { GripIcon } from '../ui/icons.tsx';
import { blockLabel, moveThreadDetailsBlock, type ThreadDetailsBlockId } from './details-items.ts';
import { updateThreadDetailsSettings } from './details-settings.ts';

/** How far the pointer goes before a press on a grip becomes a drag. */
const DRAG_DISTANCE = 4;

interface Drag {
  readonly id: ThreadDetailsBlockId;
  readonly over: ThreadDetailsBlockId;
  readonly by: 'pointer' | 'keys';
}

export function ThreadDetailsBlocks({ order, blocks }: { readonly order: readonly ThreadDetailsBlockId[]; readonly blocks: Readonly<Record<ThreadDetailsBlockId, ReactNode>> }) {
  const listRef = useRef<HTMLDivElement>(null);
  const press = useRef<{ readonly id: ThreadDetailsBlockId; readonly y: number } | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [said, setSaid] = useState('');
  const shown = order.filter((id) => blocks[id] !== null);
  // A block that renders nothing is hidden by CSS, so a drag skips it.
  const movable = (): ThreadDetailsBlockId[] => [...(listRef.current?.querySelectorAll<HTMLElement>('[data-thread-details-block-id]') ?? [])].filter((el) => (el.querySelector('[data-thread-details-block]')?.childNodes.length ?? 0) > 0).map((el) => el.dataset.threadDetailsBlockId as ThreadDetailsBlockId);

  const start = (id: ThreadDetailsBlockId, by: Drag['by']) => {
    setDrag({ id, over: id, by });
    setSaid(`Picked up ${blockLabel(id)}.`);
  };
  const hover = (current: Drag, over: ThreadDetailsBlockId) => {
    if (over === current.over) return;
    setDrag({ ...current, over });
    setSaid(over === current.id ? `${blockLabel(current.id)} is back in its place.` : `${blockLabel(current.id)} is over ${blockLabel(over)}.`);
  };
  const drop = (current: Drag) => {
    setDrag(null);
    if (current.over === current.id) {
      setSaid(`Put ${blockLabel(current.id)} back.`);
      return;
    }
    setSaid(`Dropped ${blockLabel(current.id)} at ${blockLabel(current.over)}.`);
    updateThreadDetailsSettings({ order: moveThreadDetailsBlock(order, current.id, current.over) });
  };
  const cancel = (current: Drag) => {
    setDrag(null);
    setSaid(`Put ${blockLabel(current.id)} back.`);
  };

  const onKeyDown = (id: ThreadDetailsBlockId, event: KeyboardEvent) => {
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      if (drag === null) start(id, 'keys');
      else drop(drag);
    } else if (drag !== null && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      const ids = movable();
      const next = ids[Math.max(0, Math.min(ids.length - 1, ids.indexOf(drag.over) + (event.key === 'ArrowUp' ? -1 : 1)))];
      if (next !== undefined) hover(drag, next);
    } else if (drag !== null && event.key === 'Escape') {
      // Escape cancels the drag and nothing else, such as the popover around it.
      event.preventDefault();
      event.stopPropagation();
      cancel(drag);
    }
  };

  const overAt = (y: number): ThreadDetailsBlockId | null => {
    let best: { readonly id: ThreadDetailsBlockId; readonly distance: number } | null = null;
    for (const el of listRef.current?.querySelectorAll<HTMLElement>('[data-thread-details-block-id]') ?? []) {
      const rect = el.getBoundingClientRect();
      if (rect.height === 0) continue;
      const distance = Math.abs(rect.top + rect.height / 2 - y);
      if (best === null || distance < best.distance) best = { id: el.dataset.threadDetailsBlockId as ThreadDetailsBlockId, distance };
    }
    return best?.id ?? null;
  };
  const onPointerDown = (id: ThreadDetailsBlockId, event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    press.current = { id, y: event.clientY };
  };
  const onPointerMove = (event: PointerEvent) => {
    const held = press.current;
    if (held === null) return;
    if (drag === null) {
      if (Math.abs(event.clientY - held.y) >= DRAG_DISTANCE) start(held.id, 'pointer');
      return;
    }
    const over = overAt(event.clientY);
    if (over !== null) hover(drag, over);
  };
  const onPointerUp = () => {
    press.current = null;
    if (drag?.by === 'pointer') drop(drag);
  };

  const draggedIndex = drag ? shown.indexOf(drag.id) : -1;
  return (
    <div ref={listRef} className="contents">
      <span role="status" aria-live="assertive" className="sr-only">
        {said}
      </span>
      {shown.map((id, index) => (
        <div key={id} data-thread-details-unit className="not-has-[[data-thread-details-block]:not(:empty)]:hidden border-line [[data-thread-details-unit]:has([data-thread-details-block]:not(:empty))~&]:border-t">
          <div data-thread-details-block-id={id} className={cn('group/block relative has-[>div:last-child:empty]:hidden', drag?.id === id && 'opacity-40')}>
            {drag !== null && drag.over === id && drag.id !== id ? <div data-thread-details-drop-line aria-hidden className={cn('pointer-events-none absolute inset-x-2 z-10 h-0.5 rounded-pill bg-accent', draggedIndex < index ? '-bottom-px' : '-top-px')} /> : null}
            <button
              type="button"
              aria-label={`Move ${blockLabel(id)}`}
              aria-roledescription="sortable"
              aria-pressed={drag?.id === id}
              data-dragging={drag?.id === id || undefined}
              // Out of flow even without styles, or it skews the card's measured height.
              style={{ position: 'absolute' }}
              className={cn('start-0 top-2 z-10 flex h-8 w-2.5 cursor-grab touch-none items-center justify-center rounded-s border-0 bg-transparent p-0 text-faint opacity-0 outline-none hover:text-ink focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset active:cursor-grabbing group-hover/block:opacity-100 group-has-[[data-thread-details-compact-rows]]/block:h-6 pointer-coarse:hidden', drag?.id === id && 'opacity-100')}
              onKeyDown={(event) => onKeyDown(id, event)}
              onBlur={() => (drag?.by === 'keys' ? cancel(drag) : undefined)}
              onPointerDown={(event) => onPointerDown(id, event)}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={() => {
                press.current = null;
                if (drag) cancel(drag);
              }}
            >
              <GripIcon className="size-3" />
            </button>
            <div data-thread-details-block>{blocks[id]}</div>
          </div>
        </div>
      ))}
    </div>
  );
}
