/**
 * A chain held by an open outside ticket for longer than two weeks: every
 * item that waits on one ticket the connector has not read closed, since
 * the first of them started waiting. One finding per ticket.
 */
import { daysBetween, type Detector, type Finding } from '../detector.ts';
import { unreadableText } from '../../tracking/tickets.ts';

/** How many days a wait on an outside ticket may run before it is a finding. */
export const TICKET_DAYS = 14;

export const ticketHold: Detector = {
  id: 'ticket-hold',
  about: 'work has waited on an outside ticket for over two weeks',
  detect(f) {
    const byTicket = new Map<string, typeof f.ticketWaits[number][]>();
    for (const w of f.ticketWaits) byTicket.set(w.ticket, [...(byTicket.get(w.ticket) ?? []), w]);
    const out: Finding[] = [];
    for (const [ticket, waits] of byTicket) {
      const since = waits.map((w) => w.since).sort()[0]!;
      const days = daysBetween(since, f.today);
      if (days <= TICKET_DAYS) continue;
      const items = [...new Set(waits.map((w) => w.item))].sort();
      const blind = waits.some((w) => w.unreadable);
      out.push({
        subject: ticket,
        scope: waits[0]!.scope,
        title: `${items.length} item${items.length === 1 ? ' has' : 's have'} waited ${days} days on ${blind ? unreadableText(ticket) : `the ticket ${ticket}, still open`}`,
        lead: blind ? `Vantage cannot read ${ticket}, so it cannot tell when it closes. Check the ticket yourself, or fix the connection.` : `The work is stuck until ${ticket} closes. Chase the ticket, or find a way around it.`,
        severity: days > TICKET_DAYS * 3 ? 'high' : 'medium',
        evidence: [{ line: blind ? `Vantage cannot read ${ticket}` : `${ticket} is still open`, address: `${items[0]}#links` }, ...items.slice(0, 8).map((k) => ({ line: `${k} waits on it`, address: k }))],
        facts: { since, items: items.join(',') },
      });
    }
    return out;
  },
};
