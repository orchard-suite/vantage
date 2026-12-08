// upstream: t3code thread.details@7d506d4d63e9dedb4fa6feee44b38ed2ed41436b
/**
 * The details card's frame, from T3's details card: inline at the top right
 * of the chat canvas when the chat keeps its room beside it, or a popover
 * from the header's toggle when it does not. Inline it shows until closed;
 * as a popover it shows when asked for, and it closes as the card goes
 * inline. It measures what it holds at each density, and drops to the
 * compact or essential form when the full one does not fit.
 */
import { useLayoutEffect, useState, type MouseEventHandler, type ReactNode } from 'react';
import { requestWorkspaceContentFocus, requestWorkspaceFocus, workspaceAreaProps } from '../keys/workspace-focus.ts';
import { observeResize } from '../lib/observe-resize.ts';
import { Button } from '../ui/button.tsx';
import { cn } from '../ui/cn.ts';
import { DetailsIcon } from '../ui/icons.tsx';
import { Popover, PopoverCreateHandle, PopoverPopup, PopoverTrigger } from '../ui/popover.tsx';
import { ScrollArea } from '../ui/scroll-area.tsx';
import { SharedTooltipTrigger } from '../ui/shared-tooltip.tsx';
import { chatLaneEndInset, resolveThreadDetailsCardDensity, resolveThreadDetailsCardLayout, THREAD_DETAILS_CARD_GAP, type ThreadDetailsCardPlacement, type ThreadDetailsDensity } from './details-layout.ts';
import { setThreadDetailsOpen, threadDetailsOpen, toggleThreadDetails, useThreadDetailsOpen, type ThreadDetailsPresentation } from './details-settings.ts';

export type DetailsHandle = ReturnType<typeof PopoverCreateHandle>;
export const createDetailsHandle = (): DetailsHandle => PopoverCreateHandle();

export interface DetailsCanvas {
  readonly placement: ThreadDetailsCardPlacement | null;
  readonly mode: ThreadDetailsPresentation;
  readonly height: number;
  /** What the chat lane gives up at its end to clear the inline card. */
  readonly laneEndInset: number;
}

/** Measures the canvas and says where the card goes and how the chat lane makes room. */
export function useDetailsCanvas(canvas: HTMLElement | null, conversationId: string | null): DetailsCanvas {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    if (canvas === null) return;
    const measure = () => setSize((s) => (s.width === canvas.clientWidth && s.height === canvas.clientHeight ? s : { width: canvas.clientWidth, height: canvas.clientHeight }));
    measure();
    return observeResize(canvas, measure);
  }, [canvas]);
  const placement = resolveThreadDetailsCardLayout({ container: size });
  const inlineOpen = useThreadDetailsOpen(conversationId, 'inline');
  return { placement, mode: placement ? 'inline' : 'popover', height: size.height, laneEndInset: inlineOpen ? chatLaneEndInset({ containerWidth: size.width, card: placement }) : 0 };
}

/** The header's toggle: it shows or hides the inline card, or opens the popover. */
export function ThreadDetailsToggle({ conversationId, mode, handle, shortcut }: { readonly conversationId: string | null; readonly mode: ThreadDetailsPresentation; readonly handle: DetailsHandle; readonly shortcut: string | null }) {
  const open = useThreadDetailsOpen(conversationId, mode);
  if (conversationId === null) return null;
  const button = (
    <Button variant="ghost" size="icon-xs" aria-label="Toggle conversation details" aria-pressed={open} onClick={mode === 'inline' ? () => toggleDetails(conversationId, 'inline') : undefined}>
      <DetailsIcon />
    </Button>
  );
  return <SharedTooltipTrigger side="bottom" label={shortcut ? `Toggle conversation details (${shortcut})` : 'Toggle conversation details'} render={<span className="flex shrink-0" data-thread-panel-toggle />}>{mode === 'popover' ? <PopoverTrigger handle={handle} render={button} /> : button}</SharedTooltipTrigger>;
}

/** Shows or hides the card the way it is shown now, and moves focus with it. */
export function toggleDetails(conversationId: string, mode: ThreadDetailsPresentation): void {
  if (mode === 'inline') {
    if (!threadDetailsOpen(conversationId, 'inline')) requestWorkspaceFocus({ area: 'details' });
    else if (document.activeElement?.closest('[data-workspace-area="details"]')) requestWorkspaceContentFocus();
  }
  toggleThreadDetails(conversationId, mode);
}

