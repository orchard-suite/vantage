/**
 * What agents may spend building in a workspace, a day and a month, on any
 * computer: its own limit, else the one every workspace gets. It counts
 * building alone, on the workspace each report was placed on
 * (spend-place.ts), and beside an AI gateway only what was paid by the
 * token (money/ai-spend.ts); a person's chats count on their own allowance
 * (revise/limits.ts) and never here.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { counted } from '../money/ai-spend.ts';
import { dayOf, dayStart, monthStart, timeZone } from '../day.ts';
import { budgetsOn, tellAtWork, tellReached, windowStart, type Budget, type Standing } from './budget.ts';
import { NOT_BUILDERS } from './go.ts';

/** The spans a workspace's limit is kept over. */
export const SPACE_SPANS = ['day', 'month'] as const;
export type SpaceSpan = (typeof SPACE_SPANS)[number];

/** SQL: a report (`x`) counts on a workspace's limit. */
export const BUILT = `x.kind = 'building' and x.workspace_id is not null and ${counted('x')}`;

/** What was spent building in each workspace today and this month, in US dollars. */
export async function builtInSpaces(db: Db, orgId: string, now = new Date()): Promise<ReadonlyMap<string, Record<SpaceSpan, number>>> {
  const rows = await db.query<{ id: string; day: string; month: string }>(
    `select x.workspace_id as id, coalesce(sum(x.spent) filter (where x.at >= $3), 0) as day, sum(x.spent) as month
       from run_spend x where x.org_id = $1 and x.at >= $2 and ${BUILT} group by 1`,
    [orgId, windowStart('month', now), windowStart('day', now)],
  );
  return new Map(rows.map((r) => [r.id, { day: Number(r.day), month: Number(r.month) }]));
}

/** Every workspace whose builders reached its limit, with the limit that holds longest. */
export async function spacesOver(db: Db, orgId: string, now = new Date()): Promise<ReadonlyMap<string, Standing>> {
  if (!(await budgetsOn(db, orgId, 'spaces')).length) return new Map();
  const out = new Map<string, Standing>();
  for (const [id, used] of await builtInSpaces(db, orgId, now)) {
    for (const b of await budgetsOn(db, orgId, [{ space: id }])) {
      const n = used[b.span as SpaceSpan];
      if (n >= b.amount && (b.span === 'month' || !out.has(id))) out.set(id, { budget: b, spent: n, from: windowStart(b.span, now), reached: true });
    }
  }
  return out;
}

/** Tells the builders at work in each workspace at its limit, and whoever's start waits there, once in its window. */
export async function tellSpaces(ctx: AppContext, orgId: string, person: string | null, over: ReadonlyMap<string, Standing>): Promise<void> {
  if (!over.size) return;
  const waits = person ? await ctx.db.query<{ space: string }>("select distinct i.workspace_id as space from items i where i.org_id = $1 and i.workspace_id = any($2::text[]) and i.go ->> 'by' = $3 and i.class in ('not-started', 'in-progress')", [orgId, [...over.keys()], person]) : [];
  for (const [id, hit] of over) {
    if (person && waits.some((w) => w.space === id)) await tellReached(ctx, orgId, [person], 'Builders', hit);
    await tellAtWork(ctx, orgId, hit);
  }
}

/** The items of a list that a builder works in a workspace at its limit, with the limit. */
export async function heldBySpace(db: Db, orgId: string, items: readonly string[]): Promise<ReadonlyMap<string, Standing>> {
  const over = items.length ? await spacesOver(db, orgId) : new Map<string, Standing>();
  if (!over.size) return over;
  const rows = await db.query<{ id: string; space: string }>("select i.id, i.workspace_id as space from items i join item_kinds k on k.id = i.kind_id where i.id = any($1::text[]) and i.workspace_id = any($2::text[]) and coalesce(k.root, '') <> all($3::text[])", [items, [...over.keys()], [...NOT_BUILDERS]]);
  return new Map(rows.map((r) => [r.id, over.get(r.space)!]));
}

