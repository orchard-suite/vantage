/**
 * First run (VAN-5017). A person with no team space and nothing saved
 * meets the Welcome instead of an empty Desk: the mission in one line and
 * three starting moves, until they skip it (their `welcome.seen`
 * preference) or have a space. A space that holds nothing yet opens on
 * what it can hold, each with its next move, instead of an empty Overview
 * (room-page.ts).
 */
import type { AccessibleWorkspace } from '../authz.ts';
import type { HomeDocument } from './home-data.ts';
import type { Mine } from '../tracking/mine.ts';

/** What the Desk would show a reader: their work lists, what told them, and their mentions. */
export interface DeskHolds {
  readonly mine: Mine;
  readonly told: readonly unknown[];
  readonly mentions: readonly unknown[];
}

/** Whether a reader meets the Welcome: they never skipped it, may open no team space, have saved nothing (the task list the hub gives their space is not theirs), and nothing is on their Desk. */
export function firstRun(workspaces: readonly AccessibleWorkspace[], documents: readonly HomeDocument[], desk: DeskHolds, seen: boolean): boolean {
  const m = desk.mine;
  const lists = [m.owned, m.running, m.stopped, m.machine, m.waiting, m.waiting.records, m.waiting.conflicts, m.watched, m.due];
  // A hub that reads another system's approvals shows them on every Desk, so that Desk is never empty.
  const elsewhere = m.elsewhere !== undefined;
  return !seen && workspaces.every((w) => w.kind !== 'team') && documents.every((d) => d.form === 'kind') && lists.every((l) => l.total === 0) && !m.waiting.insights.length && !desk.told.length && !desk.mentions.length && !elsewhere;
}

/** Whether a space holds nothing yet: no documents, no kind of work, no registry. */
export function spaceEmpty(documents: number, kinds: number, registries: number): boolean {
  return documents === 0 && kinds === 0 && registries === 0;
}
