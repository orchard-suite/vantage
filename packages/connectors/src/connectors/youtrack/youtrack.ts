/**
 * Reads the YouTrack tickets items name (VAN-3027): each one an item
 * waits on or is proven by, as the hub hands them in `tickets`. A ticket
 * still open is reported as an open item with the fact `ticket`; one
 * YouTrack has resolved is left out, and so is closed in the hub. One
 * YouTrack will not show (its project archived, or the token's user cut
 * off) is reported as unreadable, never as closed. The connector reads
 * nothing else and writes nothing.
 */
import { z } from 'zod';
import type { Batch, BatchItem } from '../../batch.ts';
import { HttpError, type Connector, type ConnectorContext } from '../../connector.ts';
import { ticketItem, unreadableTicketItem } from '../../tickets.ts';

export const YoutrackConfigSchema = z
  .object({
    url: z.string().url().describe('The instance, for example https://tracker.example.com'),
    token: z.string().min(1).describe('Secret reference for a permanent token that reads the projects'),
    tickets: z.array(z.string().min(1)).default([]).describe('Filled by the hub: the tickets items name'),
  })
  .strict();

export type YoutrackConfig = z.output<typeof YoutrackConfigSchema>;

interface YtTicket {
  idReadable: string;
  summary?: string;
  updated?: number;
  resolved?: number | null;
  customFields?: { name: string; $type: string; value: { name?: string } | null }[];
}

export const youtrackConnector: Connector<YoutrackConfig> = {
  id: 'youtrack',
  configSchema: YoutrackConfigSchema,
  readTickets: (config, keys) => ({ ...config, tickets: [...new Set([...config.tickets, ...keys])] }),
  async *discover(ctx: ConnectorContext<YoutrackConfig>): AsyncIterable<Batch> {
    const { config, log } = ctx;
    const base = config.url.replace(/\/$/, '');
    const headers = { authorization: `Bearer ${await ctx.secrets(config.token)}`, accept: 'application/json' };
    const items: BatchItem[] = [];
    let closed = 0;
    let unreadable = 0;
    for (const key of config.tickets) {
      const url = `${base}/api/issues/${encodeURIComponent(key)}?fields=idReadable,summary,updated,resolved,customFields(name,$type,value(name))`;
      const res = await ctx.fetch(url, { headers, signal: ctx.signal });
      if (res.status === 404 || res.status === 403) {
        log.warn('youtrack cannot read ticket', { ticket: key, status: res.status });
        unreadable++;
        items.push(unreadableTicketItem(key, `${base}/issue/${encodeURIComponent(key)}`, String(res.status)));
        continue;
      }
      if (!res.ok) throw new HttpError(res.status, url, await res.text());
      const t = (await res.json()) as YtTicket;
      if (t.resolved) {
        closed++;
        continue;
      }
      const state = t.customFields?.find((f) => /State/.test(f.$type))?.value?.name;
      items.push(ticketItem(key, t.summary ?? '', `${base}/issue/${t.idReadable}`, state, t.updated ? new Date(t.updated).toISOString() : undefined));
    }
    log.info('youtrack tickets read', { tickets: config.tickets.length, open: items.length - unreadable, closed, unreadable });
    yield { source: 'youtrack', observed: ctx.now().toISOString(), entities: [], relations: [], items };
  },
};
