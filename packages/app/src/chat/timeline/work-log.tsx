// upstream: t3code timeline.work@7c6d78336c9655ac43953bbe0d82c0fa165269a2
/**
 * The parts every row of the work log is made of: a line with a glyph, a
 * label, and what trails it; the row around the line, as a button or as a
 * disclosure whose detail a reader can select; and the detail under it.
 */
import { createContext, use, useId, useLayoutEffect, useRef, type ComponentProps, type ReactNode } from 'react';
import { cn } from '../ui/cn.ts';

const GroupedRows = createContext(false);

/** One part of a group. A group may span several rows of the timeline, so each part owns its trailing space. */
export function WorkLogBlock({ layout = 'standalone', children }: { readonly layout?: 'standalone' | 'group-header' | 'group-content'; readonly children: ReactNode }) {
  return <div className={layout === 'group-header' ? 'pb-0' : layout === 'group-content' ? 'pb-1' : 'pb-2'}>{children}</div>;
}

/** Rows one under another, close together. */
export function WorkLogList({ children }: { readonly children: ReactNode }) {
  return (
    <GroupedRows value>
      <div className="flex min-w-0 flex-col">{children}</div>
    </GroupedRows>
  );
}

interface RowContent {
  readonly icon?: ReactNode;
  readonly label: ReactNode;
  readonly trailing?: ReactNode;
  /** The label runs over as many lines as it needs. */
  readonly wrapLabel?: boolean;
}

type LineProps = Omit<ComponentProps<'div'>, 'className' | 'style' | 'children'>;

function WorkLogLine({ icon, label, trailing, wrapLabel, ...lineProps }: RowContent & LineProps) {
  return (
    <div {...lineProps} className={cn('flex min-h-6 min-w-0 select-none gap-1.5 rounded-s text-m leading-relaxed [&_*]:select-none', wrapLabel ? 'items-start' : 'items-center')}>
      <div className="flex min-w-0 flex-1 items-baseline gap-1.5">
        {icon ? (
          <span className="relative w-6 shrink-0 leading-0">
            <span className="inline-block size-6 overflow-hidden align-[calc(0.5cap_-_0.75rem)]">
              <span className="flex size-full items-center justify-center">{icon}</span>
            </span>
          </span>
        ) : null}
        <div className={cn('min-w-0 flex-1 text-muted', !wrapLabel && 'truncate [&_*]:whitespace-nowrap')}>{label}</div>
      </div>
      {trailing}
    </div>
  );
}

function useRowClassName(interactive: boolean) {
  const grouped = use(GroupedRows);
  return cn('group/timeline-row relative w-full min-w-0 rounded-s px-0.5 text-left transition-colors', grouped ? 'py-0' : 'py-0.5', interactive && 'cursor-pointer');
}

/** A row that is one press: the line of a settled group, which opens it. */
export function WorkLogButton({ icon, label, trailing, wrapLabel = false, ...buttonProps }: RowContent & Omit<ComponentProps<'button'>, 'className' | 'style' | 'children'>) {
  const className = useRowClassName(true);
  return (
    <button {...buttonProps} type="button" className={cn(className, 'block border-0 bg-transparent font-sans text-ink')}>
      <WorkLogLine icon={icon} label={label} trailing={trailing} wrapLabel={wrapLabel} />
    </button>
  );
}

type RowProps = Omit<ComponentProps<'div'>, 'className' | 'style'> & { readonly toggle?: LineProps | undefined };

/**
 * A row whose detail a reader can select and act in, so it is no button.
 * `toggle` goes on the line alone: a screen reader hides what is inside a
 * button.
 */
export function WorkLogRow({ icon, label, trailing, wrapLabel = false, toggle, children, ...rowProps }: RowContent & RowProps) {
  const className = useRowClassName(rowProps.onClick !== undefined);
  const detailsId = useId();
  return (
    <div {...rowProps} className={className}>
      <WorkLogLine aria-controls={toggle ? detailsId : undefined} {...toggle} icon={icon} label={label} trailing={trailing} wrapLabel={wrapLabel} />
      {toggle ? <div id={detailsId}>{children}</div> : children}
    </div>
  );
}

const LIVE_EDGE_PX = 4;

/** What an opened row shows under its line. `followLive` keeps a reader at its end while more arrives, until they scroll away. */
export function WorkLogDetails({ children, kind = 'text', followLive = false }: { readonly children: ReactNode; readonly kind?: 'text' | 'panel'; readonly followLive?: boolean }) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const atLiveEdgeRef = useRef(true);
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (followLive && atLiveEdgeRef.current && scroller) scroller.scrollTop = scroller.scrollHeight;
  });
  return (
    <div
      ref={scrollerRef}
      onScroll={(event) => {
        const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
        atLiveEdgeRef.current = scrollHeight - scrollTop - clientHeight <= LIVE_EDGE_PX;
      }}
      className={cn('cursor-auto', kind === 'text' ? 'ms-7 flex max-h-96 select-text flex-col gap-3 overflow-auto px-0.5 py-1' : 'ms-1 mt-0.5 mb-1.5 pb-2')}
      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
    >
      {children}
    </div>
  );
}
