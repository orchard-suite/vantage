/**
 * The parts of an item read a page at a time: its history, its links, and
 * its files; note-pages.ts reads its notes. A reader of a request's public
 * view reads each one from its public stream (VAN-3155), so whoever asks
 * for a part by a found item answers only what that reader may see.
 */
import type { AppContext } from '../context.ts';
import { agentLabels } from '../auth/agents.ts';
import { clockOf } from '../day.ts';
import { HttpError } from '../http.ts';
import type { Found } from './access.ts';
import { eventWhat } from './event-text.ts';
import { actingText, people } from './item-turn.ts';
import { linkText } from './links.ts';
import type { Change } from './read.ts';
import type { PublicEvent } from './public-log.ts';
import { logOf, publicActors, readerOfPublic } from './public-view.ts';
import { RENEWALS_SQL, UNRENEWED_SQL, type Renewals } from './renewals.ts';
import type { Shot } from './showcase-shape.ts';
import type { EventData, LinkRel } from './state.ts';
import { DELEGATIONS } from './standing.ts';
import { TIME_SEEN, timeSeenBy } from './time-seen.ts';

/** One line of an event, for an item's history; a claim carries the renewals folded into it. */
export function eventLine(c: Pick<Change, 'type' | 'data' | 'actor' | 'agent' | 'under' | 'proposal' | 'at'> & { readonly renewals?: Renewals | null }): string {
  return `${clockOf(c.at)} ${c.actor ? actingText(c.actor, c.agent) : 'the hub'}${c.under ? ` under ${c.under}` : ''}${c.proposal ? ` accepting ${c.proposal}` : ''}: ${eventWhat(c.data, c.renewals)}`;
}

/** Each standing delegation an event was under, as its line names it. */
export async function underLabels(db: AppContext['db'], ids: readonly (string | null)[]): Promise<Map<string, string>> {
  const want = [...new Set(ids.filter((x): x is string => !!x))];
  if (!want.length) return new Map();
  const rows = await db.query<{ id: string; number: number; grantor: string }>("select d.id, d.number, coalesce(u.email, u.display_name, u.subject, 'a person') as grantor from standing_delegations d left join users u on u.id = d.granted_by where d.id = any($1::text[])", [want]);
  return new Map(rows.map((r) => [r.id, `${DELEGATIONS}/${r.number} from ${r.grantor}`]));
}

export const PART_PAGE = 20;

/** An item's history, newest first, a page at a time, with each claim's renewals folded into its line (VAN-3074). */
export async function history(ctx: AppContext, f: Found, opts: Page = {}): Promise<Part> {
  if (f.publicly) return publicHistory(ctx, f, opts);
  const limit = Math.min(Math.max(1, opts.limit ?? PART_PAGE), 100);
  const rows = await ctx.db.query<{ position: string; type: EventData['type']; at: Date; actor_id: string | null; agent_id: string | null; under_delegation: string | null; proposal: string | null; data: EventData; renewals: Renewals | null }>(
    `select e.position, e.type, e.at, e.actor_id, e.agent_id, e.under_delegation, (select key from items p where p.id = e.proposal) as proposal, e.data, ${RENEWALS_SQL('e')} as renewals from item_events e where e.item_id = $1 and ${UNRENEWED_SQL('e')} and ${TIME_SEEN('e', 2)}${opts.before ? ' and e.position < $3' : ''} order by e.position desc limit ${limit}`,
    [f.item.id, await timeSeenBy(ctx.db, { orgId: f.item.orgId, userId: f.caller.userId, teamIds: f.caller.teamIds, estate: f.caller.estate === true }), ...(opts.before ? [opts.before] : [])],
  );
  const who = await people(ctx, rows.map((x) => x.actor_id));
  const agents = await agentLabels(ctx.db, rows.map((x) => x.agent_id));
  const under = await underLabels(ctx.db, rows.map((x) => x.under_delegation));
  const lines = rows.map((x) => eventLine({ type: x.type, data: x.data, actor: x.actor_id ? (who.get(x.actor_id) ?? 'a person') : null, ...(x.agent_id ? { agent: agents.get(x.agent_id) ?? 'an agent' } : {}), ...(x.under_delegation ? { under: under.get(x.under_delegation) ?? 'a delegation' } : {}), ...(x.proposal ? { proposal: x.proposal } : {}), renewals: x.renewals, at: new Date(x.at).toISOString() }));
  const last = rows[rows.length - 1];
  return { lines, total: f.item.events, ...(rows.length === limit && last ? { next: Number(last.position) } : {}) };
}

/** Where a page of a part begins, and how much it holds. */
export interface Page { readonly before?: number; readonly limit?: number }
/** One page of a part, each thing in it a text of its own. */
export interface Part { readonly lines: string[]; readonly total: number; readonly next?: number }

export async function linksOf(ctx: AppContext, f: Found): Promise<string[]> {
  if (f.publicly) throw new HttpError(403, `the public view of ${f.item.key} names the work it became, and no other link`);
  return Promise.all(f.item.links.map(async (l) => `${l.rel}: ${await linkText(ctx, l.rel as LinkRel, l.target)}`));
}

export interface ItemFile { readonly id: string; readonly name: string; readonly size: number; readonly contentType: string; /** What it shows, in its sender's words. */ readonly caption: string | null; readonly shot: Shot | null; /** When it was attached. */ readonly at: Date }

/** An item's files; a public reader's are the ones its public words name. */
export async function filesOf(ctx: AppContext, f: Found): Promise<ItemFile[]> {
  const rows = await ctx.db.query<ItemFile>('select id, name, size, content_type as "contentType", caption, shot, created_at as at from item_files where item_id = $1 order by created_at', [f.item.id]);
  if (!f.publicly) return rows;
  const { files } = await logOf(ctx, f);
  // What a file shows was said for the team, so the public reads the file and no more.
  return rows.filter((r) => files.has(r.id)).map((r) => ({ ...r, caption: null, shot: null }));
}

export interface StoredFile { readonly name: string; readonly content_type: string; readonly size: number; readonly blob_key: string }

/** One file of an item as its store keeps it, or none the reader may open. */
export async function storedFile(ctx: AppContext, f: Found, id: string): Promise<StoredFile | undefined> {
  if (f.publicly && !(await logOf(ctx, f)).files.has(id)) return undefined;
  return (await ctx.db.query<StoredFile>('select name, content_type, size, blob_key from item_files where id = $1 and item_id = $2', [id, f.item.id]))[0];
}

/** One page of a public stream, newest first. */
function pageOf(events: readonly PublicEvent[], opts: Page): { readonly page: PublicEvent[]; readonly next?: number } {
  const limit = Math.min(Math.max(1, opts.limit ?? PART_PAGE), 100);
  const page = events.filter((e) => !opts.before || e.position < opts.before).reverse().slice(0, limit);
  const last = page[page.length - 1];
  return { page, ...(page.length === limit && last ? { next: last.position } : {}) };
}

async function publicHistory(ctx: AppContext, f: Found, opts: Page): Promise<Part> {
  const { events } = await logOf(ctx, f);
  const { page, next } = pageOf(events, opts);
  const who = await publicActors(ctx, f.item, page, readerOfPublic(f));
  return { lines: page.map((e) => eventLine({ type: e.data.type, data: e.data, actor: who(e), at: e.at, ...(e.agent ? { agent: 'an agent' } : {}) })), total: events.length, ...(next ? { next } : {}) };
}
