// upstream: t3code kit.controls@7c6d78336c9655ac43953bbe0d82c0fa165269a2
/**
 * A dialog over the page, and the alert dialog that asks before something
 * that cannot be taken back. On a phone it rises from the bottom edge. A
 * dialog opens with focus on its action, so Enter confirms; a touch open
 * focuses the dialog itself, so no keyboard slides up.
 */
import { AlertDialog as AlertDialogPrimitive } from '@base-ui/react/alert-dialog';
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { useRender } from '@base-ui/react/use-render';
import { createContext, use, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { Button, type ButtonProps, type ButtonSize, type ButtonVariant } from './button.tsx';
import { cn } from './cn.ts';
import { CloseIcon } from './icons.tsx';
import { LAYER } from './layers.ts';
import { ScrollArea } from './scroll-area.tsx';

const BACKDROP = cn(LAYER.dialog, 'fixed inset-0 bg-scrim transition-opacity duration-(--d-2) ease-out data-starting-style:opacity-0 data-ending-style:opacity-0');
const VIEWPORT = cn(LAYER.dialog, 'fixed inset-0 grid grid-rows-[1fr_auto_1fr] justify-items-center p-4');
const POPUP =
  'relative row-start-2 flex max-h-full min-h-0 w-full min-w-0 max-w-lg -translate-y-[calc(1.25rem*var(--nested-dialogs))] scale-[calc(1-0.1*var(--nested-dialogs))] flex-col rounded-xl border border-line bg-raise font-sans text-m text-ink opacity-[calc(1-0.1*var(--nested-dialogs))] shadow-3 outline-none transition-[scale,opacity,translate] duration-(--d-2) ease-out focus-visible:shadow-3! data-starting-style:scale-98 data-starting-style:opacity-0 data-ending-style:scale-98 data-ending-style:opacity-0 data-nested:data-starting-style:translate-y-8 data-nested:data-ending-style:translate-y-8 data-nested-dialog-open:origin-top';
const SHEET = 'narrow:max-w-none narrow:rounded-none narrow:border-x-0 narrow:border-b-0 narrow:data-starting-style:translate-y-4 narrow:data-ending-style:translate-y-4';
const SHEET_VIEWPORT = 'narrow:grid-rows-[1fr_auto] narrow:p-0 narrow:pt-12';
const FOOTER = 'flex flex-col-reverse gap-2 px-6 roomy:flex-row roomy:flex-wrap roomy:justify-end roomy:rounded-b-[inherit]';

const ControlledOpenContext = createContext<boolean | undefined>(undefined);

/** Keeps the last contents on screen while a dialog closes, so its words do not vanish before it fades. */
function RetainedWhileClosed({ open, children }: { open: boolean; children: ReactNode }) {
  const controlledOpen = use(ControlledOpenContext);
  const isOpen = open && controlledOpen !== false;
  const [retained, setRetained] = useState(children);
  if (isOpen && retained !== children) setRetained(children);
  return isOpen ? children : retained;
}

function renderRetainedPopup(props: ComponentProps<'div'>, state: { open: boolean }) {
  return (
    <div {...props}>
      <RetainedWhileClosed open={state.open}>{props.children}</RetainedWhileClosed>
    </div>
  );
}

function useDialogActionInitialFocus() {
  const popupRef = useRef<HTMLDivElement>(null);
  const initialFocus = (openType: string) => {
    // Match Base UI: touch opens focus the popup to avoid opening the virtual keyboard.
    if (openType === 'touch') return popupRef.current;
    return popupRef.current?.querySelector<HTMLElement>('[data-slot="dialog-action"]:not(:disabled):not([aria-disabled="true"])') ?? true;
  };
  return { popupRef, initialFocus };
}

function Dialog<Payload>(props: DialogPrimitive.Root.Props<Payload>) {
  return (
    <ControlledOpenContext value={props.open}>
      <DialogPrimitive.Root {...props} />
    </ControlledOpenContext>
  );
}

const DialogPortal = DialogPrimitive.Portal;

function DialogTrigger(props: DialogPrimitive.Trigger.Props) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}

function DialogClose(props: DialogPrimitive.Close.Props) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />;
}

function DialogBackdrop({ className, ...props }: DialogPrimitive.Backdrop.Props) {
  return <DialogPrimitive.Backdrop forceRender className={cn(BACKDROP, className)} data-slot="dialog-backdrop" {...props} />;
}

function DialogViewport({ className, ...props }: DialogPrimitive.Viewport.Props) {
  return <DialogPrimitive.Viewport className={cn(VIEWPORT, className)} data-slot="dialog-viewport" {...props} />;
}

function DialogPopup({
  className,
  children,
  showCloseButton = true,
  closeButtonSize = 'icon',
  bottomStickOnMobile = true,
  ...props
}: DialogPrimitive.Popup.Props & { showCloseButton?: boolean; closeButtonSize?: ButtonSize; bottomStickOnMobile?: boolean }) {
  const { popupRef, initialFocus } = useDialogActionInitialFocus();
  const popup = useRender({
    ref: popupRef,
    render: (
      <DialogPrimitive.Popup className={cn(POPUP, bottomStickOnMobile && SHEET, className)} data-slot="dialog-popup" initialFocus={initialFocus} render={renderRetainedPopup} {...props}>
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close aria-label="Close" className="absolute end-2 top-2" render={<Button size={closeButtonSize} variant="ghost" />}>
            <CloseIcon />
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Popup>
    ),
  });
  return (
    <DialogPortal>
      <DialogBackdrop />
      <DialogViewport className={cn(bottomStickOnMobile && SHEET_VIEWPORT)}>{popup}</DialogViewport>
    </DialogPortal>
  );
}

