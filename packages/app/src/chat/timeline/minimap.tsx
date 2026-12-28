// upstream: t3code timeline.minimap@6bf0941c9a070d2fedd63d683c51b645a20ec65d
/**
 * A rail of strips in the gutter beside the conversation, one for each
 * message the person sent, and one in the mark's color for each question
 * that still waits on them. A strip lights while its turn is in view;
 * hovering one shows what was asked and answered, and a click, the arrows,
 * or Enter jump to it. A wheel over the rail scrolls the conversation.
 */
import { useRef, useState, type MouseEvent } from 'react';
import { observeResize } from '../lib/observe-resize.ts';
import { Button } from '../ui/button.tsx';
import { cn } from '../ui/cn.ts';
import { ChevronDownIcon, ChevronUpIcon } from '../ui/icons.tsx';
import { SharedTooltipTrigger } from '../ui/shared-tooltip.tsx';
import { resolveTimelineMinimapHeightStyle, resolveTimelineMinimapIndexFromPointer, resolveTimelineMinimapMarkCount, resolveTimelineMinimapMarkIndex, resolveTimelineMinimapNavigationInteractive, resolveTimelineMinimapPreview, resolveTimelineMinimapTopPercent, TIMELINE_MINIMAP_MIN_ITEMS, type TimelineMinimapItem } from './minimap.logic.ts';

// A release outside the window can skip `mouseup`, so the next button-free `mousemove` also counts.
function onMouseButtonsReleased(onRelease: () => void): () => void {
  const check = (event: globalThis.MouseEvent) => {
    if (event.buttons !== 0) return;
    stop();
    onRelease();
  };
  const stop = () => {
    window.removeEventListener('mouseup', check);
    window.removeEventListener('mousemove', check);
  };
  window.addEventListener('mouseup', check);
  window.addEventListener('mousemove', check);
  return stop;
}

/** How far a strip shrinks with its distance from the one under the pointer. */
function stripScale(distance: number | null): string {
  if (distance === 0) return 'scale-x-100';
  if (distance === 1) return 'scale-x-[0.667]';
  if (distance === 2) return 'scale-x-[0.417]';
  return 'scale-x-[0.333]';
}

