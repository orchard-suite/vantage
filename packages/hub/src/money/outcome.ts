/**
 * An initiative's money (VAN-0007): a budget on a roadmap item, beside what
 * was spent on it. Spend is read from the hub's own records, never typed:
 * the hours logged on the item and every part under it, priced at the
 * organization's rate (the `rate` of the time settings), and what its
 * agents' runs reported they cost. A parent with no budget of its own
 * carries the sum of its parts'. The spend forecast runs the last weeks'
 * pace on to the day the item's own forecast says it finishes (85%).
 * Money shows only to a reader who may read numbers about people in the
 * item's workspace (VAN-3094).
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { personReach } from '../authz.ts';
import { dayOf } from '../day.ts';
import { forecastOf } from '../forecast/plan.ts';
import { rootOf, type KindDef } from '../tracking/kinds.ts';
import type { ItemState } from '../tracking/state.ts';
import { timeSetting } from '../time/settings.ts';

/** How far back the pace of spend is read. */
export const PACE_DAYS = 28;
/** How deep a plan's parts are followed. */
const DEPTH = 12;
const DAY = 86_400_000;

export interface Money {
  readonly amount: number;
  readonly currency: string;
}

export interface MoneyView {
  readonly currency: string;
  /** The initiative's own budget. */
  readonly budget: number | null;
  /** What its parts carry together, each its own budget or, with none, its parts'. */
  readonly parts: number | null;
  readonly spent: number;
  readonly hours: number;
  /** The hours priced at the rate; 0 when the rate is in another currency or there is none. */
  readonly labor: number;
  /** What its runs cost, in the budget's currency. */
  readonly runs: number;
  /** Hours were logged and no rate in the budget's currency prices them. */
  readonly unpriced: boolean;
  readonly rate: Money | null;
  /** Run costs in another currency, which are not counted. */
  readonly other: readonly Money[];
  /** The day its forecast says it finishes (85%), and what it will have spent by then at its pace. */
  readonly finish?: { readonly day: string; readonly spent: number };
  /** Spent past its budget, or forecast to. */
  readonly over: boolean;
}

/** The initiative's budget is its own, else what its parts carry. */
export const budgetOf = (v: Pick<MoneyView, 'budget' | 'parts'>): number | null => v.budget ?? v.parts;

/** Whether a kind takes a budget: an initiative, a kind built on roadmap-item. */
export const takesBudget = (def: Pick<KindDef, 'base' | 'root'>): boolean => rootOf(def) === 'roadmap-item';

/** Whether the reader may read numbers about people in the workspace (VAN-3094). */
export async function readsMoney(db: Db, p: Principal, workspaceId: string): Promise<boolean> {
  return (await personReach(db, p, [workspaceId])).everyone;
}

export async function budgetOn(db: Db, itemId: string): Promise<Money | undefined> {
  const r = (await db.query<{ amount: string; currency: string }>('select amount::text, currency from outcome_budgets where item_id = $1', [itemId]))[0];
  return r ? { amount: Number(r.amount), currency: r.currency } : undefined;
}

/** Sets an initiative's budget, or lifts it with null. */
export async function putOutcomeBudget(db: Db, orgId: string, itemId: string, m: Money | null, by: string): Promise<void> {
  if (!m) await db.query('delete from outcome_budgets where org_id = $1 and item_id = $2', [orgId, itemId]);
  else await db.query('insert into outcome_budgets (org_id, item_id, amount, currency, set_by) values ($1, $2, $3, $4, $5) on conflict (org_id, item_id) do update set amount = excluded.amount, currency = excluded.currency, set_by = excluded.set_by, set_at = now()', [orgId, itemId, m.amount, m.currency, by]);
}

/** The item and every part under it, each with its parent in the tree and its own budget. */
async function treeOf(db: Db, itemId: string): Promise<{ id: string; parent: string | null; amount: string | null; currency: string | null }[]> {
  return db.query<{ id: string; parent: string | null; amount: string | null; currency: string | null }>(
    `with recursive t (id, parent, depth) as (
       select id, null::text, 0 from item_rows where id = $1
       union
       select l.item_id, t.id, t.depth + 1 from item_links l join t on l.target = t.id where l.rel = 'part-of' and t.depth < ${DEPTH}
     ) select t.id, t.parent, b.amount::text, b.currency from (select distinct on (id) id, parent from t order by id, depth) t left join outcome_budgets b on b.item_id = t.id order by t.id`,
    [itemId],
  );
}

const round = (n: number): number => Math.round(n * 100) / 100;

/** Hours and run costs on these items, in all and since a day. */
async function spendOn(db: Db, ids: readonly string[], since: string): Promise<{ hours: number; recentHours: number; runs: { currency: string; amount: number; recent: number }[] }> {
  const h = (await db.query<{ hours: string | null; recent: string | null }>(
    `select sum(hours)::text as hours, sum(hours) filter (where day >= $2)::text as recent
       from (select distinct on (e.item_id, e.data ->> 'userId', e.data ->> 'day') (e.data ->> 'hours')::numeric as hours, e.data ->> 'day' as day
               from item_events e where e.item_id = any($1::text[]) and e.type = 'timed'
              order by e.item_id, e.data ->> 'userId', e.data ->> 'day', e.position desc) t`,
    [ids, since],
  ))[0];
  const runs = await db.query<{ currency: string; amount: string; recent: string | null }>(
    `select e.data -> 'run' -> 'cost' ->> 'currency' as currency, sum((e.data -> 'run' -> 'cost' ->> 'amount')::numeric)::text as amount,
            sum((e.data -> 'run' -> 'cost' ->> 'amount')::numeric) filter (where e.at >= $2::date)::text as recent
       from item_events e where e.item_id = any($1::text[]) and e.type = 'ran' and e.data -> 'run' -> 'cost' ? 'amount' group by 1 order by 1`,
    [ids, since],
  );
  return { hours: Number(h?.hours ?? 0), recentHours: Number(h?.recent ?? 0), runs: runs.map((r) => ({ currency: r.currency ?? '', amount: Number(r.amount), recent: Number(r.recent ?? 0) })) };
}

