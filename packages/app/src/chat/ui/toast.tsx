// upstream: t3code kit.controls@9133a6ed9d5a6e6481f7f9ede2f1505c2a3272b6
/**
 * Toasts: short notices that stack in a corner, fan out on hover, and swipe
 * away. An anchored toast sits beside the control that raised it, such as
 * "Copied" by a copy button. A toast raised for one conversation shows only
 * while that conversation is on screen. An error's words can be copied.
 */
import { Toast } from '@base-ui/react/toast';
import { useEffect, useState, type CSSProperties, type ComponentPropsWithoutRef, type KeyboardEvent, type ReactNode } from 'react';
import { useCopy } from '../lib/use-copy.ts';
import { Button, buttonVariants } from './button.tsx';
import { cn } from './cn.ts';
import { CheckIcon, ChevronDownIcon, ChevronUpIcon, CloseIcon, CopyIcon, ErrorIcon, InfoIcon, WarningIcon, type GlyphProps } from './icons.tsx';
import { LAYER, POP, SURFACE } from './layers.ts';
import { SharedTooltipTrigger } from './shared-tooltip.tsx';
import { Spinner } from './spinner.tsx';
import { buildVisibleToastLayout, hasVisibleToastAction, shouldHideCollapsedToastContent, shouldRenderConversationToast } from './toast.logic.ts';

type ActionVariant = 'default' | 'destructive' | 'destructive-outline' | 'ghost' | 'link' | 'outline' | 'secondary';

export type ToastData = {
  /** The conversation the toast is about; it shows only while that one is on screen. */
  conversation?: string | null;
  leadingIcon?: ReactNode;
  tooltipStyle?: boolean;
  onClose?: (() => void) | undefined;
  /** Close after this long on screen, counting only while the page is visible and focused. */
  dismissAfterVisibleMs?: number;
  hideCopyButton?: boolean;
  additionalActions?: ReadonlyArray<{ id: string; props: ComponentPropsWithoutRef<'button'> }>;
  secondaryActionProps?: ComponentPropsWithoutRef<'button'>;
  secondaryActionVariant?: ActionVariant;
  /** The description is written for the person and must be read whole, so long errors keep it unclamped. */
  fullDescription?: boolean;
  expandableContent?: ReactNode;
  expandableLabels?: { expand?: string; collapse?: string };
  expandableDescriptionTrigger?: boolean;
  actionLayout?: 'inline' | 'stacked-end';
  actionVariant?: ActionVariant;
};

type BaseToastManager = ReturnType<typeof Toast.createToastManager<ToastData>>;
type ToastManagerListener = Parameters<BaseToastManager[' subscribe']>[0];
type ToastManagerEvent = Parameters<ToastManagerListener>[0];

/**
 * Base UI's manager drops events while no provider is subscribed. The app raises toasts from
 * before the first render, so hold those until a provider listens.
 */
