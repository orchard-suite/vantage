/**
 * What a write owes for each line it brings (VAN-3221): the source it
 * names is there, its writer may read it, and the words it quotes are in
 * it. A line the holder had already keeps the source and the version it
 * was judged on, so a save that touches something else judges nothing. A
 * write with no writer, such as a mirror or an import, is never refused:
 * its line stands, and reads as out of date when its source is not there.
 */
import { saysQuote } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { linesHeld, type Holder, type Line, type NewLine, type Slot, type Source } from './lines.ts';
import { openTo, thingsWithHomes } from './reach.ts';
import { HUB_KINDS, keyOf, noSource, sourceOf, versionsNow, wordsOf } from './source.ts';
import { findOnWeb, isHeld, webHeld } from './web.ts';

export interface Settling {
  readonly holder: Holder;
  readonly slots: readonly Slot[];
  /** The registry a short citation (ADR-2001) means. */
  readonly registry?: string | undefined;
  /** The address of the document that holds the lines: a source written `#claims.low-salt` is in it. */
  readonly self?: string | undefined;
  /** Who writes; left out, nothing is refused. */
  readonly writer?: Principal | undefined;
}

const GUIDE = 'guide#claims-and-what-they-rest-on';

/** What a writer wrote of a line: two lines that say the same are one line, whatever its source's name leads to now. */
const written = (l: NewLine): string => JSON.stringify([l.slot, l.place, l.kind ?? null, l.leaf ?? null, l.written_as ?? null, l.quote ?? null, l.says ?? null, l.by_who ?? null, l.field ?? null, l.read_on ?? null]);

const short = (s: string): string => (s.length > 90 ? `${s.slice(0, 87)}...` : s);
const where = (l: NewLine): string => (l.place ? `${l.place} rests on` : 'a line rests on');

const sourceOfLine = (l: Partial<Source>): Source => ({ source_kind: l.source_kind ?? null, source: l.source ?? null, part: l.part ?? null });

/** The lines as the index keeps them, each with its source by id and the version it is judged on. */
export async function settle(ctx: AppContext, db: Db, s: Settling, lines: readonly NewLine[]): Promise<NewLine[]> {
  const held = new Map((await linesHeld(db, s.holder.id, s.slots)).map((l) => [written(l), l]));
  const out: NewLine[] = [];
  const fresh: { at: number; line: NewLine }[] = [];
  for (const l of lines) {
    const had: Line | undefined = held.get(written(l));
    if (!l.written_as) out.push(l);
    else if (had?.source) out.push({ ...l, ...sourceOfLine(had), v: had.v });
    else {
      const from = l.written_as.startsWith('#') && s.self ? `${s.self}${l.written_as}` : l.written_as;
      const source = await sourceOf(db, s.holder.orgId, from, { workspaceId: s.holder.workspaceId, registry: s.registry });
      if (!source && s.writer) throw badRequest(`${where(l)} ${l.written_as}, which names nothing you can open. Give an address in the hub (SHOP-2001#decision, shop/map#orders-api), an https page, or leave from out and give the reason in says (${GUIDE})`);
      const line = { ...l, ...(source ?? noSource) };
      if (s.writer && line.source !== null && line.source === line.claim && !line.part) throw badRequest(`${where(l)} itself; name what it rests on, or end it with a leaf (${GUIDE})`);
      fresh.push({ at: out.length, line });
      out.push(line);
    }
  }
  if (!fresh.length) return out;
  if (s.writer) await refuseUnfound({ ...ctx, db }, s.writer, s.holder.orgId, fresh.map((f) => f.line));
  const versions = await versionsNow(ctx, db, s.holder.orgId, fresh.map((f) => f.line));
  for (const [i, f] of fresh.entries()) out[f.at] = { ...f.line, v: versions[i] ?? null };
  return out;
}

/** Refuses a line whose source its writer may not open, and a quote its source does not say. */
async function refuseUnfound(ctx: AppContext, p: Principal, orgId: string, lines: readonly NewLine[]): Promise<void> {
  const inHub = lines.filter((l) => HUB_KINDS.includes(l.source_kind!));
  const open = await openTo(ctx, p, await thingsWithHomes(ctx, orgId, inHub.map((l) => l.source!)));
  const shut = inHub.find((l) => !open.has(l.source!));
  // The same words as for a source that is not there: a refusal never says that a hidden thing exists.
  if (shut) throw badRequest(`${where(shut)} ${shut.written_as}, which names nothing you can open. Give an address in the hub (SHOP-2001#decision, shop/map#orders-api), an https page, or leave from out and give the reason in says (${GUIDE})`);
  const says = await wordsOf(ctx, ctx.db, orgId, lines.filter((l) => l.source_kind !== 'web').map(sourceOfLine));
  const web = lines.flatMap((l) => (l.source_kind === 'web' && l.quote ? [{ url: l.source!, quote: l.quote }] : []));
  const found = await webHeld(ctx.db, orgId, web);
  for (const l of lines) {
    const words = says.get(keyOf(sourceOfLine(l)));
    if (l.source_kind !== 'web' && l.part && words === undefined) throw badRequest(`${where(l)} ${l.written_as}, and ${l.part} is not a part of it; vantage_outline it for its parts`);
    if (!l.quote) continue;
    const holds = l.source_kind === 'web' ? isHeld(found, { url: l.source!, quote: l.quote }) : words !== undefined && saysQuote(words, l.quote);
    if (!holds) throw badRequest(`${where(l)} ${l.written_as}, which does not say "${short(l.quote)}". Read it and quote its exact words, or give the reason in your own words with says and a kind other than quote (${GUIDE})`);
  }
}

/**
 * Looks on the web for each quote the holder does not hold already. A save
 * calls this before its transaction opens, so no page is waited for while
 * rows are locked. Refuses when a page does not say its quote. A quote the
 * holder has, and its page has lost since, refuses no other change.
 */
export async function findWebQuotes(ctx: AppContext, orgId: string, holderId: string | undefined, lines: readonly { readonly from?: string | undefined; readonly quote?: string | undefined; readonly read?: string | undefined }[]): Promise<void> {
  const quotes = lines.flatMap((l) => (l.quote && l.from && /^https?:\/\//i.test(l.from) ? [{ url: l.from.trim(), quote: l.quote, read: l.read ?? '' }] : []));
  if (!quotes.length) return;
  const key = (q: { url: string; quote: string; read: string }): string => `${q.url}\0${q.quote}\0${q.read}`;
  const had = new Set(holderId ? (await ctx.db.query<{ url: string; quote: string; read: string }>("select source as url, quote, coalesce(read_on::text, '') as read from supports where holder_id = $1 and source_kind = 'web' and quote is not null", [holderId])).map(key) : []);
  const [lost] = await findOnWeb(ctx, orgId, quotes.filter((q) => !had.has(key(q))));
  if (lost) throw badRequest(`a line quotes "${short(lost.q.quote)}" from ${lost.q.url}, and ${lost.why}. Quote its exact words, or give the reason in your own words with says and a kind other than quote (${GUIDE})`);
}