export interface ThreadDetailsCardProps {
  readonly conversationId: string;
  readonly canvas: DetailsCanvas;
  readonly handle: DetailsHandle;
  /** Changes when the set of rendered items changes, so heights are measured again. */
  readonly contentKey: string;
  readonly onContextMenu?: MouseEventHandler<HTMLDivElement>;
  readonly children: (density: ThreadDetailsDensity) => ReactNode;
}

export function ThreadDetailsCard({ conversationId, canvas, handle, contentKey, onContextMenu, children }: ThreadDetailsCardProps) {
  const { placement, mode } = canvas;
  const inlineOpen = useThreadDetailsOpen(conversationId, 'inline');
  const popoverOpen = useThreadDetailsOpen(conversationId, 'popover');
  const key = `${conversationId}:${placement?.width ?? 'popup'}:${contentKey}`;
  const [measured, setMeasured] = useState({ key, heights: { full: 0, compact: 0 } });
  const heights = measured.key === key ? measured.heights : { full: 0, compact: 0 };
  const height = placement?.height ?? Math.max(0, canvas.height - 52);
  const density = resolveThreadDetailsCardDensity(height, heights);
  const [content, setContent] = useState<HTMLDivElement | null>(null);

  // A popover flag left set would reopen it unasked when the card goes back to a popover.
  useLayoutEffect(() => {
    if (mode === 'inline' && popoverOpen) setThreadDetailsOpen(conversationId, 'popover', false);
  }, [mode, popoverOpen, conversationId]);

  // Measures each density's height once it renders; lists that scroll as they grow do not count.
  useLayoutEffect(() => {
    if (content === null || density === 'essential') return;
    const measure = () => {
      const frame = content.closest<HTMLElement>('[data-thread-details-card]');
      const next = content.offsetHeight + (frame ? frame.offsetHeight - frame.clientHeight : 0);
      const lists = content.querySelectorAll<HTMLElement>('[data-thread-relationships-panel], [data-thread-side-chats-panel], [data-thread-details-issue-list], [data-thread-details-task-list]');
      const fitting = next - [...lists].reduce((sum, list) => sum + list.offsetHeight, 0);
      setMeasured((current) => {
        const held = current.key === key ? current.heights : { full: 0, compact: 0 };
        return current.key === key && held[density] === fitting ? current : { key, heights: { ...held, [density]: fitting } };
      });
    };
    measure();
    return observeResize(content, measure);
  }, [content, density, key]);

  const area = workspaceAreaProps('details', 3, 'Conversation details');
  const card = (
    <div className={cn('isolate grid max-h-full grid-rows-[minmax(0,1fr)] overflow-hidden', mode === 'popover' ? 'max-h-[min(calc(100dvh-6.5rem),calc(var(--available-height,100dvh)-1rem))]' : 'rounded-2xl border border-line bg-raise shadow-2')} style={placement ? { maxHeight: height } : undefined} onContextMenu={onContextMenu} data-thread-details-card>
      <ScrollArea scrollFade className="min-h-0">
        <div ref={setContent}>{children(density)}</div>
      </ScrollArea>
    </div>
  );
  return (
    <Popover
      handle={handle}
      open={mode === 'popover' && popoverOpen}
      onOpenChange={(open, details) => {
        // A click in the find bar leaves the card open.
        const target = details.reason === 'outside-press' ? details.event.target : null;
        if (!open && target instanceof Element && target.closest('[data-thread-find-bar]')) {
          details.cancel();
          return;
        }
        setThreadDetailsOpen(conversationId, 'popover', open);
      }}
    >
      {placement && inlineOpen ? (
        <aside {...area} className="absolute z-20" style={{ right: placement.right, top: placement.y, width: placement.width, maxHeight: height }} data-density={density} data-thread-details-panel="inline">
          {card}
        </aside>
      ) : null}
      {/* In the tree in both modes, so a popup that closes as the card goes inline finishes closing. */}
      <PopoverPopup
        {...(mode === 'popover' ? area : {})}
        role="dialog"
        initialFocus={() => {
          requestWorkspaceFocus({ area: 'details' });
          return false;
        }}
        align="end"
        alignOffset={THREAD_DETAILS_CARD_GAP - 8}
        collisionAvoidance={{ side: 'shift', align: 'shift', fallbackAxisSide: 'none' }}
        side="bottom"
        padding="none"
      >
        {mode === 'popover' ? (
          <div data-density={density} data-thread-details-panel="popover" className="w-70">
            {card}
          </div>
        ) : null}
      </PopoverPopup>
    </Popover>
  );
}