function createBufferedToastManager(): BaseToastManager {
  const manager = Toast.createToastManager<ToastData>();
  const listeners = new Set<ToastManagerListener>();
  const pending: ToastManagerEvent[] = [];
  manager[' subscribe']((event) => {
    if (listeners.size === 0) {
      pending.push(event);
      return;
    }
    for (const listener of listeners) listener(event);
  });
  return {
    ...manager,
    ' subscribe'(listener) {
      listeners.add(listener);
      for (const event of pending.splice(0)) listener(event);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

const toastManager = createBufferedToastManager();
const anchoredToastManager = createBufferedToastManager();
type ToastId = ReturnType<typeof toastManager.add>;
const visibleTimeoutRemainingMs = new Map<ToastId, number>();

type ToastGlyph = (props: GlyphProps) => ReactNode;
const TOAST_ICONS: Record<string, ToastGlyph> = {
  error: ErrorIcon,
  info: InfoIcon,
  loading: ({ className }) => <Spinner className={className} />,
  success: CheckIcon,
  warning: WarningIcon,
};

const ERROR_DESCRIPTION_CLAMP_MIN_CHARS = 180;
function errorDescriptionClampClass(type: unknown, description: unknown, fullDescription: boolean | undefined): string | undefined {
  if (fullDescription || type !== 'error' || typeof description !== 'string') return undefined;
  return description.length < ERROR_DESCRIPTION_CLAMP_MIN_CHARS ? undefined : 'line-clamp-4';
}

const CORNER = 'absolute z-20 -top-1.5 -right-1.5';
const ORB = 'inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-pill border border-line bg-raise p-0 text-muted shadow-1 transition-colors hover:text-ink';
const DETAILS = 'mt-2 max-h-40 min-h-0 select-text overflow-y-auto overscroll-contain pr-0.5';
const DESCRIPTION = 'm-0 min-w-0 wrap-break-word text-muted';

function CopyErrorButton({ text }: { text: string }) {
  const { copy, copied } = useCopy();
  const label = copied ? 'Copied error' : 'Copy error';
  return (
    <SharedTooltipTrigger render={<Button size="icon-micro" variant="ghost-muted" aria-label={label} onClick={() => copy(text)} />} label={label}>
      {copied ? <CheckIcon className="size-3 text-ok-ink" /> : <CopyIcon className="size-3" />}
    </SharedTooltipTrigger>
  );
}

function ToastExpandableSection({ children, labels }: { children: ReactNode; labels: { expand?: string; collapse?: string } }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="min-w-0">
      <button aria-expanded={open} className="inline-flex cursor-pointer items-center gap-1 rounded-s border-0 bg-transparent px-0 py-0.5 text-left font-medium font-sans text-muted text-s transition-colors hover:text-ink" onClick={() => setOpen((prev) => !prev)} type="button">
        {open ? <ChevronUpIcon className="size-3.5 shrink-0" /> : <ChevronDownIcon className="size-3.5 shrink-0" />}
        {open ? (labels.collapse ?? 'Hide details') : (labels.expand ?? 'Show details')}
      </button>
      {open ? <div className={DETAILS}>{children}</div> : null}
    </div>
  );
}

function ToastDescriptionAndExpandable({ toastData, toastDescription, toastType }: { toastData: ToastData | undefined; toastDescription: unknown; toastType: unknown }) {
  const expandableContent = toastData?.expandableContent;
  const labels = toastData?.expandableLabels ?? {};
  const clamp = errorDescriptionClampClass(toastType, toastDescription, toastData?.fullDescription);
  const [open, setOpen] = useState(false);

  if (!expandableContent) return <Toast.Description className={cn(DESCRIPTION, 'select-text', clamp)} data-slot="toast-description" />;
  if (!toastData?.expandableDescriptionTrigger) {
    return (
      <>
        <Toast.Description className={cn(DESCRIPTION, 'select-text', clamp)} data-slot="toast-description" />
        <ToastExpandableSection labels={labels}>{expandableContent}</ToastExpandableSection>
      </>
    );
  }

  const label = open ? (labels.collapse ?? 'Hide details') : (labels.expand ?? 'Show details');
  const toggle = () => setOpen((v) => !v);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      toggle();
    }
  };
  return (
    <>
      <SharedTooltipTrigger
        render={<div aria-label={label} aria-expanded={open} className="group flex w-full min-w-0 cursor-pointer select-none items-start gap-1.5 rounded-xs text-left transition-colors hover:bg-hover" onClick={toggle} onKeyDown={onKeyDown} role="button" tabIndex={0} />}
        label={label}
      >
        <div className="min-w-0 flex-1">
          <Toast.Description className={cn(DESCRIPTION, 'select-none underline-offset-2 group-hover:underline', clamp)} data-slot="toast-description" />
        </div>
        {open ? <ChevronUpIcon className="h-lh w-3.5 shrink-0 text-muted" /> : <ChevronDownIcon className="h-lh w-3.5 shrink-0 text-muted" />}
      </SharedTooltipTrigger>
      {open ? <div className={DETAILS}>{expandableContent}</div> : null}
    </>
  );
}

interface ToastBodyDescriptor {
  readonly Icon: ToastGlyph | undefined;
  readonly stackedActionLayout: boolean;
  readonly actionVariant: ActionVariant;
  readonly secondaryActionVariant: ActionVariant;
  readonly copyErrorText: string | null;
  readonly hasTrailingControls: boolean;
  readonly inlineContentEndPad: string;
}

