/**
 * A ticket a tracker connector reads because an item names it (VAN-3027):
 * reported while it is open, as an open item with the fact `ticket`, so
 * the hub reads its state from whether the connector still reports it. A
 * ticket the tracker refuses to show (not found, or no access) is not
 * closed: it is reported with the fact `ticket-unreadable`, so a wait on it
 * stays held and the hub names it as one the connector cannot read.
 */
import type { BatchItem } from './batch.ts';

/** The fact an open ticket's item carries. */
export const TICKET_FACT = 'ticket';

/** The fact a ticket the connector could not read carries. */
export const UNREADABLE_TICKET_FACT = 'ticket-unreadable';

/** An open ticket as the item the hub reads its state from. */
export function ticketItem(id: string, title: string, url: string, status: string | undefined, updated: string | undefined): BatchItem {
  return { id, kind: 'issue', title: `${id} ${title}`.trim(), url, ...(status !== undefined ? { status } : {}), ...(updated !== undefined ? { updated } : {}), target: { fact: TICKET_FACT, value: id } };
}

/** A ticket the tracker would not show, with why in the tracker's terms (such as `404`), as the item the hub reads its state from. */
export function unreadableTicketItem(id: string, url: string | undefined, why: string): BatchItem {
  return { id, kind: 'issue', title: `${id} cannot be read`, ...(url !== undefined ? { url } : {}), status: `unreadable: ${why}`, target: { fact: UNREADABLE_TICKET_FACT, value: id } };
}
