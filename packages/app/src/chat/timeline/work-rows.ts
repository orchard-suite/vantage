// upstream: t3code timeline.work@6628e205ec27a2f2b179def12fdceba4525dd5e3
/**
 * The rows that show what Sprout did: its thoughts and tool calls. Steps
 * that follow one another in a turn read as one group. While the turn
 * works, the group at its end is one live row that names the newest step;
 * once it is behind a fold, a group is one line that sums it up. The
 * reader opens either to see every step. The pictures a group's tools
 * returned stay in view under it while it is closed.
 */
import type { Entry, EntryOf } from '../state/conversation.ts';
import type { SourceApp } from '../../../../hub/src/sprout/apps.ts';
import { workEntryOf, type ServerApps, type WorkLogEntry, type WorkLogEntryOf } from '../work-log/entry.ts';
import { isSubagentCall } from './subagents.ts';
import { isShowCall } from './shown.ts';
import { isCardCall } from './tool-card.ts';
import { summarizeToolGroup, toolGroupSummaryKind, workEntryIndicatesToolFailure, workEntryIndicatesToolSuccess, workEntryIsVisibleInGroup, type ToolGroupSummaryKind } from '../work-log/presentation.ts';

export const LIVE_ACTIVITY_ROW_ID = 'live-activity-row';

export type WorkTimelineRow =
  /** Steps drawn one under another: one step in view, or an opened group. */
  | { readonly kind: 'work'; readonly id: string; readonly at: string; readonly groupedEntries: readonly WorkLogEntry[]; readonly isExpandedToolGroup: boolean }
  /** The group Sprout is working in, as its newest step. */
  | {
      readonly kind: 'work-live';
      readonly id: string;
      readonly at: string;
      /** The step the row names: the one running, else the newest. */
      readonly entry: WorkLogEntry;
      readonly groupedEntries: readonly WorkLogEntry[];
      readonly groupId: string;
      readonly expanded: boolean;
      /** Sprout is still at it. */
      readonly active: boolean;
      /** The newest thought in the group, shown above the step. */
      readonly thought?: WorkLogEntryOf<'reasoning'>;
    }
  /** A settled group as one line, which opens it. */
  | {
      readonly kind: 'work-toggle';
      readonly id: string;
      readonly at: string;
      readonly groupId: string;
      readonly hiddenCount: number;
      readonly expanded: boolean;
      /** The apps it worked in, by which the line names it. */
      readonly apps: readonly SourceApp[];
      readonly summary: string;
      readonly summaryKind: ToolGroupSummaryKind;
      /** It is one call, and that failed. */
      readonly failed: boolean;
    }
  /** The pictures the group above's tools returned, each once, in the order they came. */
  | { readonly kind: 'viewed-images'; readonly id: string; readonly at: string; readonly images: readonly string[] };

export type WorkSource = EntryOf<'thinking' | 'tool'>;
export const isWorkSource = (entry: Entry | undefined): entry is WorkSource => entry?.kind === 'thinking' || entry?.kind === 'tool';

export const workGroupId = (entryId: string): string => `work-group:${entryId}`;

const expandedWorkGroupRow = (groupId: string, at: string, groupedEntries: readonly WorkLogEntry[]): WorkTimelineRow => ({ kind: 'work', id: `${groupId}:details`, at, groupedEntries, isExpandedToolGroup: true });

/** The distinct pictures the steps' tools returned, in the order they came; a failed step's are left out. */
export function workSourcesViewedImages(sources: readonly WorkSource[]): string[] {
  const images = new Set<string>();
  for (const source of sources) if (source.kind === 'tool' && source.ended && !source.ended.error) for (const image of source.ended.images ?? []) images.add(image);
  return [...images];
}

const viewedImagesRows = (groupId: string, at: string, sources: readonly WorkSource[]): WorkTimelineRow[] => {
  const images = workSourcesViewedImages(sources);
  return images.length === 0 ? [] : [{ kind: 'viewed-images', id: `${groupId}:viewed-images`, at, images }];
};

const isThought = (entry: WorkLogEntry): entry is WorkLogEntryOf<'reasoning'> => entry.itemType === 'reasoning';

/** What the end of the turn at work shows, and which rows of the conversation it stands for. */
export interface ActiveWork {
  /** The conversation rows the live group covers; none of them draws a row of its own. */
  readonly entryIds: ReadonlySet<string>;
  /** The conversation row the live rows sit at. */
  readonly placementId: string | undefined;
  readonly rows: readonly WorkTimelineRow[];
  /** A row already shows Sprout at work. */
  readonly showsActivity: boolean;
  /** The group's newest step failed: Sprout is thinking again, and that row opens the group. */
  readonly failed?: { readonly groupId: string; readonly expanded: boolean; readonly rows: readonly WorkTimelineRow[] };
}

