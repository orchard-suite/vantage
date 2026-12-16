/**
 * The item a new one may repeat, found for its reader so nobody types a
 * key: an open item of the same kind whose title says the same thing, or
 * the one an agent's suggestion named. The two are read whole, side by
 * side, with which came first, and three acts: keep the first and fold the
 * other in, keep the other, or say they differ. Folding in is the merge
 * reshape every door makes; saying they differ links the two as related,
 * so the same pair is never offered again.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { findItem, type Found } from '../tracking/access.ts';
import { bodyOf } from '../tracking/item-turn.ts';
import { suggestionOn } from '../tracking/suggest.ts';
import { workspaceSlug } from '../text/links.ts';

/** One side of a repeat: the item as its reader compares it. */
export interface Twin {
  readonly key: string;
  readonly title: string;
  readonly href: string;
  /** The day it was filed, YYYY-MM-DD. */
  readonly filed: string;
  /** Its body as plain words, cut to the compare's length. */
  readonly text: string;
}

/** A call the compare makes. */
export interface TwinAct {
  readonly label: string;
  readonly api: string;
  readonly body: Readonly<Record<string, unknown>>;
}

/** The item a card's item may repeat, the two read whole, and the three acts. */
export interface Repeat {
  readonly self: Twin;
  readonly other: Twin;
  /** Which was filed first: the one the compare keeps unless its reader says otherwise. */
  readonly first: 'self' | 'other';
  /** The two say the same thing, word for word, so only their days differ. */
  readonly same: boolean;
  /** Who named the other as a repeat: an agent's suggestion, or the hub by its title. */
  readonly by: string;
  /** Fold the later into the first. */
  readonly keepFirst: TwinAct;
  /** Fold the first into the later. */
  readonly keepLater: TwinAct;
  /** They are different work: link them as related, so the pair is never offered again. */
  readonly differ: TwinAct;
}

/** How many open items of the kind the finder weighs, newest first. */
const SCAN = 400;
/** A compare shows at most this many characters of each body. */
const TEXT = 1600;
/** How alike two titles must be, by their shared words, to offer a repeat. */
export const ALIKE = 0.6;

const STOP = new Set(['the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'are', 'was', 'its', 'our', 'your', 'have', 'has', 'can', 'not', 'but', 'all', 'one', 'out', 'when', 'what', 'who']);

/** The words a title says, lowercased, without the small ones. */
export function wordsOf(title: string): Set<string> {
  return new Set(title.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && !STOP.has(w)));
}

/** A pattern a lowercased title matches when it says one of this title's words: a word is letters and digits only, so none needs escaping. */
function sharesWord(title: string): string {
  return `(^|[^[:alnum:]])(${[...wordsOf(title)].join('|')})([^[:alnum:]]|$)`;
}

/** How alike two titles are: the words they share over the words either says, 0 to 1. */
export function alike(a: string, b: string): number {
  const x = wordsOf(a);
  const y = wordsOf(b);
  if (!x.size || !y.size) return 0;
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  return both / (x.size + y.size - both);
}

/** A body as plain words: no Markdown marks, one space between words. */
export function plainBody(body: string): string {
  const t = body.replace(/```[\s\S]*?```/g, ' ').replace(/[#*_>`]/g, '').replace(/\s+/g, ' ').trim();
  return t.length > TEXT ? `${t.slice(0, TEXT - 3).trimEnd()}...` : t;
}

const itemApi = (key: string, verb: string): string => `/api/v1/items/${encodeURIComponent(key)}/${verb}`;

async function twinOf(ctx: AppContext, f: Found): Promise<Twin> {
  const href = `/w/${encodeURIComponent(await workspaceSlug(ctx, f.item.workspaceId))}/work/${encodeURIComponent(f.item.key)}`;
  return { key: f.item.key, title: f.item.title, href, filed: f.item.createdAt.slice(0, 10), text: plainBody(await bodyOf(ctx, f.item)) };
}

/**
 * The item this one may repeat, or nothing: only for work nobody started,
 * and only an open item of the same kind the reader may see, that the two
 * are not linked already. An agent's named repeat comes first; else the
 * open item whose title is most alike, at ALIKE or more.
 */
export async function repeatOf(ctx: AppContext, p: Principal, f: Found): Promise<Repeat | null> {
  const s = f.item;
  if (s.class !== 'not-started') return null;
  const linked = new Set(s.links.map((l) => l.target));
  const suggested = (await suggestionOn(ctx.dbRead, s))?.duplicate;
  let pick: { key: string; by: string } | undefined;
  if (suggested && suggested.toUpperCase() !== s.key.toUpperCase()) pick = { key: suggested, by: 'an agent' };
  else if (wordsOf(s.title).size) {
    // An item already linked either way, by any link, is never offered: the two were judged. Its own links are `linked`; the others' are read here, only for a title that shares a word, since one that shares none is never alike.
    const rows = await ctx.dbRead.query<{ id: string; key: string; title: string }>(
      `select i.id, i.key, i.title from (
         select id, key, title, created_at from items where org_id = $1 and kind_id = $2 and id <> $3 and class not in ('done', 'parked') order by created_at desc limit $4) i
        where lower(i.title) ~ $6 and not exists (select 1 from item_links l where l.item_id = i.id and l.target in ($3, $5))
        order by i.created_at desc`,
      [s.orgId, s.kindId, s.id, SCAN, s.key, sharesWord(s.title)],
    );
    const best = rows
      .filter((r) => !linked.has(r.id) && !linked.has(r.key))
      .map((r) => ({ r, n: alike(s.title, r.title) }))
      .filter((x) => x.n >= ALIKE)
      .sort((a, b) => b.n - a.n)[0];
    if (best) pick = { key: best.r.key, by: 'the hub' };
  }
  if (!pick) return null;
  const o = await findItem(ctx, p, pick.key).catch(() => undefined);
  if (!o || o.item.id === s.id || o.item.kindId !== s.kindId || o.item.class === 'done' || o.item.class === 'parked' || linked.has(o.item.id) || linked.has(o.item.key)) return null;
  const [self, other] = await Promise.all([twinOf(ctx, f), twinOf(ctx, o)]);
  const first = o.item.createdAt < s.createdAt ? 'other' : 'self';
  const [kept, folded] = first === 'other' ? [other, self] : [self, other];
  const same = self.title.trim().toLowerCase() === other.title.trim().toLowerCase() && self.text === other.text;
  return {
    self,
    other,
    first,
    same,
    by: pick.by,
    keepFirst: { label: `Keep ${kept.key}, fold ${folded.key} in`, api: itemApi(folded.key, 'merge'), body: { into: kept.key } },
    keepLater: { label: `Keep ${folded.key} instead`, api: itemApi(kept.key, 'merge'), body: { into: folded.key } },
    differ: { label: "They're different", api: itemApi(s.key, 'links'), body: { rel: 'relates', target: o.item.key } },
  };
}