function deriveToastBodyDescriptor(toast: { readonly type?: string | undefined; readonly description?: unknown; readonly actionProps?: unknown; readonly data?: ToastData | undefined }): ToastBodyDescriptor {
  const copyErrorText = toast.type === 'error' && typeof toast.description === 'string' && !toast.data?.hideCopyButton ? toast.description : null;
  const hasTrailingControls = copyErrorText !== null || hasVisibleToastAction(toast.actionProps) || (toast.data?.additionalActions?.length ?? 0) > 0 || toast.data?.secondaryActionProps !== undefined;
  return {
    Icon: toast.type ? TOAST_ICONS[toast.type] : undefined,
    stackedActionLayout: hasVisibleToastAction(toast.actionProps) && toast.data?.actionLayout === 'stacked-end',
    actionVariant: toast.data?.actionVariant ?? 'default',
    secondaryActionVariant: toast.data?.secondaryActionVariant ?? 'outline',
    copyErrorText,
    hasTrailingControls,
    inlineContentEndPad: hasTrailingControls ? 'pr-6' : 'pr-3.5',
  };
}

interface ToastBodyContentProps extends ToastBodyDescriptor {
  readonly actionProps: { readonly children?: ReactNode } | undefined;
  readonly toastData: ToastData | undefined;
  readonly toastDescription: unknown;
  readonly toastType: unknown;
}

