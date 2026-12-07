// upstream: t3code timeline.work@7c6d78336c9655ac43953bbe0d82c0fa165269a2
/**
 * What the rows of the work log share with the timeline that draws them:
 * how a group opens and closes, and what the reader left open inside the
 * groups, so a group they close and open again is as they left it.
 */
import { createContext, use } from 'react';

/** What a reader left open, by conversation: it starts over with the next one. */
export interface WorkGroupViewState {
  /** How far each opened group was scrolled, by its group id. */
  readonly scrollPositions: Map<string, number>;
  /** The steps opened inside groups, by their id. */
  readonly expandedEntries: Set<string>;
}

export const createWorkGroupViewState = (): WorkGroupViewState => ({ scrollPositions: new Map(), expandedEntries: new Set() });

export interface WorkLogView {
  readonly state: WorkGroupViewState;
  /** Opens or closes a group. `rowId` is the row that was pressed: it stays where it is on the page. */
  readonly onToggleWorkGroup: (groupId: string, rowId: string) => void;
}

export const WorkLogCtx = createContext<WorkLogView | null>(null);

export function useWorkLog(): WorkLogView {
  const view = use(WorkLogCtx);
  if (!view) throw new Error('A row of the work log is drawn outside its timeline.');
  return view;
}
