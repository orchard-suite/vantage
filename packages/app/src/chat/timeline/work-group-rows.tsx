// upstream: t3code timeline.work@6628e205ec27a2f2b179def12fdceba4525dd5e3
/**
 * The rows of a group of steps: the live row that names what Sprout is
 * doing now, the line a settled group folds to, the steps of an opened
 * group in a pane that scrolls, and the row that says Sprout is thinking.
 */
import { memo, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { observeResize } from '../lib/observe-resize.ts';
import { useStableCallback } from '../lib/use-stable-callback.ts';
import { cn } from '../ui/cn.ts';
import type { WorkLogEntry } from '../work-log/entry.ts';
import { liveWorkEntryLabel, workEntryIndicatesToolFailure, workEntryWords } from '../work-log/presentation.ts';
import { liveThoughtLine, sliceThoughtPreviewSource } from '../work-log/thought-line.ts';
import { TimelineRowTimestamp } from './row-parts.tsx';
import type { TimelineRowOf } from './rows.ts';
import { APPS_NAMED, AppName, FailedMark } from './source-icon.tsx';
import { StepIcon, ToolActivityIconView, toolGroupSummaryIconName } from './tool-activity-icon.tsx';
import { ReasoningTraceContent, SimpleWorkEntryRow, StepApp } from './work-entry-row.tsx';
import { useWorkLog } from './work-log-context.ts';
import { WorkLogButton, WorkLogList, WorkLogRow } from './work-log.tsx';
import { shouldFollowWorkGroupAppend } from './work-rows.ts';

/** One step in view, or the steps of an opened group. */
export const WorkGroupSection = memo(function WorkGroupSection({ row }: { readonly row: TimelineRowOf<'work'> }) {
  const { groupedEntries, isExpandedToolGroup } = row;
  if (groupedEntries.length === 0) return null;
  if (isExpandedToolGroup) {
    const thoughts = groupedEntries.filter((entry) => entry.itemType === 'reasoning');
    if (thoughts.length === groupedEntries.length) return <ReasoningTraceContent entries={thoughts} />;
    return <ExpandedWorkGroupEntries key={row.id} anchorKey={row.id} entries={groupedEntries} />;
  }
  return (
    <section aria-label="Activity">
      {groupedEntries.map((workEntry) => (
        <SimpleWorkEntryRow key={workEntry.id} workEntry={workEntry} />
      ))}
    </section>
  );
});

/** How tall a step is while closed, in pixels. */
const compactWorkEntryHeight = 24;
/** A group this much taller than its pane shows whole: scrolling for two steps is worse than the room they take. */
const workGroupOverflowAllowance = 2 * compactWorkEntryHeight;

/** The steps of an opened group, in a pane that scrolls once there are many. It opens where the reader left it, and follows new steps while they are at its end. */
function ExpandedWorkGroupEntries({ anchorKey, entries }: { readonly anchorKey: string; readonly entries: readonly WorkLogEntry[] }) {
  const { scrollPositions } = useWorkLog().state;
  const scroller = useRef<HTMLDivElement>(null);
  const [expandedContentHeight, setExpandedContentHeight] = useState(0);
  const [fitsWithAllowance, setFitsWithAllowance] = useState(true);
  const [fades, setFades] = useState({ top: false, bottom: false });
  const follow = useRef({ entries, atEnd: true });

  const updateScrollFades = useStableCallback(() => {
    const element = scroller.current;
    if (!element) return;
    const distanceFromEnd = element.scrollHeight - element.clientHeight - element.scrollTop;
    const top = element.scrollTop > 1;
    const bottom = distanceFromEnd > 1;
    follow.current = { ...follow.current, atEnd: !bottom };
    setFades((previous) => (previous.top === top && previous.bottom === bottom ? previous : { top, bottom }));
  });

  // The pane opens where the reader left it.
  useLayoutEffect(() => {
    const element = scroller.current;
    const left = scrollPositions.get(anchorKey);
    if (element && left !== undefined) element.scrollTop = left;
  }, [anchorKey, scrollPositions]);

  // Steps added while the reader is at the end keep them there. A step that only changed moves nothing.
  useLayoutEffect(() => {
    const element = scroller.current;
    const before = follow.current;
    follow.current = { ...before, entries };
    if (element && shouldFollowWorkGroupAppend(before.entries, entries, before.atEnd ? 0 : Infinity)) element.scrollTop = element.scrollHeight;
  }, [entries]);

  useLayoutEffect(() => {
    const element = scroller.current;
    const content = element?.firstElementChild;
    if (!element || !content) return;
    const updateLayout = () => {
      // An opened step adds its own height to the pane, so opening one never hides the steps around it.
      let opened = 0;
      for (const step of content.querySelectorAll<HTMLElement>('[data-work-entry-expanded="true"]')) opened += Math.max(0, step.offsetHeight - compactWorkEntryHeight);
      setExpandedContentHeight(opened);
      const overflow = element.scrollHeight - element.clientHeight;
      // Fractional zoom can round the content one pixel taller than a pane it fits in.
      setFitsWithAllowance((previous) => overflow <= (previous ? 1 : workGroupOverflowAllowance - 1));
      updateScrollFades();
    };
    updateLayout();
    return observeResize([element, content], updateLayout);
  }, [updateScrollFades]);

  return (
    <WorkLogList>
      <div
        ref={scroller}
        onScroll={(event) => {
          scrollPositions.set(anchorKey, event.currentTarget.scrollTop);
          updateScrollFades();
        }}
        tabIndex={0}
        role="region"
        aria-label="Tool calls"
        data-tool-group-scroll
        style={{ maxHeight: `calc(min(18rem, 50dvh) + ${expandedContentHeight + (fitsWithAllowance ? workGroupOverflowAllowance : 0)}px)` }}
        className={cn('overflow-y-auto overflow-x-hidden overscroll-contain rounded-s [scrollbar-gutter:stable]', fades.top && 'mask-t-from-[calc(100%-1.5rem)]', fades.bottom && 'mask-b-from-[calc(100%-1.5rem)]')}
      >
        <div className="flex min-w-0 flex-col">
          {entries.map((entry) => (
            <SimpleWorkEntryRow key={entry.id} workEntry={entry} />
          ))}
        </div>
      </div>
    </WorkLogList>
  );
}

interface LiveActivity {
  readonly label: string;
  readonly icon: ReactNode;
  /** The app the step works in, which the label then leaves out. */
  readonly app?: string | undefined;
  /** Sprout is at it: the label shines a few passes each time it changes, then rests. */
  readonly active?: boolean;
}

const BRAIN = (
  <span className="flex size-4 items-center justify-center text-muted">
    <ToolActivityIconView name="brain" className="block size-4 shrink-0" muted />
  </span>
);

function LiveActivityRow({ label, icon, app, active = false }: LiveActivity) {
  return (
    <div className="relative min-h-6 w-fit min-w-0 max-w-full overflow-hidden rounded-s text-m leading-relaxed">
      <WorkLogRow
        icon={icon}
        label={
          <span className="flex min-w-0 items-baseline">
            {app ? <span className="me-1 shrink-0"><StepApp name={app} /></span> : null}
            <span className="relative min-w-0 truncate">
              {label}
              {/* The shine is drawn over the label from a copy the page does not hold as text. */}
              {active ? <span key={label} aria-hidden className="live-shine" data-label={label} /> : null}
            </span>
          </span>
        }
      />
    </div>
  );
}

const LIVE_BUTTON = 'group/live-work flex w-full max-w-full cursor-pointer rounded-s border-0 bg-transparent p-0 text-left font-sans text-ink';

/** Sprout is at work with nothing else to show for it. After a step that failed, a press opens that step's group. */
export function ThinkingTimelineRow({ row }: { readonly row: TimelineRowOf<'thinking'> }) {
  const { onToggleWorkGroup } = useWorkLog();
  const activity = <LiveActivityRow label={row.label ?? 'Thinking'} icon={BRAIN} active />;
  const { groupId } = row;
  if (groupId === undefined) return <div data-live-activity="true">{activity}</div>;
  return (
    <button type="button" className={cn(LIVE_BUTTON, 'min-h-6 items-center')} aria-expanded={row.expanded === true} data-live-activity="true" onClick={() => onToggleWorkGroup(groupId, row.id)}>
      {activity}
    </button>
  );
}

/** The group Sprout is working in, as its newest step, under its newest thought. A press opens the group. */
export function LiveWorkEntryTimelineRow({ row }: { readonly row: TimelineRowOf<'work-live'> }) {
  const { onToggleWorkGroup } = useWorkLog();
  const { entry } = row;
  const app = entry.itemType === 'tool' ? entry.app : undefined;
  const label = entry.itemType === 'tool' ? workEntryWords(entry, row.active) : liveWorkEntryLabel(entry, row.active);
  const failed = workEntryIndicatesToolFailure(row.entry);
  const thoughtLine = row.thought && !row.expanded ? liveThoughtLine(sliceThoughtPreviewSource(row.thought.detail)) : '';
  const thoughtIsStatus = thoughtLine !== '' && row.entry === row.thought;
  return (
    <button
      type="button"
      className={cn(LIVE_BUTTON, thoughtLine ? 'flex-col items-start' : 'min-h-6 items-center')}
      aria-label={failed ? `${thoughtLine ? `${thoughtLine} ` : ''}${app ? `${app.name}: ` : ''}${label}, tool call failed` : undefined}
      aria-expanded={row.expanded}
      data-live-activity="true"
      onClick={() => onToggleWorkGroup(row.groupId, row.id)}
    >
      {thoughtLine ? (
        <WorkLogRow
          icon={BRAIN}
          label={<span className="line-clamp-4">{thoughtLine}</span>}
          wrapLabel
        />
      ) : null}
      <LiveActivityRow label={thoughtIsStatus ? (row.active ? 'Thinking' : 'Thought') : label} icon={<StepIcon entry={entry} />} app={app?.name} active={row.active && !failed} />
    </button>
  );
}

/** A settled group as one line: the apps it worked in, else what it did. A press opens it. */
export function WorkGroupToggleTimelineRow({ row }: { readonly row: TimelineRowOf<'work-toggle'> }) {
  const { onToggleWorkGroup } = useWorkLog();
  const { apps, summary } = row;
  const said = [apps.map((app) => app.name).join(', '), summary].filter(Boolean).join(', ');
  const toggle = { 'aria-label': row.failed ? `${said}, tool call failed` : said, 'aria-expanded': row.expanded, onClick: () => onToggleWorkGroup(row.groupId, row.id), trailing: <TimelineRowTimestamp at={row.at} /> };
  if (apps.length === 0) {
    const glyph = <ToolActivityIconView name={toolGroupSummaryIconName(row.summaryKind)} className="size-4 shrink-0" muted />;
    return <WorkLogButton {...toggle} icon={<span className="flex size-4 text-muted">{row.failed ? <FailedMark>{glyph}</FailedMark> : glyph}</span>} label={<span className="block truncate">{summary}</span>} />;
  }
  return (
    <div className="@container">
      <WorkLogButton
        {...toggle}
        label={
          <span className="flex min-w-0 items-center gap-x-1.5 ps-1">
            {/* As narrow as a phone, the line says the short form, so it stays one line. */}
            <span className="contents @max-[440px]:hidden"><GroupApps row={row} most={APPS_NAMED.wide} /></span>
            <span className="hidden @max-[440px]:contents"><GroupApps row={row} most={APPS_NAMED.phone} /></span>
          </span>
        }
      />
    </div>
  );
}

function GroupApps({ row, most }: { readonly row: TimelineRowOf<'work-toggle'>; readonly most: number }) {
  const more = row.apps.length - most;
  const rest = [...(more > 0 ? [`and ${more} more`] : []), ...(row.summary ? [`· ${row.summary}`] : [])].join(' ');
  return (
    <>
      {row.apps.slice(0, most).map((app) => (
        <AppName key={app.site ?? app.app} of={app} name={app.name} failed={row.failed} />
      ))}
      {rest ? <span className="truncate">{rest}</span> : null}
    </>
  );
}