function ToastBodyContent({ stackedActionLayout, Icon, copyErrorText, actionProps, actionVariant, secondaryActionVariant, hasTrailingControls, toastData, toastDescription, toastType }: ToastBodyContentProps) {
  const additionalActions = toastData?.additionalActions ?? [];
  const secondaryActionProps = toastData?.secondaryActionProps;
  const leadingIcon = toastData?.leadingIcon;
  return (
    <>
      <div className={cn('flex min-h-0 min-w-0 flex-col gap-0.5', stackedActionLayout ? 'pr-5' : 'flex-1')}>
        <div className={cn('flex min-w-0 gap-2', !stackedActionLayout && !hasTrailingControls && 'pr-6')}>
          {leadingIcon ? (
            <div className="flex h-lh w-4 shrink-0 items-center justify-center" data-slot="toast-icon">
              {leadingIcon}
            </div>
          ) : Icon ? (
            <div className="[&>svg]:h-lh [&>svg]:w-4 [&_svg]:pointer-events-none [&_svg]:shrink-0" data-slot="toast-icon">
              <Icon className="in-data-[type=error]:text-bad-ink in-data-[type=info]:text-accent-ink in-data-[type=success]:text-ok-ink in-data-[type=warning]:text-warn-ink in-data-[type=loading]:text-muted" />
            </div>
          ) : null}
          <Toast.Title className="m-0 min-w-0 wrap-break-word font-medium text-m" data-slot="toast-title" />
        </div>
        <ToastDescriptionAndExpandable toastData={toastData} toastDescription={toastDescription} toastType={toastType} />
      </div>
      {hasTrailingControls ? (
        <div className={cn('flex items-center gap-1.5', stackedActionLayout ? 'w-full flex-wrap justify-end' : 'shrink-0')}>
          {copyErrorText !== null ? <CopyErrorButton text={copyErrorText} /> : null}
          {additionalActions.map(({ id, props }) => (
            <Button {...props} key={id} size="xs" type="button" variant={secondaryActionVariant} />
          ))}
          {secondaryActionProps ? <Button {...secondaryActionProps} size="xs" type="button" variant={secondaryActionVariant} /> : null}
          {hasVisibleToastAction(actionProps) ? (
            <Toast.Action className={cn(buttonVariants({ size: 'xs', variant: actionVariant }), 'shrink-0')} data-slot="toast-action">
              {actionProps?.children}
            </Toast.Action>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

type ToastPosition = 'top-left' | 'top-center' | 'top-right' | 'bottom-left' | 'bottom-center' | 'bottom-right';

interface ToastProviderProps extends Toast.Provider.Props {
  position?: ToastPosition;
  /** The conversation on screen, so a toast raised for another one waits. */
  active?: string | null;
}

/** Counts a toast's time on screen only while the page is visible and focused, and closes it when the time is up. */
function VisibleAutoDismiss({ toastId, dismissAfterVisibleMs }: { toastId: ToastId; dismissAfterVisibleMs: number | undefined }) {
  useEffect(() => {
    if (!dismissAfterVisibleMs || dismissAfterVisibleMs <= 0) return;
    let remainingMs = visibleTimeoutRemainingMs.get(toastId) ?? dismissAfterVisibleMs;
    let startedAtMs: number | null = null;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    let closed = false;

    const clearTimer = () => {
      if (timeoutId === null) return;
      clearTimeout(timeoutId);
      timeoutId = null;
    };
    const closeToast = () => {
      if (closed) return;
      closed = true;
      visibleTimeoutRemainingMs.delete(toastId);
      toastManager.close(toastId);
    };
    const pause = () => {
      if (startedAtMs === null) return;
      remainingMs = Math.max(0, remainingMs - (Date.now() - startedAtMs));
      startedAtMs = null;
      clearTimer();
      visibleTimeoutRemainingMs.set(toastId, remainingMs);
    };
    const start = () => {
      if (closed || startedAtMs !== null) return;
      if (remainingMs <= 0) {
        closeToast();
        return;
      }
      startedAtMs = Date.now();
      clearTimer();
      timeoutId = setTimeout(() => {
        remainingMs = 0;
        startedAtMs = null;
        closeToast();
      }, remainingMs);
    };
    const syncTimer = () => {
      if (document.visibilityState === 'visible' && document.hasFocus()) start();
      else pause();
    };

    syncTimer();
    document.addEventListener('visibilitychange', syncTimer);
    window.addEventListener('focus', syncTimer);
    window.addEventListener('blur', syncTimer);
    return () => {
      document.removeEventListener('visibilitychange', syncTimer);
      window.removeEventListener('focus', syncTimer);
      window.removeEventListener('blur', syncTimer);
      pause();
      clearTimer();
    };
  }, [dismissAfterVisibleMs, toastId]);
  return null;
}

/** Escape inside a toast closes the toast only, never the dialog or the menu behind it. */
const consumeToastEscape: NonNullable<Toast.Root.Props['onKeyDown']> = (event) => {
  if (event.key !== 'Escape' || !event.currentTarget.contains(document.activeElement)) return;
  if (event.defaultPrevented || event.nativeEvent.isComposing || event.keyCode === 229) return event.preventBaseUIHandler();
  event.preventDefault();
  event.nativeEvent.stopPropagation();
};

function dismiss(manager: BaseToastManager, toastId: ToastId, onClose: (() => void) | undefined): void {
  onClose?.();
  manager.close(toastId);
}

function ToastProvider({ children, position = 'top-right', active = null, ...props }: ToastProviderProps) {
  return (
    <Toast.Provider toastManager={toastManager} {...props}>
      {children}
      <Toasts position={position} active={active} />
    </Toast.Provider>
  );
}

const STACK = [
  'absolute z-[calc(9999-var(--toast-index))] w-full select-none overflow-visible rounded-l font-sans transition-[transform,opacity,height] duration-(--d-3) ease-out',
  'data-[position*=right]:right-0 data-[position*=right]:left-auto',
  'data-[position*=left]:right-auto data-[position*=left]:left-0',
  'data-[position*=center]:right-0 data-[position*=center]:left-0',
  'data-[position*=top]:top-0 data-[position*=top]:bottom-auto data-[position*=top]:origin-top',
  'data-[position*=bottom]:top-auto data-[position*=bottom]:bottom-0 data-[position*=bottom]:origin-bottom',
  'after:absolute after:left-0 after:h-[calc(var(--toast-gap)+1px)] after:w-full',
  'data-[position*=top]:after:top-full',
  'data-[position*=bottom]:after:bottom-full',
  '[--toast-gap:--spacing(3)] [--toast-peek:--spacing(3)] [--toast-scale:calc(max(0,1-(var(--toast-index)*.1)))] [--toast-shrink:calc(1-var(--toast-scale))]',
  'data-[position*=top]:[--toast-calc-offset-y:calc(var(--toast-offset-y)+var(--toast-index)*var(--toast-gap)+var(--toast-swipe-movement-y))]',
  'data-[position*=bottom]:[--toast-calc-offset-y:calc(var(--toast-offset-y)*-1+var(--toast-index)*var(--toast-gap)*-1+var(--toast-swipe-movement-y))]',
  'data-[position*=top]:transform-[translateX(var(--toast-swipe-movement-x))_translateY(calc(var(--toast-swipe-movement-y)+(var(--toast-index)*var(--toast-peek))+(var(--toast-shrink)*var(--toast-calc-height))))_scale(var(--toast-scale))]',
  'data-[position*=bottom]:transform-[translateX(var(--toast-swipe-movement-x))_translateY(calc(var(--toast-swipe-movement-y)-(var(--toast-index)*var(--toast-peek))-(var(--toast-shrink)*var(--toast-calc-height))))_scale(var(--toast-scale))]',
  'data-limited:opacity-0',
  'data-position:data-expanded:transform-[translateX(var(--toast-swipe-movement-x))_translateY(var(--toast-calc-offset-y))]',
  'data-[position*=top]:data-starting-style:transform-[translateY(calc(-100%-var(--toast-inset)))]',
  'data-[position*=bottom]:data-starting-style:transform-[translateY(calc(100%+var(--toast-inset)))]',
  'data-[position*=top]:data-[position*=right]:data-starting-style:transform-[translateX(calc(100%+var(--toast-inset)))_translateY(var(--toast-calc-offset-y))]',
  'data-ending-style:opacity-0',
  'data-ending-style:not-data-limited:not-data-swipe-direction:transform-[translateY(calc(100%+var(--toast-inset)))]',
  'data-[position*=top]:data-[position*=right]:data-ending-style:not-data-limited:not-data-swipe-direction:transform-[translateX(calc(100%+var(--toast-inset)))_translateY(var(--toast-calc-offset-y))]',
  'data-ending-style:data-[swipe-direction=left]:transform-[translateX(calc(var(--toast-swipe-movement-x)-100%-var(--toast-inset)))_translateY(var(--toast-calc-offset-y))]',
  'data-ending-style:data-[swipe-direction=right]:transform-[translateX(calc(var(--toast-swipe-movement-x)+100%+var(--toast-inset)))_translateY(var(--toast-calc-offset-y))]',
  'data-ending-style:data-[swipe-direction=up]:transform-[translateY(calc(var(--toast-swipe-movement-y)-100%-var(--toast-inset)))]',
  'data-ending-style:data-[swipe-direction=down]:transform-[translateY(calc(var(--toast-swipe-movement-y)+100%+var(--toast-inset)))]',
].join(' ');
// Base UI measures with height:auto; --toast-height as min-height would prevent shrinking.
const STACK_FRONT = 'h-auto [--toast-calc-height:max(var(--toast-frontmost-height,var(--toast-height)),var(--toast-height))]';
const STACK_BEHIND = 'not-data-expanded:h-(--toast-calc-height) data-expanded:h-auto not-data-expanded:[--toast-calc-height:var(--toast-frontmost-height)] data-expanded:[--toast-calc-height:max(var(--toast-frontmost-height,var(--toast-height)),var(--toast-height))]';
// overflow-x:clip preserves visible vertical overflow; hidden would force overflow-y:auto and clip detail panels.
const CONTENT = 'pointer-events-auto min-h-0 overflow-y-visible pl-3.5 text-m [overflow-x:clip]';

function contentLayout(stacked: boolean, endPad: string): string {
  return stacked ? 'flex flex-col gap-2 py-2.5 pr-3.5' : cn('flex items-center justify-between gap-1.5 py-3', endPad);
}

function Toasts({ position, active }: { position: ToastPosition; active: string | null }) {
  const { toasts } = Toast.useToastManager<ToastData>();
  const isTop = position.startsWith('top');
  const layout = buildVisibleToastLayout(toasts.filter((toast) => shouldRenderConversationToast(toast.data, active)));

  useEffect(() => {
    const live = new Set(toasts.map((toast) => toast.id));
    for (const toastId of visibleTimeoutRemainingMs.keys()) {
      if (!live.has(toastId)) visibleTimeoutRemainingMs.delete(toastId);
    }
  }, [toasts]);

  return (
    <Toast.Portal data-slot="toast-portal">
      <Toast.Viewport
        aria-label="Notifications"
        className={cn(
          LAYER.toast,
          'fixed mx-auto flex w-[calc(100%-var(--toast-inset)*2)] max-w-90 [--toast-header-offset:--spacing(12)] [--toast-inset:--spacing(4)] sm:[--toast-inset:--spacing(8)]',
          'data-[position*=top]:top-[calc(var(--toast-inset)+var(--toast-header-offset))] data-[position*=bottom]:bottom-(--toast-inset) data-[position*=left]:left-(--toast-inset) data-[position*=right]:right-(--toast-inset) data-[position*=center]:left-1/2 data-[position*=center]:-translate-x-1/2',
        )}
        data-position={position}
        data-slot="toast-viewport"
        style={{ '--toast-frontmost-height': `${layout.frontmostHeight}px` } as CSSProperties}
      >
        {layout.items.map(({ toast, visibleIndex, offsetY }) => {
          const hideCollapsed = shouldHideCollapsedToastContent(visibleIndex, layout.items.length);
          const body = deriveToastBodyDescriptor(toast);
          return (
            <Toast.Root
              className={cn(SURFACE, STACK, visibleIndex > 0 ? STACK_BEHIND : STACK_FRONT)}
              data-position={position}
              key={toast.id}
              {...(toast.transitionStatus === 'ending' ? {} : { onKeyDown: consumeToastEscape })}
              style={{ '--toast-index': visibleIndex, '--toast-offset-y': `${offsetY}px` } as CSSProperties}
              swipeDirection={position.includes('center') ? [isTop ? 'up' : 'down'] : position.includes('left') ? ['left', isTop ? 'up' : 'down'] : ['right', isTop ? 'up' : 'down']}
              toast={toast}
            >
              <VisibleAutoDismiss dismissAfterVisibleMs={toast.data?.dismissAfterVisibleMs} toastId={toast.id} />
              <div className={CORNER}>
                <button aria-label="Dismiss notification" className={ORB} data-slot="toast-close" onClick={() => dismiss(toastManager, toast.id, toast.data?.onClose)} type="button">
                  <CloseIcon className="size-3" />
                </button>
              </div>
              <Toast.Content className={cn(CONTENT, 'transition-opacity duration-(--d-3) data-expanded:opacity-100', contentLayout(body.stackedActionLayout, body.inlineContentEndPad), hideCollapsed && 'not-data-expanded:pointer-events-none not-data-expanded:opacity-0')}>
                <ToastBodyContent {...body} actionProps={toast.actionProps} toastData={toast.data} toastDescription={toast.description} toastType={toast.type} />
              </Toast.Content>
            </Toast.Root>
          );
        })}
      </Toast.Viewport>
    </Toast.Portal>
  );
}

function AnchoredToastProvider({ children, active = null, ...props }: Toast.Provider.Props & { active?: string | null }) {
  return (
    <Toast.Provider toastManager={anchoredToastManager} {...props}>
      {children}
      <AnchoredToasts active={active} />
    </Toast.Provider>
  );
}

function AnchoredToasts({ active }: { active: string | null }) {
  const { toasts } = Toast.useToastManager<ToastData>();
  return (
    <Toast.Portal data-slot="toast-portal-anchored">
      <Toast.Viewport className="outline-none" data-slot="toast-viewport-anchored">
        {toasts
          .filter((toast) => shouldRenderConversationToast(toast.data, active))
          .map((toast) => {
            const tooltipStyle = toast.data?.tooltipStyle ?? false;
            const positionerProps = toast.positionerProps;
            if (!positionerProps?.anchor) return null;
            const body = deriveToastBodyDescriptor(toast);
            return (
              <Toast.Positioner className={cn(LAYER.toast, 'max-w-[min(--spacing(64),var(--available-width))]')} data-slot="toast-positioner" key={toast.id} sideOffset={positionerProps.sideOffset ?? 4} toast={toast}>
                <Toast.Root className={cn(SURFACE, POP, 'relative overflow-visible text-balance font-sans text-s', tooltipStyle ? 'rounded-s' : 'rounded-l')} data-slot="toast-popup" {...(toast.transitionStatus === 'ending' ? {} : { onKeyDown: consumeToastEscape })} toast={toast}>
                  {tooltipStyle ? (
                    <Toast.Content className="pointer-events-auto px-2 py-1">
                      <Toast.Title className="m-0 font-medium text-s" data-slot="toast-title" />
                    </Toast.Content>
                  ) : (
                    <>
                      <div className={CORNER}>
                        <button aria-label="Dismiss notification" className={ORB} data-slot="toast-close" onClick={() => dismiss(anchoredToastManager, toast.id, toast.data?.onClose)} type="button">
                          <CloseIcon className="size-3" />
                        </button>
                      </div>
                      <Toast.Content className={cn(CONTENT, contentLayout(body.stackedActionLayout, body.inlineContentEndPad))}>
                        <ToastBodyContent {...body} actionProps={toast.actionProps} toastData={toast.data} toastDescription={toast.description} toastType={toast.type} />
                      </Toast.Content>
                    </>
                  )}
                </Toast.Root>
              </Toast.Positioner>
            );
          })}
      </Toast.Viewport>
    </Toast.Portal>
  );
}

export { AnchoredToastProvider, ToastProvider, anchoredToastManager, toastManager, type ToastPosition };
