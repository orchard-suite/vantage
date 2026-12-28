// upstream: t3code composer.banners@7c6d78336c9655ac43953bbe0d82c0fa165269a2
/**
 * Notices above the message box, each its own card attached to the box:
 * what is wrong with the next send, and what the answer under way is
 * doing. Cards keep a fixed order (the hub first, then what needs the
 * person), so rows never trade places as notices come and go. Text too long
 * for its row gets a button that shows it whole.
 */
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { observeResize } from '../lib/observe-resize.ts';
import { Button } from '../ui/button.tsx';
import { cn } from '../ui/cn.ts';
import { CloseIcon, InfoIcon } from '../ui/icons.tsx';
import { Popover, PopoverPopup, PopoverTrigger } from '../ui/popover.tsx';

export type ComposerBannerVariant = 'default' | 'error' | 'info' | 'success' | 'warning';

/** Where a notice sits in the stack: the hub comes first, then what needs the person. */
export type ComposerBannerGroup = 'environment' | 'attention';

export interface ComposerBannerStackItem {
  readonly id: string;
  readonly variant: ComposerBannerVariant;
  readonly group?: ComposerBannerGroup;
  readonly icon: ReactNode;
  readonly title: ReactNode;
  readonly description?: ReactNode;
  readonly actions?: ReactNode;
  /** Its description is a line of its own, shown whole: what the person must read to know what to do. Its acts take a line too where the card is narrow, so the title is never cut. */
  readonly wraps?: boolean;
  readonly dismissLabel?: string;
  readonly onDismiss?: () => void;
}

const GROUPS = ['environment', 'attention'] as const;

const TONE: Readonly<Record<ComposerBannerVariant, string>> = {
  default: 'border-line2 bg-raise',
  info: 'border-line2 bg-raise',
  success: 'border-line2 bg-raise',
  error: 'border-bad-line bg-bad-bg',
  warning: 'border-warn-line bg-warn-bg',
};

const ICON_TONE: Readonly<Record<ComposerBannerVariant, string>> = {
  default: 'text-muted',
  info: 'text-muted',
  success: 'text-muted',
  error: 'text-bad-ink',
  warning: 'text-warn-ink',
};

/** The notices, in their fixed order; each card tucks its bottom under the box. Joined, they go on from a card above them. */
export function ComposerBannerStack({ items, joined = false }: { readonly items: ReadonlyArray<ComposerBannerStackItem>; readonly joined?: boolean }) {
  const ordered = GROUPS.flatMap((group) => items.filter((item) => (item.group ?? 'attention') === group));
  if (ordered.length === 0) return null;
  return (
    <div data-composer-banner-stack="true" className="mx-3 -mb-3 flex flex-col">
      {ordered.map((item, index) => (
        <NoticeCard key={item.id} item={item} top={index > 0 ? 'border-t-0' : joined ? '' : 'rounded-t-xl'} />
      ))}
    </div>
  );
}

function NoticeCard({ item, top }: { readonly item: ComposerBannerStackItem; readonly top: string }) {
  return (
    <div
      data-slot="composer-banner"
      data-variant={item.variant}
      role={item.variant === 'error' || item.variant === 'warning' ? 'alert' : undefined}
      className={cn('border border-b-0 px-1 pt-1 pb-4 text-s transition-opacity duration-150 ease-out starting:opacity-0 motion-reduce:transition-none', top, TONE[item.variant])}
    >
      <div className={cn('flex min-h-6 w-full min-w-0 items-center gap-1', item.wraps && 'flex-wrap')}>
        <span aria-hidden className={cn('flex w-6 flex-none items-center justify-center [&_svg]:size-3', ICON_TONE[item.variant])}>
          {item.icon}
        </span>
        <span className={cn('flex grow items-baseline gap-1 whitespace-nowrap', !item.wraps && 'min-w-0')}>
          <NoticeText detailsLabel={typeof item.title === 'string' ? `Show full title: ${item.title}` : 'Show title details'} className="min-w-0 truncate font-medium leading-6 text-ink">
            {item.title}
          </NoticeText>
          {item.description && !item.wraps ? (
            <NoticeText detailsLabel={typeof item.title === 'string' ? `Show details: ${item.title}` : 'Show notice details'} className="w-0 min-w-0 grow truncate text-muted">
              {item.description}
            </NoticeText>
          ) : null}
        </span>
        {item.actions || item.onDismiss ? (
          <span className="ms-auto flex flex-none items-center gap-1">
            {item.actions}
            {item.onDismiss ? (
              <Button size="icon-xs" variant="ghost" aria-label={item.dismissLabel ?? 'Dismiss warning'} onClick={item.onDismiss}>
                <CloseIcon className="size-3.5" />
              </Button>
            ) : null}
          </span>
        ) : null}
      </div>
      {item.description && item.wraps ? <p className="line-clamp-3 ps-7 pe-2 pb-1 text-ink wrap-anywhere">{item.description}</p> : null}
    </div>
  );
}

// Rects can disagree by float rounding; real overflow is at least one layout unit.
const SUBPIXEL_ROUNDING = 0.001;

/** Text that may be cut short: when it is, a button beside it shows the whole. */
function NoticeText({ children, className, detailsLabel }: { readonly children: ReactNode; readonly className: string; readonly detailsLabel: string }) {
  const textRef = useRef<HTMLSpanElement>(null);
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => {
    const text = textRef.current;
    if (!text) return;
    const range = document.createRange();
    const measure = (): void => {
      range.selectNodeContents(text);
      setCut(range.getBoundingClientRect().width > text.getBoundingClientRect().width + SUBPIXEL_ROUNDING);
    };
    measure();
    return observeResize(text, measure);
  }, [children]);
  return (
    <span className="contents">
      <span ref={textRef} className={className}>
        {children}
      </span>
      {cut ? (
        <Popover>
          <PopoverTrigger openOnHover render={<Button size="icon-xs" variant="ghost-muted" aria-label={detailsLabel} className="flex-none self-center" />}>
            <InfoIcon />
          </PopoverTrigger>
          <PopoverPopup aria-label="Notice details" tooltipStyle side="top" className="max-w-[min(30rem,calc(100vw-2rem))] whitespace-normal wrap-anywhere">
            {children}
          </PopoverPopup>
        </Popover>
      ) : null}
    </span>
  );
}
