/**
 * How many of a list's items each value of a field holds. Every field asked
 * is counted from one read of the list: its items are read once and each
 * field grouped from that read, so a list's facets cost one pass over its
 * items however many it counts.
 */
import type { AppContext } from '../context.ts';
import { READINESS_SQL } from './item-facts.ts';
import { people } from './item-turn.ts';
import { ownerLabels } from './owner.ts';
import type { Owner } from './state.ts';
import { NO_PARTS, type FindQuery } from './where.ts';

export type CountField = NonNullable<FindQuery['countBy']>;

/** One field's count: its largest groups, never more than `most`, and the total of every group. */
export interface Count {
  readonly total: number;
  readonly counts: Record<string, number>;
  /** How many items the groups past the largest hold, when there are more. */
  readonly others?: number;
}

/**
 * Each value as the query names it, so a count's value is the clause that
 * narrows to it. A plan is grouped by its id, and a part by its parent's,
 * and each group is named once: a plan by its key, a parent by the key of
 * the top it sits under. An epic itself sits in none and is left out
 * (VAN-3211), as is a part whose way up is cut by an item taken away.
 */
const COLUMN: Record<CountField, string> = {
  state: 'i.state',
  class: 'i.class',
  kind: 'k.address',
  holder: "coalesce(i.holders ->> 0, 'nobody')",
  asker: "coalesce(i.asker_id, 'nobody')",
  owner: "coalesce(i.owner_kind::text || ':' || i.owner_id, 'none')",
  type: "coalesce(nullif(i.labels ->> 'type', ''), 'none')",
  plan: "coalesce(i.plan_id, 'none')",
  epic: `case when i.parent_id is not null then i.parent_id when ${NO_PARTS} then 'none' end`,
  readiness: READINESS_SQL,
};

/** An owner counted as `user:<id>` or `team:<id>`, back to the owner; none for an item with no owner. */
const ownerOfKey = (v: string): Owner | null => (v.startsWith('user:') ? { kind: 'user', id: v.slice(5) } : v.startsWith('team:') ? { kind: 'team', id: v.slice(5) } : null);

/** Counts the items `from` reads (SQL from `from` on, with `params`) by each field, in one statement. */
export async function countsOf(ctx: AppContext, from: string, params: readonly unknown[], fields: readonly CountField[], most: number): Promise<Record<string, Count>> {
  if (!fields.length) return {};
  const groups = fields.map((_, n) => `select ${n} as f, c${n} as v, count(*)::int as n from t group by c${n}`).join(' union all ');
  const epic = fields.indexOf('epic');
  const plan = fields.indexOf('plan');
  // Each parent's way up is walked for all of them at once, and each named by the key of the top it reaches.
  const tops =
    epic < 0
      ? ''
      : `, up (start, id, parent) as (select p.id, p.id, p.parent_id from items p where p.id in (select v from g where f = ${epic} and v <> 'none')
           union all select up.start, u.id, u.parent_id from items u join up on u.id = up.parent),
         tops as (select up.start, x.key from up join items x on x.id = up.id where up.parent is null)`;
  const value = [epic >= 0 ? `when g.f = ${epic} and g.v <> 'none' then tops.key` : '', plan >= 0 ? `when g.f = ${plan} and g.v <> 'none' then coalesce(px.key, 'none')` : ''].filter(Boolean).join(' ');
  const joins = `${epic >= 0 ? `left join tops on g.f = ${epic} and tops.start = g.v` : ''} ${plan >= 0 ? `left join items px on g.f = ${plan} and px.id = g.v` : ''}`;
  const rows = await ctx.dbRead.query<{ f: number; v: string | null; n: number; total_: number }>(
    `with recursive t as materialized (select ${fields.map((x, n) => `${COLUMN[x]} as c${n}`).join(', ')} ${from}),
       g as (${groups})${tops},
       l as (select g.f, ${value ? `case ${value} else g.v end` : 'g.v'} as v, g.n from g ${joins}),
       m as (select f, v, sum(n)::int as n from l group by 1, 2),
       r as (select f, v, n, (sum(n) over (partition by f))::int as total_, row_number() over (partition by f order by n desc, v) as at from m)
     select f, v, n, total_ from r where at <= ${most + 1} order by f, at`,
    [...params],
  );
  const out: Record<string, Count> = {};
  for (const [n, field] of fields.entries()) {
    const all = rows.filter((x) => x.f === n);
    const total = Number(all[0]?.total_ ?? 0);
    const grouped = all.filter((x): x is { f: number; v: string; n: number; total_: number } => x.v !== null);
    const top = grouped.slice(0, most);
    const labels = field === 'holder' || field === 'asker' ? await people(ctx, top.map((x) => x.v)) : field === 'owner' ? await ownerLabels(ctx.dbRead, top.map((x) => ownerOfKey(x.v))) : new Map<string, string>();
    const counted = top.reduce((sum, x) => sum + Number(x.n), 0);
    out[field] = { total, counts: Object.fromEntries(top.map((x) => [labels.get(x.v) ?? x.v, Number(x.n)])), ...(grouped.length > most ? { others: total - counted } : {}) };
  }
  return out;
}