type DialogActionProps = Omit<ButtonProps, 'variant'> & { variant?: Exclude<ButtonVariant, `${string}destructive${string}`> };

/** The button a dialog opens on. Never a destructive one: Enter must not delete. */
function DialogAction(props: DialogActionProps) {
  return <Button data-slot="dialog-action" {...props} />;
}

function DialogHeader({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('flex flex-col gap-2 p-6 narrow:pb-4', className)} data-slot="dialog-header" {...props} />;
}

function DialogFooter({ className, variant = 'default', ...props }: ComponentProps<'div'> & { variant?: 'default' | 'bare' }) {
  return <div className={cn(FOOTER, variant === 'default' && 'border-line border-t bg-panel py-4', variant === 'bare' && 'py-4', className)} data-slot="dialog-footer" {...props} />;
}

function DialogTitle({ className, ...props }: DialogPrimitive.Title.Props) {
  return <DialogPrimitive.Title className={cn('m-0 wrap-anywhere font-semibold text-xl leading-snug', className)} data-slot="dialog-title" {...props} />;
}

function DialogDescription({ className, ...props }: DialogPrimitive.Description.Props) {
  return <DialogPrimitive.Description className={cn('m-0 text-m text-muted', className)} data-slot="dialog-description" {...props} />;
}

function DialogPanel({ className, scrollFade = true, ...props }: ComponentProps<'div'> & { scrollFade?: boolean }) {
  return (
    <ScrollArea scrollFade={scrollFade}>
      <div className={cn('space-y-4 p-6 in-[[data-slot=dialog-popup]:has([data-slot=dialog-header])]:pt-1', className)} data-slot="dialog-panel" {...props} />
    </ScrollArea>
  );
}

function AlertDialog<Payload>(props: AlertDialogPrimitive.Root.Props<Payload>) {
  return (
    <ControlledOpenContext value={props.open}>
      <AlertDialogPrimitive.Root {...props} />
    </ControlledOpenContext>
  );
}

function AlertDialogPopup({ className, bottomStickOnMobile = true, portalContainer, ...props }: AlertDialogPrimitive.Popup.Props & { bottomStickOnMobile?: boolean; portalContainer?: AlertDialogPrimitive.Portal.Props['container'] }) {
  const { popupRef, initialFocus } = useDialogActionInitialFocus();
  const popup = useRender({
    ref: popupRef,
    render: <AlertDialogPrimitive.Popup className={cn(POPUP, bottomStickOnMobile && SHEET, className)} data-slot="alert-dialog-popup" initialFocus={initialFocus} render={renderRetainedPopup} {...props} />,
  });
  return (
    <AlertDialogPrimitive.Portal {...(portalContainer === undefined ? {} : { container: portalContainer })}>
      <AlertDialogPrimitive.Backdrop forceRender className={BACKDROP} data-slot="alert-dialog-backdrop" />
      <AlertDialogPrimitive.Viewport className={cn(VIEWPORT, bottomStickOnMobile && SHEET_VIEWPORT)} data-slot="alert-dialog-viewport">
        {popup}
      </AlertDialogPrimitive.Viewport>
    </AlertDialogPrimitive.Portal>
  );
}

function AlertDialogHeader({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('flex min-h-0 flex-col gap-2 p-6 text-center narrow:pb-4 roomy:text-left', className)} data-slot="alert-dialog-header" {...props} />;
}

function AlertDialogFooter({ className, variant = 'default', ...props }: ComponentProps<'div'> & { variant?: 'default' | 'bare' }) {
  return <div className={cn(FOOTER, variant === 'default' && 'border-line border-t bg-panel py-4', variant === 'bare' && 'pb-6', className)} data-slot="alert-dialog-footer" {...props} />;
}

function AlertDialogTitle({ className, ...props }: AlertDialogPrimitive.Title.Props) {
  return <AlertDialogPrimitive.Title className={cn('m-0 wrap-anywhere shrink-0 font-semibold text-xl leading-snug', className)} data-slot="alert-dialog-title" {...props} />;
}

function AlertDialogDescription({ className, ...props }: AlertDialogPrimitive.Description.Props) {
  return <AlertDialogPrimitive.Description className={cn('m-0 wrap-anywhere max-h-[min(24rem,60dvh)] min-h-0 select-text overflow-y-auto overscroll-contain text-m text-muted', className)} data-slot="alert-dialog-description" {...props} />;
}

function AlertDialogClose(props: AlertDialogPrimitive.Close.Props) {
  return <AlertDialogPrimitive.Close data-slot="alert-dialog-close" {...props} />;
}

export {
  AlertDialog,
  DialogAction as AlertDialogAction,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
  Dialog,
  DialogAction,
  DialogBackdrop,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
  DialogViewport,
};