const NO_ACTIVE_WORK: ActiveWork = { entryIds: new Set(), placementId: undefined, rows: [], showsActivity: false };

/** The steps at the end of the turn at work, as the live row. */
export function deriveActiveWork(entries: readonly Entry[], turn: string | undefined, expandedGroups: ReadonlySet<string> | undefined, apps?: ServerApps): ActiveWork {
  if (turn === undefined) return NO_ACTIVE_WORK;
  const last = entries[entries.length - 1];
  const tail: WorkSource[] = [];
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index];
    if (!isWorkSource(entry) || isSubagentCall(entry) || isShowCall(entry) || isCardCall(entry) || entry.turn !== turn) break;
    tail.push(entry);
  }
  tail.reverse();
  const anchor = tail[0];
  const visible = tail.map((entry) => workEntryOf(entry, true, entry === last, apps)).filter(workEntryIsVisibleInGroup);
  const latestVisible = visible.at(-1);
  if (!anchor || !latestVisible) return NO_ACTIVE_WORK;

  const latestRunning = visible.findLast((entry) => entry.status === 'inProgress');
  const keepsActivityLive = latestRunning !== undefined || workEntryIndicatesToolSuccess(latestVisible);
  const groupId = workGroupId(anchor.id);
  const expanded = expandedGroups?.has(groupId) ?? false;
  const entryIds = new Set(tail.map((entry) => entry.id));
  const details = [...(expanded ? [expandedWorkGroupRow(groupId, anchor.at, visible)] : []), ...viewedImagesRows(groupId, anchor.at, tail)];
  if (latestRunning === undefined && workEntryIndicatesToolFailure(latestVisible)) return { entryIds, placementId: undefined, rows: [], showsActivity: false, failed: { groupId, expanded, rows: details } };

  const thought = visible.findLast(isThought);
  const live: WorkTimelineRow = {
    kind: 'work-live',
    id: keepsActivityLive ? LIVE_ACTIVITY_ROW_ID : `work-live:${anchor.id}`,
    at: anchor.at,
    entry: latestRunning ?? latestVisible,
    groupedEntries: visible,
    groupId,
    expanded,
    active: keepsActivityLive,
    ...(thought ? { thought } : {}),
  };
  return { entryIds, placementId: latestVisible.id, rows: [live, ...details], showsActivity: keepsActivityLive };
}

/**
 * A run of steps that is not the live group, as its rows. A step still
 * running keeps the run live; one step alone is its own row; more are one
 * line that sums them up.
 */
export function workGroupRows(sources: readonly WorkSource[], activeTurn: string | undefined, last: Entry | undefined, expandedGroups: ReadonlySet<string> | undefined, apps?: ServerApps): { readonly rows: readonly WorkTimelineRow[]; readonly showsActivity: boolean } {
  const first = sources[0];
  const visible = sources.map((entry) => workEntryOf(entry, entry.turn === activeTurn, entry === last, apps)).filter(workEntryIsVisibleInGroup);
  const only = visible[0];
  if (!first || !only) return { rows: [], showsActivity: false };
  const groupId = workGroupId(first.id);
  const expanded = expandedGroups?.has(groupId) ?? false;
  const details = [...(expanded ? [expandedWorkGroupRow(groupId, first.at, visible)] : []), ...viewedImagesRows(groupId, first.at, sources)];

  const running = visible.findLast((entry) => entry.status === 'inProgress');
  if (running) return { rows: [{ kind: 'work-live', id: `work-live:${first.id}`, at: first.at, entry: running, groupedEntries: visible, groupId, expanded, active: true }, ...details], showsActivity: true };
  if (visible.length === 1) return { rows: [{ kind: 'work', id: first.id, at: first.at, groupedEntries: visible, isExpandedToolGroup: false }, ...viewedImagesRows(groupId, first.at, sources)], showsActivity: false };

  const toggle: WorkTimelineRow = {
    kind: 'work-toggle',
    id: `work-toggle:${first.id}`,
    at: first.at,
    groupId,
    hiddenCount: visible.length,
    expanded,
    ...summarizeToolGroup(visible),
    summaryKind: toolGroupSummaryKind(visible),
  };
  return { rows: [toggle, ...details], showsActivity: false };
}

/** Whether an opened group follows its new steps: the reader is at its end, and steps were only added after the ones it showed. */
export function shouldFollowWorkGroupAppend(previous: readonly { readonly id: string }[], entries: readonly { readonly id: string }[], distanceFromEnd: number): boolean {
  return previous.length > 0 && entries.length > previous.length && distanceFromEnd <= 1 && previous.every((entry, index) => entry.id === entries[index]?.id);
}
