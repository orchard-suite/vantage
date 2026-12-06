// upstream: t3code kit.controls@9133a6ed9d5a6e6481f7f9ede2f1505c2a3272b6
/**
 * A tooltip on one trigger. Inside a `TooltipScrollDismissArea` a scroll
 * closes the tooltip the pointer opened, since its trigger has moved away;
 * one the keyboard opened stays, because focus is still on its trigger.
 */
import { Tooltip as TooltipPrimitive } from '@base-ui/react/tooltip';
import { createContext, use, useEffect, useRef, useState, type ComponentProps, type RefObject } from 'react';
import { cn } from './cn.ts';
import { LAYER, POP } from './layers.ts';

const TooltipProvider = TooltipPrimitive.Provider;

export type TooltipVariant = 'default' | 'glass' | 'code' | 'path';

type TooltipActionsRef = RefObject<TooltipPrimitive.Root.Actions | null>;

// The compiler freezes context values; update hovered tooltips through calls instead of shared ref writes.
function createTooltipHoverTracker() {
  let hovered: { trigger: HTMLElement; owner: object; close: () => void } | null = null;
  return {
    hover(trigger: HTMLElement, owner: object, close: () => void) {
      hovered = { trigger, owner, close };
    },
    release(owner: object) {
      if (hovered?.owner === owner) hovered = null;
    },
    dismissUnfocused() {
      const tooltip = hovered;
      if (!tooltip) return;
      const focused = tooltip.trigger.ownerDocument.activeElement;
      if (focused && tooltip.trigger.contains(focused) && focused.matches(':focus-visible')) return;
      hovered = null;
      tooltip.close();
    },
  };
}

type TooltipHoverTracker = ReturnType<typeof createTooltipHoverTracker>;
const TooltipHoverContext = createContext<TooltipActionsRef | null>(null);
const TooltipScrollContext = createContext<{ tracker: TooltipHoverTracker; holdPositionOnExit: boolean } | null>(null);

function TooltipScrollDismissArea({ holdPositionOnExit = false, onScrollCapture, ...props }: ComponentProps<'div'> & { holdPositionOnExit?: boolean }) {
  const [tracker] = useState(createTooltipHoverTracker);
  return (
    <TooltipScrollContext value={{ tracker, holdPositionOnExit }}>
      <div
        {...props}
        onScrollCapture={(event) => {
          onScrollCapture?.(event);
          tracker.dismissUnfocused();
        }}
      />
    </TooltipScrollContext>
  );
}

function Tooltip<Payload>(props: TooltipPrimitive.Root.Props<Payload>) {
  const tracker = useTooltipScrollTracker();
  const localActionsRef = useRef<TooltipPrimitive.Root.Actions | null>(null);
  const actionsRef = props.actionsRef ?? localActionsRef;
  useEffect(() => () => tracker?.release(actionsRef), [actionsRef, tracker]);

  if (!tracker) return <TooltipPrimitive.Root {...props} />;
  return (
    <TooltipHoverContext value={actionsRef}>
      <TooltipPrimitive.Root
        {...props}
        actionsRef={actionsRef}
        onOpenChange={(open, details) => {
          props.onOpenChange?.(open, details);
          if (!open && !details.isCanceled) tracker.release(actionsRef);
        }}
      />
    </TooltipHoverContext>
  );
}

function TooltipTrigger(props: TooltipPrimitive.Trigger.Props) {
  const tracker = useTooltipScrollTracker();
  const actionsRef = use(TooltipHoverContext);
  if (!tracker || !actionsRef) return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" {...props} />;
  return (
    <TooltipPrimitive.Trigger
      data-slot="tooltip-trigger"
      {...props}
      onMouseEnter={(event) => {
        props.onMouseEnter?.(event);
        // Base UI also cancels delayed hover opens through this action.
        tracker.hover(event.currentTarget, actionsRef, () => actionsRef.current?.close());
      }}
    />
  );
}

function TooltipPositioner({ instantPosition = false, ...props }: TooltipPrimitive.Positioner.Props & { instantPosition?: boolean }) {
  const holdPositionOnExit = use(TooltipScrollContext)?.holdPositionOnExit;
  return (
    <TooltipPrimitive.Positioner
      className={cn(
        LAYER.tooltip,
        'pointer-events-none max-w-(--available-width) transition-[top,left,right,bottom,transform] duration-(--d-1) ease-out data-instant:transition-none',
        // Defer repositioning until the popup's fade finishes when its trigger scrolls away.
        holdPositionOnExit && 'data-closed:delay-(--d-1)',
        instantPosition && 'transition-none',
      )}
      data-slot="tooltip-positioner"
      {...props}
    />
  );
}

/** A path, broken only after a slash, so a long one wraps between its folders. */
function TooltipPath({ children }: { children: string }) {
  return (
    <span dir="ltr" className="whitespace-pre-wrap">
      {Array.from(children.matchAll(/[^\\/]*[\\/]+|[^\\/]+/gu), (segment) => (
        <span key={segment.index} className="inline-block max-w-full align-top">
          {segment[0]}
        </span>
      ))}
    </span>
  );
}

function TooltipPopup({
  className,
  align = 'center',
  sideOffset = 4,
  side = 'top',
  variant = 'default',
  anchor,
  instantPosition = false,
  children,
  ...props
}: TooltipPrimitive.Popup.Props & {
  align?: TooltipPrimitive.Positioner.Props['align'];
  side?: TooltipPrimitive.Positioner.Props['side'];
  sideOffset?: TooltipPrimitive.Positioner.Props['sideOffset'];
  variant?: TooltipVariant;
  anchor?: TooltipPrimitive.Positioner.Props['anchor'];
  /** Move to a new anchor at once rather than sliding from the previous one. */
  instantPosition?: boolean;
}) {
  const mono = variant === 'code' || variant === 'path';
  return (
    <TooltipPrimitive.Portal>
      <TooltipPositioner align={align} {...(anchor === undefined ? {} : { anchor })} side={side} sideOffset={sideOffset} instantPosition={instantPosition}>
        <TooltipPrimitive.Popup
          className={cn(
            POP,
            'relative flex rounded-s font-sans text-s',
            variant === 'glass' ? 'border border-line bg-raise text-ink shadow-2' : 'bg-ink text-bg shadow-1',
            mono ? 'wrap-anywhere text-left font-mono text-xs leading-relaxed' : 'max-w-80 wrap-anywhere whitespace-normal font-medium leading-snug',
            variant === 'code' && 'max-w-120',
            variant === 'path' && 'max-w-[min(30rem,var(--available-width))] data-open:pointer-events-auto',
            className,
          )}
          data-slot="tooltip-popup"
          {...props}
        >
          <div className="min-w-0 px-2 py-1" data-slot="tooltip-viewport">
            {variant === 'path' && typeof children === 'string' ? <TooltipPath>{children}</TooltipPath> : children}
          </div>
        </TooltipPrimitive.Popup>
      </TooltipPositioner>
    </TooltipPrimitive.Portal>
  );
}

/** The enclosing TooltipScrollDismissArea's tracker, for triggers that bypass TooltipTrigger. */
const useTooltipScrollTracker = () => use(TooltipScrollContext)?.tracker ?? null;
/** Whether the enclosing TooltipScrollDismissArea keeps a closing tooltip where it opened. */
const useTooltipHoldPositionOnExit = () => use(TooltipScrollContext)?.holdPositionOnExit ?? false;

export { Tooltip, TooltipPath, TooltipPopup, TooltipProvider, TooltipScrollDismissArea, TooltipTrigger, useTooltipHoldPositionOnExit, useTooltipScrollTracker };
