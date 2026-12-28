/**
 * A ticket a tracker connector reads because an item names it (VAN-3027):
 * reported while it is open, as an open item with the fact `ticket`, so
 * the hub reads its state from whether the connector still reports it. A
 * ticket the tracker refuses to show (not found, or no access) is not
 * closed: it is reported with the fact `ticket-unreadable`, so a wait on it
 * stays held and the hub names it as one the connector cannot read. A
 * ticket the tracker dropped (declined, won't do) is not done either: it is
 * reported with the fact `ticket-dropped`, so it holds no wait and proves
 * nothing, as a dropped item of the hub. A tracker that knows how its
 * closed ticket was proven reports it with the fact `ticket-closed` and
 * that proof (VAN-3206); any other closed ticket is one it no longer
 * reports.
 */
import { z } from 'zod';
import type { BatchItem } from './batch.ts';

/** Work that took the place of a dropped ticket, and where it stands. */
export const NextWorkSchema = z.object({
  key: z.string().min(1).max(200),
  title: z.string().min(1).max(500),
  url: z.string().url().optional(),
  class: z.enum(['not-started', 'in-progress', 'done', 'parked']),
});
export type NextWork = z.output<typeof NextWorkSchema>;

/** How a dropped ticket ended, where its tracker says: its state there, the day, the reason, and the work that took its place. */
export const EndedSchema = z.object({
  state: z.string().min(1).max(100),
  on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  why: z.string().max(1_000).optional(),
  next: z.array(NextWorkSchema).max(5).default([]),
});
export type Ended = z.output<typeof EndedSchema>;

/** The fact an open ticket's item carries. */
export const TICKET_FACT = 'ticket';

/** The fact a ticket the connector could not read carries. */
export const UNREADABLE_TICKET_FACT = 'ticket-unreadable';

/** The fact a ticket the tracker dropped carries. */
export const DROPPED_TICKET_FACT = 'ticket-dropped';

/** The fact a closed ticket carries when its tracker says how it was proven. */
export const CLOSED_TICKET_FACT = 'ticket-closed';

/** How a closed ticket was proven where it lives: its grade there, and how many lines of its Done when are met. */
export interface ClosedProof {
  readonly grade?: 'proven' | 'approved' | 'attested' | undefined;
  readonly met?: number | undefined;
  readonly of?: number | undefined;
}

const CLOSED_STATUS = /^Done(?:, (proven|approved|attested))?(?:, (\d+) of (\d+) lines met)?$/;

/** A closed ticket's proof as its status says it: `Done, proven, 2 of 2 lines met`. */
export const closedStatus = (p: ClosedProof): string => ['Done', p.grade, p.of !== undefined ? `${p.met ?? 0} of ${p.of} lines met` : undefined].filter(Boolean).join(', ');

/** The proof a closed ticket's status says, as `closedStatus` wrote it; nothing for any other words. */
export function closedProof(status: string | undefined): ClosedProof {
  const m = CLOSED_STATUS.exec(status ?? '');
  if (!m) return {};
  return { ...(m[1] ? { grade: m[1] as ClosedProof['grade'] } : {}), ...(m[3] ? { met: Number(m[2]), of: Number(m[3]) } : {}) };
}

/** An open ticket as the item the hub reads its state from. */
export function ticketItem(id: string, title: string, url: string, status: string | undefined, updated: string | undefined): BatchItem {
  return { id, kind: 'issue', title: `${id} ${title}`.trim(), url, ...(status !== undefined ? { status } : {}), ...(updated !== undefined ? { updated } : {}), target: { fact: TICKET_FACT, value: id } };
}

/** A ticket the tracker would not show, with why in the tracker's terms (such as `404`), as the item the hub reads its state from. */
export function unreadableTicketItem(id: string, url: string | undefined, why: string): BatchItem {
  return { id, kind: 'issue', title: `${id} cannot be read`, ...(url !== undefined ? { url } : {}), status: `unreadable: ${why}`, target: { fact: UNREADABLE_TICKET_FACT, value: id } };
}

/** A ticket the tracker dropped, with its state there (such as `Declined`) and how it ended when the tracker says, as the item the hub reads its state from. */
export function droppedTicketItem(id: string, title: string, url: string, status: string, ended?: Ended): BatchItem {
  return { id, kind: 'issue', title: `${id} ${title}`.trim(), url, status: `Dropped: ${status}`, target: { fact: DROPPED_TICKET_FACT, value: id }, ...(ended ? { ended } : {}) };
}

/** A closed ticket with the proof its tracker gave it, as the item the hub reads its state from. */
export function closedTicketItem(id: string, title: string, url: string, proof: ClosedProof): BatchItem {
  return { id, kind: 'issue', title: `${id} ${title}`.trim(), url, status: closedStatus(proof), target: { fact: CLOSED_TICKET_FACT, value: id } };
}
