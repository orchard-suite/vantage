/**
 * Reads the items of another Vantage hub that items here name as tickets
 * (VAN-3027, VAN-3155): a request filed on one hub whose work is done on
 * another names that work as `ticket:<connector>#<KEY>`. An item still
 * open there is reported open, with its state. One done there is closed
 * once it is live where it counts: with `running`, only when the release
 * that address answers carries the release that carries the item; an item
 * no release carries, or a release of another repository, is closed when
 * it is done. A closed one is reported with how it was proven there, its
 * grade and how many lines of its Done when are met (VAN-3206). One dropped there is reported dropped, never closed, so no
 * request here is resolved by work nobody did; its owner is asked what
 * becomes of it, and reads why it was dropped there and what took its place. One the token cannot read is unreadable,
 * never closed. With `intake`, it also reads the open requests there meant
 * for this space that no item here names yet; with `answers`, the items
 * there that came from requests here (requests.ts); with `scores`, how the
 * jobs Vantage ships did there (scores.ts). The connector reads nothing
 * else and writes nothing.
 */
import { z } from 'zod';
import type { Batch, BatchItem } from '../../batch.ts';
import { HttpError, type Connector, type ConnectorContext } from '../../connector.ts';
import { readAnswers, readIntake } from './requests.ts';
import { readScores } from './scores.ts';
import { closedTicketItem, droppedTicketItem, EndedSchema, type Ended, ticketItem, unreadableTicketItem, type ClosedProof } from '../../tickets.ts';

export const VantageHubConfigSchema = z
  .object({
    url: z.string().url().describe('The other hub, for example https://hub.example.com'),
    token: z.string().min(1).describe('Secret reference for a token that reads the items there'),
    running: z.string().url().optional().describe('An address that answers { version } for the release that must carry the work, such as this hub\'s /healthz: an item done there is closed only once that release carries it'),
    repository: z.string().min(1).optional().describe('The repository whose releases running answers for, such as github.com/example/hub; an item a release of another repository carries is closed when it is done'),
    intake: z.string().min(1).max(1000).optional().describe("An item query on the other hub naming the requests this space builds, such as kind: ops/requests label: offering=shop: each open one no item here names yet comes in with its text, for a job here on intake to write its work"),
    answers: z.string().min(1).max(1000).optional().describe("An item query on the other hub naming the items that answer requests here, such as space: shop ref: OPS-*: each request one came from, by its ref or a came-from link, is accepted with that item as its proof"),
    scores: z.boolean().optional().describe("Read how the jobs Vantage ships did there (VAN-3216): one entity for each, with its runs, its grade, and what people undid, while that organization shares its scores, read with a token one of its admins made"),
    tickets: z.array(z.string().min(1)).default([]).describe('Filled by the hub: the tickets items name'),
  })
  .strict();

export type VantageHubConfig = z.output<typeof VantageHubConfigSchema>;

interface HubCard {
  readonly key: string;
  /** Its kind's address, `space/kind`: the space is where its page is. */
  readonly kind: string;
  readonly title: string;
  readonly stateText?: string;
  readonly class: 'not-started' | 'in-progress' | 'done' | 'parked';
  readonly release?: { readonly repository: string; readonly tag: string };
  readonly grade?: ClosedProof['grade'] | null;
  readonly criteria?: readonly { readonly tick?: unknown }[];
}

/** How a done item was proven on its hub: its grade, and its Done when lines met of all it has. */
const proofOf = (card: HubCard): ClosedProof => ({ ...(card.grade ? { grade: card.grade } : {}), ...(card.criteria ? { met: card.criteria.filter((c) => !!c.tick).length, of: card.criteria.length } : {}) });

/** A release's numbers, from a tag or a version: v7.36.2 and 7.36.2 both read [7, 36, 2]. */
const numbers = (v: string): number[] | undefined => {
  const m = /^v?(\d+)\.(\d+)\.(\d+)/.exec(v.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : undefined;
};

/** Whether the running release carries the item's: it is that release or a later one. */
export function carries(running: string, tag: string): boolean {
  const [a, b] = [numbers(running), numbers(tag)];
  if (!a || !b) return running.replace(/^v/, '') === tag.replace(/^v/, '');
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i]! > b[i]!;
  return true;
}

/** The tickets one request asks for: few enough that the other hub answers fast. */
const TICKETS_A_READ = 10;

/** Each ticket's card, in order; none for one the token cannot read. They are asked for in groups: one request a ticket reads as a crawl to a firewall in front of the other hub, which then bans this one. */
async function cardsOf(ctx: ConnectorContext<VantageHubConfig>, hub: { readonly base: string; readonly headers: Readonly<Record<string, string>> }, keys: readonly string[]): Promise<(HubCard | undefined)[]> {
  const out: (HubCard | undefined)[] = [];
  for (let at = 0; at < keys.length; at += TICKETS_A_READ) {
    const some = keys.slice(at, at + TICKETS_A_READ);
    const url = `${hub.base}/api/v1/items?keys=${some.map(encodeURIComponent).join(',')}&fields=key,kind,title,stateText,class,release,grade,criteria`;
    const res = await ctx.fetch(url, { headers: hub.headers, signal: ctx.signal });
    if (!res.ok) throw new HttpError(res.status, url, await res.text());
    const { items } = (await res.json()) as { items: readonly { readonly card?: HubCard }[] };
    if (items.length !== some.length) throw new Error(`${url} answered ${items.length} items for ${some.length} keys`);
    out.push(...items.map((i) => i.card));
  }
  return out;
}