/** The limits as an admin set them: the one every workspace gets, and each workspace's own. */
export async function spaceLimits(db: Db, orgId: string): Promise<{ readonly every: Partial<Record<SpaceSpan, number>>; readonly own: ReadonlyMap<string, Partial<Record<SpaceSpan, number>>> }> {
  const every: Partial<Record<SpaceSpan, number>> = {};
  const own = new Map<string, Partial<Record<SpaceSpan, number>>>();
  for (const b of await budgetsOn(db, orgId, 'spaces')) {
    const id = spaceOf(b);
    const at = id === '*' ? every : (own.get(id) ?? {});
    at[b.span as SpaceSpan] = b.amount;
    if (id !== '*') own.set(id, at);
  }
  return { every, own };
}

const spaceOf = (b: Budget): string => ('space' in b.subject ? b.subject.space : '');

/** What was spent building in one workspace, or in none (`space` null): on its usual day, on its busiest before today, today, and this month. */
export interface SpaceUse {
  readonly space: string | null;
  readonly name: string;
  readonly slug: string | null;
  /** The middle one of the days it spent anything, over the 30 before today; null with none. */
  readonly normal: number | null;
  readonly busiest: number | null;
  readonly today: number;
  readonly month: number;
}

/** How many days before today a normal and a busiest day are read from. */
const DAYS_BACK = 30;

const middle = (xs: readonly number[]): number | null => {
  const s = [...xs].sort((a, b) => a - b);
  if (!s.length) return null;
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

/** What was spent building in each workspace, the most this month first, then what no workspace pays for; or in one workspace alone. */
export async function spaceUse(db: Db, orgId: string, only?: string, now = new Date()): Promise<SpaceUse[]> {
  const today = dayStart(now);
  const month = monthStart(now);
  const back = dayStart(+today - (DAYS_BACK - 0.5) * 86_400_000);
  const rows = await db.query<{ id: string | null; name: string | null; slug: string | null; day: string; usd: string; this_month: string }>(
    `select x.workspace_id as id, w.name, w.slug, to_char(x.at at time zone $3, 'YYYY-MM-DD') as day, sum(x.spent) as usd, coalesce(sum(x.spent) filter (where x.at >= $4), 0) as this_month
       from run_spend x left join workspaces w on w.id = x.workspace_id
      where x.org_id = $1 and x.at >= $2 and x.kind = 'building' and ${counted('x')} and ($5::text is null or x.workspace_id = $5)
      group by 1, 2, 3, 4`,
    [orgId, back < month ? back : month, timeZone(), month, only ?? null],
  );
  const from = dayOf(back);
  const on = dayOf(now);
  return [...new Set(rows.map((r) => r.id))]
    .map((space): SpaceUse => {
      const days = rows.filter((r) => r.id === space);
      const before = days.filter((d) => d.day >= from && d.day < on && Number(d.usd) > 0).map((d) => Number(d.usd));
      return {
        space,
        name: days[0]!.name ?? '',
        slug: days[0]!.slug,
        normal: middle(before),
        busiest: before.length ? Math.max(...before) : null,
        today: Number(days.find((d) => d.day === on)?.usd ?? 0),
        month: days.reduce((s, d) => s + Number(d.this_month), 0),
      };
    })
    .sort((a, b) => Number(a.space === null) - Number(b.space === null) || b.month - a.month || a.name.localeCompare(b.name));
}

/** How many items of a workspace a builder holds or was given: those that wait while its limit is reached. */
export async function waitingIn(db: Db, orgId: string, spaceId: string): Promise<number> {
  const rows = await db.query<{ n: string }>("select count(*) as n from items i join item_kinds k on k.id = i.kind_id where i.org_id = $1 and i.workspace_id = $2 and i.class in ('not-started', 'in-progress') and (i.go is not null or i.claim_until > now()) and coalesce(k.root, '') <> all($3::text[])", [orgId, spaceId, [...NOT_BUILDERS]]);
  return Number(rows[0]?.n ?? 0);
}
