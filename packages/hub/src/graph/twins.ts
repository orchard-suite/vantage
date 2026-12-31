/**
 * Claims that say nearly what a new one says (VAN-3221). The hub names
 * them to the writer and joins nothing: whether two claims are one is a
 * matter of what they mean, which code does not read.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { addressesOf } from '../identity/things.ts';
import { openTo, thingsWithHomes } from './reach.ts';

/** How much of their words two claims share before one is named to the writer of the other. */
const NEAR = 0.6;
const NAMED_MAX = 5;

/** The claims near these ones, by their ids, that the writer may open. */
export async function nearClaims(ctx: AppContext, p: Principal, ids: readonly string[]): Promise<{ readonly address: string; readonly says: string; readonly near: string }[]> {
  if (!ids.length) return [];
  const rows = await ctx.db.query<{ of: string; claim: string; about: string }>(
    `with mine as (select s.claim, s.about, tsvector_to_array(to_tsvector('english', s.about)) as w from supports s where s.org_id = $1 and s.slot = 'claim' and s.n = 0 and s.claim = any($2::text[]))
     select m.about as of, o.claim, o.about
       from mine m
       cross join lateral (select string_agg(quote_literal(x), ' | ')::tsquery as q from unnest(m.w) x) t
       join supports o on o.org_id = $1 and o.slot = 'claim' and o.n = 0 and o.claim <> m.claim and to_tsvector('english', o.about) @@ t.q
       cross join lateral (select tsvector_to_array(to_tsvector('english', o.about)) as w) n
       cross join lateral (select 2.0 * (select count(*) from unnest(m.w) x where x = any(n.w)) / (cardinality(m.w) + cardinality(n.w)) as share) c
      where cardinality(m.w) > 0 and c.share >= ${NEAR}
      order by c.share desc, o.claim limit 40`,
    [p.orgId, [...ids]],
  );
  const things = await thingsWithHomes(ctx, p.orgId, rows.map((r) => r.claim));
  const open = await openTo(ctx, p, things);
  const shown = rows.filter((r) => open.has(r.claim)).slice(0, NAMED_MAX);
  const at = await addressesOf(ctx.db, p.orgId, shown.map((r) => things.get(r.claim)!));
  return shown.flatMap((r) => (at.has(r.claim) ? [{ address: at.get(r.claim)!, says: r.about, near: r.of }] : []));
}
