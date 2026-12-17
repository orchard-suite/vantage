/**
 * What is ahead of the reader (VAN-5044 point 1): one quiet line above the
 * Inbox's list, so a person clearing asks never loses sight of the work
 * coming. Each fact is a number, what it counts, and where it opens; a
 * fact with nothing to count stays off the line. Pure.
 */
import type { Desk } from '../desk/queue.ts';
import type { Mine } from '../tracking/mine.ts';
import { deskHref, type AheadFact } from './desk-model.ts';
import { buildersHref } from '../floor/words.ts';

/** My work's address, where what is coming lives. */
export const MINE = '/mine';

/** The facts ahead, most pressing first: agents at work, what is free to start, what is due, what stopped, what they wait on, then the load. */
export function aheadOf(desk: Desk, mine: Pick<Mine, 'running' | 'stopped' | 'due' | 'owned' | 'load'>): AheadFact[] {
  const freed = desk.rows.filter((r) => r.form === 'freed').length;
  const out: AheadFact[] = [];
  if (mine.running.total) out.push({ n: String(mine.running.total), text: mine.running.total === 1 ? 'with an agent now' : 'with agents now', href: buildersHref() });
  if (freed) out.push({ n: String(freed), text: 'free to start', href: deskHref('needs', undefined, { lane: 'start' }) });
  if (mine.due.total) out.push({ n: String(mine.due.total), text: 'due soon or late', href: MINE });
  if (mine.stopped.total) out.push({ n: String(mine.stopped.total), text: mine.stopped.total === 1 ? 'agent stopped before it finished' : 'agents stopped before they finished', href: buildersHref() });
  // An order its machine holds is a row of what the reader waits on, with the rest of it (ORC-4026 point 6).
  const waits = desk.waits?.total ?? 0;
  if (waits) out.push({ n: String(waits), text: 'you wait on others for', href: deskHref('waits') });
  if (mine.owned.total) out.push({ n: String(mine.owned.total), text: 'open items you own', href: MINE });
  const w = mine.load.weeks;
  if (mine.load.open && w !== null) out.push({ n: `${w < 10 ? Math.round(w * 10) / 10 : Math.round(w)} wk`, text: 'of open work at your pace', href: MINE, ...(mine.load.over ? { over: true as const } : {}) });
  else if (mine.load.open && mine.load.over) out.push({ n: String(mine.load.open), text: 'open, none finished lately', href: MINE, over: true });
  return out;
}
