/**
 * What was searched for and what found nothing, read (VAN-3127). Each place
 * opens its words to whoever may open the place: a space, and what sits in
 * it, to its readers; the whole hub's searches at the estate zoom alone; a
 * personal space's to its owner alone, never at the estate zoom, whoever
 * reads it. An agent never reads a restricted area's words here, since this
 * read marks no conversation (VAN-2025).
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { accessibleWorkspaces, protects, type AccessibleWorkspace } from '../authz.ts';
import { ownSpace } from '../areas/area.ts';
import { marks } from '../areas/mark.ts';
import type { Zoom } from '../analytics/read.ts';
import type { Db } from '../db/db.ts';
import { TOLD_SPACE, TOLD_THING } from './rules.ts';

/** One set of words: how often it was searched, how often it found nothing, on how many days, and the last. */
export interface SearchLine {
  /** The words as they were last typed. */
  readonly words: string;
  readonly pattern: boolean;
  readonly searches: number;
  readonly misses: number;
  /** The days it was searched, or, among misses, the days it missed. */
  readonly days: number;
  readonly last: string;
}

export interface SearchLines {
  readonly rows: readonly SearchLine[];
  readonly all: number;
}

/** What a list counts: every search, or only those that found nothing. */
export type Counted = 'searches' | 'misses';

/** The spaces whose words this reader sees at a zoom. */
function wordSpaces(p: Principal, z: Zoom, open: readonly AccessibleWorkspace[]): string[] {
  const at = new Set(z.workspaces);
  const under = z.scope ? new Set(z.under) : undefined;
  return open
    .filter((w) => at.has(w.id) && (!under || (w.scope !== null && under.has(w.scope)) || (w.program !== null && under.has(w.program))))
    .filter((w) => (ownSpace(w) ? z.kind !== 'estate' && w.owner_user_id === p.userId && !p.viewAs : true))
    .filter((w) => !(protects(w) && marks(p)))
    .map((w) => w.id);
}

/** The words searched from one day to before another at a zoom, the most often first. */
export async function searchLines(ctx: AppContext, p: Principal, z: Zoom, counted: Counted, days: { readonly from: string; readonly before: string }, limit: number): Promise<SearchLines> {
  const spaces = wordSpaces(p, z, await accessibleWorkspaces(ctx.dbRead, p));
  const rows = await ctx.dbRead.query<{ said: string; pattern: boolean; searches: number; misses: number; days: number; last: string; all: number }>(
    `select (array_agg(s.said order by s.day desc, s.id desc))[1] as said, s.pattern, sum(s.searches)::int as searches, sum(s.misses)::int as misses, count(distinct s.day)::int as days, to_char(max(s.day), 'YYYY-MM-DD') as last, (count(*) over ())::int as all
       from search_places s
      where s.org_id = $1 and s.day >= $2::date and s.day < $3::date and s.${counted} > 0
        and (s.place_id = any($4::text[]) or ($5 and s.place_id is null))
        and (s.document_id is null or not document_hidden(s.document_id, $6, $7::text[], null))
      group by s.words, s.pattern order by sum(s.${counted}) desc, max(s.day) desc, s.words limit $8`,
    [p.orgId, days.from, days.before, spaces, z.kind === 'estate', p.userId, [...p.teamIds], limit],
  );
  return { rows: rows.map(({ said, all: _all, ...r }) => ({ words: said, ...r })), all: rows[0]?.all ?? 0 };
}

/** How many sets of words the Health room lists. */
const TOP = 20;

/** What the whole hub searched for most since a day, for a reader of the whole estate: no person's own words and no restricted space's. */
export async function topSearches(db: Db, orgId: string, from: string): Promise<SearchLine[]> {
  return db.query<SearchLine>(
    `select (array_agg(s.said order by s.day desc, s.id desc))[1] as words, s.pattern, sum(s.searches)::int as searches, sum(s.misses)::int as misses, count(distinct s.day)::int as days, to_char(max(s.day), 'YYYY-MM-DD') as last
       from search_places s left join workspaces w on w.id = s.place_id
      where s.org_id = $1 and s.day >= $2::date and (s.place_id is null or (w.disabled_at is null and ${TOLD_SPACE} and ${TOLD_THING}))
      group by s.words, s.pattern order by sum(s.searches) desc, max(s.day) desc, s.words limit ${TOP}`,
    [orgId, from],
  );
}
