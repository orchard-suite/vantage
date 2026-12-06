// upstream: t3code kit.controls@9133a6ed9d5a6e6481f7f9ede2f1505c2a3272b6
/** A panel that opens from a trigger and holds controls: a picker, a small form, a card of detail. */
import { Popover as PopoverPrimitive } from '@base-ui/react/popover';
import { cn } from './cn.ts';
import { renderClosingPositioner } from './closing-positioner.tsx';
import { LAYER, POP, SURFACE } from './layers.ts';
import { OpenPopupRegistration, PopupActionsProvider, usePopupActionsRef } from './open-popups.tsx';

const PopoverCreateHandle = PopoverPrimitive.createHandle;

function Popover<Payload = unknown>(props: PopoverPrimitive.Root.Props<Payload>) {
  const actionsRef = usePopupActionsRef(props.actionsRef);
  return (
    <PopupActionsProvider value={actionsRef}>
      <PopoverPrimitive.Root {...props} actionsRef={actionsRef} />
    </PopupActionsProvider>
  );
}

function PopoverTrigger(props: PopoverPrimitive.Trigger.Props) {
  return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />;
}

const WIDTH = { auto: '', sm: 'w-64', md: 'w-80', lg: 'w-96' } as const;

const PADDING = {
  default: 'py-4 [--viewport-inline-padding:--spacing(4)]',
  compact: 'py-2 [--viewport-inline-padding:--spacing(3)]',
  none: 'rounded-[inherit] py-0 [--viewport-inline-padding:0px]',
} as const;

function PopoverPopup({
  children,
  className,
  padding = 'default',
  width = 'auto',
  side = 'bottom',
  align = 'center',
  sideOffset = 4,
  alignOffset = 0,
  collisionAvoidance,
  tooltipStyle = false,
  keepMounted = false,
  anchor,
  touchBackdrop = false,
  ...props
}: PopoverPrimitive.Popup.Props & {
  padding?: keyof typeof PADDING;
  side?: PopoverPrimitive.Positioner.Props['side'];
  align?: PopoverPrimitive.Positioner.Props['align'];
  sideOffset?: PopoverPrimitive.Positioner.Props['sideOffset'];
  alignOffset?: PopoverPrimitive.Positioner.Props['alignOffset'];
  collisionAvoidance?: PopoverPrimitive.Positioner.Props['collisionAvoidance'];
  /** Draws it as small as a tooltip, for a hint that holds a link or a button. */
  tooltipStyle?: boolean;
  keepMounted?: boolean;
  anchor?: PopoverPrimitive.Positioner.Props['anchor'];
  width?: keyof typeof WIDTH;
  touchBackdrop?: boolean;
}) {
  // Viewport rekeys on close; persistent single-trigger forms need stable containers for drafts and submit guards.
  const Viewport = keepMounted ? 'div' : PopoverPrimitive.Viewport;
  return (
    <PopoverPrimitive.Portal keepMounted={keepMounted}>
      {/* A kept-mounted portal stays mounted while closed, so it cannot tell when it is open. */}
      {keepMounted ? null : <OpenPopupRegistration />}
      {touchBackdrop ? (
        // On touch, the backdrop consumes outside taps so closing cannot also activate the control beneath.
        <PopoverPrimitive.Backdrop className={cn(LAYER.popup, 'fixed inset-0 hidden pointer-coarse:block')} data-slot="popover-backdrop" />
      ) : null}
      <PopoverPrimitive.Positioner
        align={align}
        alignOffset={alignOffset}
        {...(anchor === undefined ? {} : { anchor })}
        {...(collisionAvoidance === undefined ? {} : { collisionAvoidance })}
        className={cn(
          LAYER.popup,
          'h-(--positioner-height) max-h-(--available-height) w-(--positioner-width) max-w-(--available-width) data-anchor-hidden:pointer-events-none data-anchor-hidden:opacity-0',
          // Kept-mounted positioners first paint at the window origin, so a transform transition slides them in from there.
          !keepMounted && 'transition-transform duration-(--d-1) ease-out data-instant:transition-none',
        )}
        data-slot="popover-positioner"
        render={renderClosingPositioner}
        side={side}
        sideOffset={sideOffset}
      >
        <PopoverPrimitive.Popup
          className={cn(
            SURFACE,
            POP,
            'relative flex h-(--popup-height,auto) w-(--popup-width,auto) rounded-l font-sans text-m transition-[width,height,scale,opacity]',
            tooltipStyle && 'w-fit rounded-s text-s shadow-1 focus-visible:shadow-1!',
            width !== 'auto' && ['max-w-[calc(100vw-2rem)]', WIDTH[width]],
            className,
          )}
          data-slot="popover-popup"
          {...props}
        >
          <Viewport
            className={cn(
              'relative size-full max-h-(--available-height) overflow-clip px-(--viewport-inline-padding) data-instant:transition-none **:data-current:w-[calc(var(--popup-width)-2*var(--viewport-inline-padding)-2px)] **:data-current:opacity-100 **:data-current:transition-opacity **:data-current:data-ending-style:opacity-0 **:data-current:data-starting-style:opacity-0 **:data-previous:w-[calc(var(--popup-width)-2*var(--viewport-inline-padding)-2px)] **:data-previous:opacity-100 **:data-previous:transition-opacity **:data-previous:data-ending-style:opacity-0 **:data-previous:data-starting-style:opacity-0',
              tooltipStyle && padding === 'default' ? 'py-1 [--viewport-inline-padding:--spacing(2)]' : PADDING[padding],
              !tooltipStyle && 'not-data-transitioning:overflow-y-auto',
            )}
            data-slot="popover-viewport"
          >
            {children}
          </Viewport>
        </PopoverPrimitive.Popup>
      </PopoverPrimitive.Positioner>
    </PopoverPrimitive.Portal>
  );
}

function PopoverClose(props: PopoverPrimitive.Close.Props) {
  return <PopoverPrimitive.Close data-slot="popover-close" {...props} />;
}

function PopoverTitle({ className, ...props }: PopoverPrimitive.Title.Props) {
  return <PopoverPrimitive.Title className={cn('m-0 font-semibold text-m leading-none', className)} data-slot="popover-title" {...props} />;
}

export { Popover, PopoverClose, PopoverPopup as PopoverContent, PopoverCreateHandle, PopoverPopup, PopoverTitle, PopoverTrigger };
