// upstream: t3code thread.details@7d506d4d63e9dedb4fa6feee44b38ed2ed41436b
/**
 * The pieces the details card is built from, from T3's details section and
 * control: a section with an optional heading and actions that hides when
 * it holds nothing, a row that reads as plain text until it is pointed at,
 * and the button that shows a long list's rest.
 */
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../ui/cn.ts';
import { ChevronDownIcon, ChevronUpIcon } from '../ui/icons.tsx';

export const DETAILS_ICON_CLASS = 'size-4 shrink-0 text-muted';

export function ThreadDetailsSection({ headingId, title, actions, showHeading = true, children, ...props }: Omit<ComponentProps<'section'>, 'className' | 'style' | 'title' | 'aria-labelledby'> & { readonly headingId: string; readonly title: string; readonly actions?: ReactNode; readonly showHeading?: boolean }) {
  return (
    <section
      {...props}
      aria-labelledby={showHeading ? headingId : undefined}
      aria-label={showHeading ? undefined : title}
      // A row can still render nothing, so an empty section collapses.
      className="px-2 pt-2 pb-2.5 has-[>div:last-child:empty]:hidden"
    >
      <div className={cn('mb-1 flex min-h-8 min-w-0 items-center justify-between gap-2 px-2.5', !showHeading && 'hidden')}>
        <h3 id={headingId} className="m-0 min-w-0 select-none truncate font-medium text-muted text-xs">
          {title}
        </h3>
        {actions ? <div className="flex shrink-0 items-center gap-1">{actions}</div> : null}
      </div>
      <div>{children}</div>
    </section>
  );
}

const ROW = 'relative flex h-8 w-full min-w-0 shrink-0 cursor-pointer select-none items-center justify-start gap-2.5 whitespace-nowrap rounded-l border border-transparent bg-transparent px-2.5 text-left font-medium text-ink2 text-s no-underline outline-none transition-[background-color,scale] duration-(--d-1) ease-out hover:bg-hover focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset active:scale-97 disabled:pointer-events-none disabled:opacity-40 aria-disabled:cursor-not-allowed aria-disabled:opacity-40 [&_svg]:pointer-events-none [&_svg]:shrink-0';

/** A row of the card: plain until pointed at, as wide as the card. */
export function ThreadDetailsRow({ className, tone = 'default', children, ...props }: ComponentProps<'button'> & { readonly tone?: 'default' | 'muted' }) {
  return (
    <button type="button" className={cn(ROW, tone === 'muted' && 'text-muted hover:text-ink2', className)} {...props}>
      {children}
    </button>
  );
}

/** A row that opens a page. */
export function ThreadDetailsLink({ className, children, ...props }: ComponentProps<'a'>) {
  return (
    <a className={cn(ROW, className)} {...props}>
      {children}
    </a>
  );
}

export function ThreadDetailsMoreButton({ expanded, remaining, onToggle }: { readonly expanded: boolean; readonly remaining: number; readonly onToggle: () => void }) {
  const Icon = expanded ? ChevronUpIcon : ChevronDownIcon;
  return (
    <ThreadDetailsRow tone="muted" aria-expanded={expanded} onClick={onToggle} className="active:scale-100">
      <Icon className="size-4 shrink-0" />
      {expanded ? 'Show less' : `Show ${remaining} more`}
    </ThreadDetailsRow>
  );
}

/** A status at the end of a row or a heading, in the words a person reads. */
export function RowStatus({ children, bad = false }: { readonly children: ReactNode; readonly bad?: boolean }) {
  return <span className={cn('shrink-0 font-normal text-xs', bad ? 'text-bad-ink' : 'text-muted')}>{children}</span>;
}
