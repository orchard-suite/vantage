/**
 * A ticket a tracker connector reads because an item names it (VAN-3027):
 * reported while it is open, as an open item with the fact `ticket`, so
 * the hub reads its state from whether the connector still reports it.
 */
import type { BatchItem } from './batch.ts';

/** An open ticket as the item the hub reads its state from. */
export function ticketItem(id: string, title: string, url: string, status: string | undefined, updated: string | undefined): BatchItem {
  return { id, kind: 'issue', title: `${id} ${title}`.trim(), url, ...(status !== undefined ? { status } : {}), ...(updated !== undefined ? { updated } : {}), target: { fact: 'ticket', value: id } };
}

