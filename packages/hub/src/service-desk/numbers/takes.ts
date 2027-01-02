/**
 * The tickets people took from a desk's queue, as cases (VAN-3094 point 9):
 * whether each was the one owed most of what nobody had, and whether an
 * easy one was taken while a High one waited. Where a ticket stood was kept
 * as it was taken (picks.ts). How easy it was is known once it is solved.
 */
import type { Db } from '../../db/db.ts';
import type { Case, DeskRecord } from './record.ts';

/** A ticket solved in this many messages of the desk's was an easy one. */
const EASY = 2;

export interface Take {
  readonly item_id: string;
  readonly at: Date;
  readonly workspace_id: string;
  readonly user_id: string;
  readonly place: number;
  readonly free: number;
  readonly first_id: string | null;
  readonly high_id: string | null;
}

export const takesOn = (db: Db, desks: readonly string[], from: number, to: number): Promise<readonly Take[]> =>
  db.query<Take>('select item_id, at, workspace_id, user_id, place, free, first_id, high_id from desk_takes where workspace_id = any($1::text[]) and at >= $2 and at < $3 order by at', [[...desks], new Date(from), new Date(to)]);

/** The takes as cases, each with its place in line as its size: pure. */
export function takeCases(takes: readonly Take[], record: Pick<DeskRecord, 'tickets'>): Case[] {
  return takes.flatMap((t): Case[] => {
    const base = { of: t.item_id, desk: t.workspace_id, at: +t.at, who: t.user_id, size: t.place };
    const ticket = record.tickets.get(t.item_id);
    const easy = t.high_id !== null && ticket?.solved === true && ticket.words.ours <= EASY;
    return [{ what: 'next', id: `next:${t.item_id}:${+t.at}`, ...base, good: t.place === 1 }, ...(easy ? [{ what: 'easy' as const, id: `easy:${t.item_id}:${+t.at}`, ...base, good: false }] : [])];
  });
}
