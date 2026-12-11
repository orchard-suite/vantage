/**
 * What is ahead of the reader (VAN-5044 point 1): one quiet line above the
 * Inbox's list, so a person clearing asks never loses sight of the work
 * coming. Each fact is a number, what it counts, and where it opens; a
 * fact with nothing to count stays off the line. Pure.
 */
import type { Desk } from '../desk/queue.ts';
import type { Mine } from '../tracking/mine.ts';
import { itemHref } from '../desk/panel.ts';
import { deskHref, type AheadFact } from './desk-model.ts';

/** My work's address, where what is coming lives. */
export const MINE = '/mine';

/** The facts ahead, most pressing first: agents at work, what is free to start, what is due, what stopped, orders that wait on the reader's machine, then the load. */
export function aheadOf(desk: Desk, mine: Pick<Mine, 'running' | 'stopped' | 'machine' | 'due' | 'owned' | 'load'>): AheadFact[] {
  const freed = desk.rows.filter((r) => r.form === 'freed').length;
  const out: AheadFact[] = [];
  if (mine.running.total) out.push({ n: String(mine.running.total), text: mine.running.total === 1 ? 'with an agent now' : 'with agents now', href: '/floor' });
  if (freed) out.push({ n: String(freed), text: 'free to start', href: deskHref('upkeep') });
  if (mine.due.total) out.push({ n: String(mine.due.total), text: 'due soon or late', href: MINE });
  if (mine.stopped.total) out.push({ n: String(mine.stopped.total), text: mine.stopped.total === 1 ? 'agent stopped before it finished' : 'agents stopped before they finished', href: '/floor' });
  // While a machine does not answer, its orders wait on it, and only the reader can wake it (VAN-5049 point 13).
  const first = mine.machine.rows[0];
  if (mine.machine.total) out.push({ n: String(mine.machine.total), text: mine.machine.total === 1 ? 'order waits on your machine' : 'orders wait on your machine', href: mine.machine.total === 1 && first ? itemHref(first.workspace, first.key) : MINE });
  if (mine.owned.total) out.push({ n: String(mine.owned.total), text: 'open that you own', href: MINE });
  const w = mine.load.weeks;
  if (mine.load.open && w !== null) out.push({ n: `${w < 10 ? Math.round(w * 10) / 10 : Math.round(w)} wk`, text: 'of open work at your pace', href: MINE, ...(mine.load.over ? { over: true as const } : {}) });
  else if (mine.load.open && mine.load.over) out.push({ n: String(mine.load.open), text: 'open, none finished lately', href: MINE, over: true });
  return out;
}