/** What each node carries: its own budget, else its parts' together, in one currency; null when nothing under it has one. */
function carried(tree: readonly { id: string; parent: string | null }[], own: ReadonlyMap<string, Money>, currency: string): Map<string, number | null> {
  const kids = new Map<string, string[]>();
  for (const n of tree) if (n.parent) kids.set(n.parent, [...(kids.get(n.parent) ?? []), n.id]);
  const out = new Map<string, number | null>();
  const of = (id: string): number | null => {
    if (out.has(id)) return out.get(id)!;
    const b = own.get(id);
    const sum = (kids.get(id) ?? []).map(of).filter((x): x is number => x !== null);
    const v = b && b.currency === currency ? b.amount : sum.length ? sum.reduce((a, x) => a + x, 0) : null;
    out.set(id, v);
    return v;
  };
  for (const n of tree) of(n.id);
  return out;
}

/**
 * An initiative's money as the reader may see it: undefined for a kind that
 * takes no budget, a reader who may not read numbers about people there,
 * and an initiative with no budget on it or under it.
 */
export async function moneyOf(ctx: AppContext, p: Principal, item: Pick<ItemState, 'id' | 'orgId' | 'workspaceId'>, def: Pick<KindDef, 'base' | 'root'>, now = new Date()): Promise<MoneyView | undefined> {
  if (!takesBudget(def)) return undefined;
  const tree = await treeOf(ctx.db, item.id);
  const ids = tree.map((n) => n.id);
  const rows = tree.flatMap((n) => (n.amount !== null && n.currency !== null ? [{ item_id: n.id, amount: n.amount, currency: n.currency }] : []));
  if (!rows.length) return undefined;
  if (!(await readsMoney(ctx.db, p, item.workspaceId))) return undefined;
  const own = new Map(rows.map((r) => [r.item_id, { amount: Number(r.amount), currency: r.currency }]));
  const currency = own.get(item.id)?.currency ?? rows[0]!.currency;
  const carries = carried(tree, own, currency);
  const kids = tree.filter((n) => n.parent === item.id).map((n) => carries.get(n.id)).filter((x): x is number => x !== null && x !== undefined);
  const budget = own.get(item.id)?.currency === currency ? own.get(item.id)!.amount : null;
  const parts = kids.length ? kids.reduce((a, x) => a + x, 0) : null;
  const since = dayOf(new Date(now.getTime() - PACE_DAYS * DAY));
  const s = await spendOn(ctx.db, ids, since);
  const rate = (await timeSetting(ctx.db, item.orgId)).rate;
  const priced = rate?.currency === currency ? rate.hour : 0;
  const mine = s.runs.find((r) => r.currency === currency);
  const labor = round(s.hours * priced);
  const runs = round(mine?.amount ?? 0);
  const spent = round(labor + runs);
  const pace = (s.recentHours * priced + (mine?.recent ?? 0)) / PACE_DAYS;
  const fc = (await forecastOf(ctx.db, item.orgId)).items[item.id];
  const today = dayOf(now);
  const finish = fc && fc.p85 >= today ? { day: fc.p85, spent: round(spent + pace * Math.round((Date.parse(fc.p85) - Date.parse(today)) / DAY)) } : undefined;
  const cap = budget ?? parts;
  return {
    currency,
    budget,
    parts,
    spent,
    hours: round(s.hours),
    labor,
    runs,
    unpriced: s.hours > 0 && !priced,
    rate: rate ? { amount: rate.hour, currency: rate.currency } : null,
    other: s.runs.filter((r) => r.currency !== currency).map((r) => ({ amount: round(r.amount), currency: r.currency || 'no currency' })),
    ...(finish ? { finish } : {}),
    over: cap !== null && (spent > cap || (finish?.spent ?? 0) > cap),
  };
}

const num = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(2));
export const moneyText = (n: number, currency: string): string => `${num(n)} ${currency}`;

/** The card's line: the budget, what was spent and of what, and the forecast. */
export function moneyLine(v: MoneyView): string {
  const c = v.currency;
  const cap = budgetOf(v);
  const budget = v.budget !== null ? `budget ${moneyText(v.budget, c)}${v.parts !== null ? ` (its parts carry ${moneyText(v.parts, c)})` : ''}` : cap !== null ? `budget ${moneyText(cap, c)}, its parts' together` : 'no budget';
  const hours = v.hours ? (v.unpriced ? `${num(v.hours)} hours, priced at nothing: the time settings name no rate in ${c}` : `${num(v.hours)} hours at ${moneyText(v.rate!.amount, c)}`) : '';
  const of = [hours, v.runs || !hours ? `${moneyText(v.runs, c)} in runs` : ''].filter(Boolean).join(', ');
  const other = v.other.length ? `; runs in another currency not counted: ${v.other.map((m) => moneyText(m.amount, m.currency)).join(', ')}` : '';
  const ahead = v.finish ? `; at its pace, ${moneyText(v.finish.spent, c)} by ${v.finish.day}` : '';
  const verdict = cap === null ? '' : v.spent > cap ? `; past its budget by ${moneyText(v.spent - cap, c)}` : v.finish && v.finish.spent > cap ? `; forecast past its budget by ${moneyText(v.finish.spent - cap, c)}` : '; within its budget';
  return `${budget}; spent ${moneyText(v.spent, c)} (${of})${ahead}${verdict}${other}`;
}