export function TimelineMinimap({
  hasPersistentGutter,
  hitStrip: { left: hitStripLeft, width: hitStripWidth },
  currentIndex,
  atEnd,
  items,
  stripMap,
  onWheel,
  onSelect,
}: {
  readonly hasPersistentGutter: boolean;
  readonly hitStrip: { readonly left: number; readonly width: number };
  readonly currentIndex: number | null;
  readonly atEnd: boolean;
  readonly items: readonly TimelineMinimapItem[];
  /** Each item's strip, which the timeline lights while its turn is in view. */
  readonly stripMap: Map<string, HTMLSpanElement>;
  readonly onWheel: (event: WheelEvent) => void;
  readonly onSelect: (item: TimelineMinimapItem) => void;
}) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const wheelTargetRef = (node: HTMLDivElement | null) => {
    if (!node) return;
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => node.removeEventListener('wheel', onWheel);
  };

  const [railHeight, setRailHeight] = useState(0);
  const railRef = (node: HTMLDivElement | null) => {
    if (!node) return;
    setRailHeight(node.getBoundingClientRect().height);
    return observeResize(node, ([entry]) => {
      if (entry) setRailHeight(entry.contentRect.height);
    });
  };

  const pressedOnStripRef = useRef(false);
  const [passThrough, setPassThrough] = useState(false);

  const resolvedActiveIndex = activeIndex !== null && activeIndex < items.length ? activeIndex : null;
  const activeItem = resolveTimelineMinimapPreview(resolvedActiveIndex === null ? null : (items[resolvedActiveIndex] ?? null));
  const navigationInteractive = resolveTimelineMinimapNavigationInteractive(hitStripWidth) && !passThrough;
  const activeTopPercent = resolvedActiveIndex === null ? 0 : resolveTimelineMinimapTopPercent(resolvedActiveIndex, items.length);
  const resolvedCurrentIndex = currentIndex !== null && currentIndex >= 0 && currentIndex < items.length ? currentIndex : null;
  const previousItem = resolvedCurrentIndex === null ? null : (items.slice(0, resolvedCurrentIndex).findLast((item) => !item.waits) ?? null);
  const nextItem = resolvedCurrentIndex === null || atEnd ? null : (items.slice(resolvedCurrentIndex + 1).find((item) => !item.waits) ?? null);

  // A rail too short for every item groups neighbours onto one strip; the pointer and keys still reach single items.
  const markCount = resolveTimelineMinimapMarkCount(items.length, railHeight);
  const marks: TimelineMinimapItem[][] = Array.from({ length: markCount }, () => []);
  for (const [index, item] of items.entries()) marks[resolveTimelineMinimapMarkIndex(index, items.length, markCount)]?.push(item);
  const activeMarkIndex = resolvedActiveIndex === null ? null : resolveTimelineMinimapMarkIndex(resolvedActiveIndex, items.length, markCount);

  const indexFromPointer = (event: MouseEvent<HTMLElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return resolveTimelineMinimapIndexFromPointer({ itemCount: items.length, railTop: rect.top, railHeight: rect.height, pointerY: event.clientY });
  };
  const moveActiveIndex = (delta: number) => setActiveIndex((current) => Math.max(0, Math.min(items.length - 1, (current ?? 0) + delta)));

  if (items.length < TIMELINE_MINIMAP_MIN_ITEMS) return null;

  return (
    <div
      className={cn('group/minimap pointer-events-none absolute bottom-0 left-0 top-0 z-30 w-18', hasPersistentGutter ? 'opacity-100' : 'hidden opacity-0 transition-opacity duration-(--d-1) hover:opacity-100 focus-within:opacity-100 pointer-fine:block')}
      data-testid="timeline-minimap"
      data-persistent-gutter={hasPersistentGutter ? 'true' : 'false'}
      ref={wheelTargetRef}
    >
      <div className="relative h-full w-full select-none">
        <div
          className={cn('absolute top-1/2 -translate-y-1/2', hitStripWidth > 0 && !passThrough ? 'pointer-events-auto' : 'pointer-events-none')}
          ref={railRef}
          onMouseDown={() => {
            if (pressedOnStripRef.current) return;
            pressedOnStripRef.current = true;
            onMouseButtonsReleased(() => {
              pressedOnStripRef.current = false;
            });
          }}
          onMouseMove={(event) => {
            // A drag that began over the conversation passes through the rail.
            if (event.buttons === 0 || pressedOnStripRef.current || passThrough) return;
            setPassThrough(true);
            onMouseButtonsReleased(() => setPassThrough(false));
          }}
          style={{ height: resolveTimelineMinimapHeightStyle(items.length), left: hitStripLeft, width: hitStripWidth }}
        >
          <NavigationButton direction="previous" disabled={previousItem === null} interactive={navigationInteractive} onClick={() => previousItem && onSelect(previousItem)} />
          <button
            aria-label={`Jump to message: ${activeItem?.userText ?? 'Your message'}`}
            className="absolute inset-y-0 left-0 m-0 w-full cursor-pointer appearance-none border-0 bg-transparent p-0 before:absolute before:inset-x-0 before:-inset-y-1 before:content-[''] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
            onBlur={() => setActiveIndex(null)}
            onClick={(event) => {
              const index = indexFromPointer(event);
              const selected = index === null ? null : (items[index] ?? null);
              if (selected) onSelect(selected);
              event.currentTarget.blur();
            }}
            onFocus={() => setActiveIndex((current) => current ?? resolvedCurrentIndex ?? 0)}
            // Escape closes the preview before anything around the timeline hears it.
            onKeyDownCapture={(event) => {
              if (event.key !== 'Escape' || activeItem === null || event.defaultPrevented) return;
              if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
              event.preventDefault();
              event.stopPropagation();
              setActiveIndex(null);
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') moveActiveIndex(1);
              else if (event.key === 'ArrowUp') moveActiveIndex(-1);
              else if (event.key === 'Home') setActiveIndex(0);
              else if (event.key === 'End') setActiveIndex(items.length - 1);
              else if (event.key === 'Enter' || event.key === ' ') {
                if (activeItem) onSelect(activeItem);
              } else return;
              event.preventDefault();
            }}
            onMouseLeave={() => setActiveIndex(null)}
            onMouseMove={(event) => {
              if (event.buttons !== 0 && !pressedOnStripRef.current) return;
              setActiveIndex(indexFromPointer(event));
            }}
            onMouseDown={(event) => event.preventDefault()}
            type="button"
          >
            {marks.map((markItems, index) => {
              const distance = activeMarkIndex === null ? null : Math.abs(index - activeMarkIndex);
              return (
                // Only transform and opacity move: every scroll lights a band of strips.
                <span
                  aria-hidden="true"
                  className={
                    markItems.some((item) => item.waits)
                      ? 'pointer-events-none absolute left-0 h-[3px] w-3.5 -translate-y-1/2 rounded-pill bg-mark'
                      : cn(
                          'pointer-events-none absolute left-0 h-0.5 w-6 origin-left -translate-y-1/2 rounded-pill transition-transform duration-(--d-1) after:absolute after:inset-0 after:rounded-pill after:bg-ink after:opacity-0 after:transition-opacity after:duration-(--d-1) data-[in-view=true]:after:opacity-60',
                          distance === 0 ? 'bg-muted' : 'bg-line2',
                          stripScale(distance),
                        )
                  }
                  data-in-view="false"
                  data-minimap-strip=""
                  key={markItems[0]?.id ?? index}
                  ref={(node) => {
                    if (!node) return;
                    for (const item of markItems) stripMap.set(item.id, node);
                    return () => {
                      for (const item of markItems) if (stripMap.get(item.id) === node) stripMap.delete(item.id);
                    };
                  }}
                  style={{ top: `${resolveTimelineMinimapTopPercent(index, markCount)}%` }}
                />
              );
            })}
            {activeItem ? (
              // Shown only: it lies over the conversation, and the strip keeps tracking under it.
              <span className="pointer-events-none absolute left-8 w-80 -translate-y-1/2" style={{ top: `${activeTopPercent}%` }} data-minimap-preview="">
                <span className="block rounded-xl border border-line bg-raise p-3 text-left text-ink shadow-3">
                  <span className={cn('max-w-full text-m font-medium leading-5', activeItem.waits ? 'line-clamp-3' : 'block truncate')}>{activeItem.userText ?? 'Your message'}</span>
                  {activeItem.assistantText ? <span className="mt-1 line-clamp-3 text-muted text-m leading-5">{activeItem.assistantText}</span> : null}
                </span>
              </span>
            ) : null}
          </button>
          <NavigationButton direction="next" disabled={nextItem === null} interactive={navigationInteractive} onClick={() => nextItem && onSelect(nextItem)} />
        </div>
      </div>
    </div>
  );
}

function NavigationButton({ direction, disabled, interactive, onClick }: { readonly direction: 'previous' | 'next'; readonly disabled: boolean; readonly interactive: boolean; readonly onClick: () => void }) {
  const previous = direction === 'previous';
  const label = previous ? 'Previous turn' : 'Next turn';
  const Icon = previous ? ChevronUpIcon : ChevronDownIcon;
  return (
    <span className={cn('absolute left-1 z-10 inline-flex -translate-x-1/2 opacity-0 transition-opacity duration-(--d-1) hover:opacity-100 focus-within:opacity-100', interactive ? 'pointer-events-auto' : 'pointer-events-none', previous ? 'bottom-[calc(100%+6px)]' : 'top-[calc(100%+6px)]')}>
      <SharedTooltipTrigger side={previous ? 'top' : 'bottom'} label={label} render={<Button aria-label={label} disabled={disabled} onClick={onClick} size="icon-micro" type="button" variant="ghost-muted" />}>
        <Icon className="size-4 text-ink" />
      </SharedTooltipTrigger>
    </span>
  );
}