/** How a dropped item ended on its hub; nothing from a hub too old to say. */
async function endedThere(ctx: ConnectorContext<VantageHubConfig>, hub: { readonly base: string; readonly headers: Readonly<Record<string, string>> }, key: string): Promise<Ended | undefined> {
  const url = `${hub.base}/api/v1/items/${encodeURIComponent(key)}/ended`;
  const res = await ctx.fetch(url, { headers: hub.headers, signal: ctx.signal });
  if (res.status === 404 || res.status === 403) return undefined;
  if (!res.ok) throw new HttpError(res.status, url, await res.text());
  const read = EndedSchema.nullable().safeParse(((await res.json()) as { ended?: unknown }).ended);
  if (!read.success) ctx.log.warn('vantage-hub cannot read how a ticket ended', { ticket: key });
  return read.data ?? undefined;
}

export const vantageHubConnector: Connector<VantageHubConfig> = {
  id: 'vantage-hub',
  configSchema: VantageHubConfigSchema,
  readTickets: (config, keys) => ({ ...config, tickets: [...new Set([...config.tickets, ...keys])] }),
  async *discover(ctx: ConnectorContext<VantageHubConfig>): AsyncIterable<Batch> {
    const { config, log } = ctx;
    const base = config.url.replace(/\/$/, '');
    const headers = { authorization: `Bearer ${await ctx.secrets(config.token)}`, accept: 'application/json' };
    const items: BatchItem[] = [];
    const count = { closed: 0, waiting: 0, dropped: 0, unreadable: 0 };
    const hub = { base, headers };
    const answers = config.answers ? await readAnswers(ctx, hub, config.answers) : undefined;
    // An answer the hub has not named yet becomes a request's proof at this very ingest, so this run reads it as a ticket too, and the proof never reads as gone before its first read.
    const tickets = [...new Set([...config.tickets, ...(answers ?? []).filter((a) => a.class !== 'parked').map((a) => a.key)])];
    let running: string | undefined;
    if (tickets.length && config.running) {
      const res = await ctx.fetch(config.running, { headers: { accept: 'application/json' }, signal: ctx.signal });
      if (!res.ok) throw new HttpError(res.status, config.running, await res.text());
      running = ((await res.json()) as { version?: string }).version;
      if (!running) throw new Error(`${config.running} answered no version`);
    }
    const cards = await cardsOf(ctx, hub, tickets);
    for (const [n, key] of tickets.entries()) {
      const card = cards[n];
      if (!card) {
        log.warn('vantage-hub cannot read ticket', { ticket: key });
        count.unreadable++;
        items.push(unreadableTicketItem(key, undefined, '404'));
        continue;
      }
      const page = `${base}/w/${encodeURIComponent(card.kind.split('/')[0]!)}/work/${encodeURIComponent(card.key)}`;
      if (card.class === 'done') {
        const mine = !!card.release && (!config.repository || card.release.repository === config.repository);
        if (!running || !mine || carries(running, card.release!.tag)) {
          count.closed++;
          items.push(closedTicketItem(key, card.title, page, proofOf(card)));
          continue;
        }
        count.waiting++;
        items.push(ticketItem(key, card.title, page, `Shipped in ${card.release!.tag}, not yet running here (${running})`, undefined));
        continue;
      }
      if (card.class === 'parked') {
        count.dropped++;
        items.push(droppedTicketItem(key, card.title, page, card.stateText ?? 'parked', await endedThere(ctx, hub, key)));
        continue;
      }
      items.push(ticketItem(key, card.title, page, card.stateText, undefined));
    }
    log.info('vantage-hub tickets read', { tickets: tickets.length, open: items.length - count.closed - count.unreadable - count.waiting - count.dropped, ...count });
    // A ticket answers to every key it ever held there, so one that moved to another space is known by the key it has now too.
    const intake = config.intake ? await readIntake(ctx, hub, config.intake, new Set([...config.tickets, ...cards.flatMap((c) => (c ? [c.key] : []))])) : undefined;
    if (intake || answers) log.info('vantage-hub requests read', { intake: intake?.length ?? null, answers: answers?.length ?? null });
    const scores = config.scores ? await readScores(ctx, hub) : [];
    if (config.scores) log.info('vantage-hub scores read', { jobs: scores.length });
    yield { source: 'vantage-hub', observed: ctx.now().toISOString(), entities: scores, relations: [], items, ...(intake ? { intake } : {}), ...(answers ? { answers } : {}) };
  },
};
