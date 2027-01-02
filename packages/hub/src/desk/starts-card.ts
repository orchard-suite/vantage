/**
 * The card a plan leaves that started by itself and found work to change
 * (VAN-3211): what its check would change, a row for each, ticked. What
 * still held is under way, and each item a row names waits for its person's
 * answer, whichever of the two it is, so the card has two acts and no note.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { APPROVE_AND_START } from '../web/desk-stage-model.ts';
import { findItem, reachOf, visibleWhere } from '../tracking/access.ts';
import { WAITS } from '../tracking/facts.ts';
import { touched } from '../tracking/plan-held.ts';
import { blockIn, changeLine, readChanges, type Block, type Resolved } from '../tracking/proposal.ts';
import { changeCard } from '../tracking/proposal-card.ts';
import type { Act } from './stage.ts';

/** One change as its person weighs it: the changes one tick keeps, what it does, and why. */
export interface StartsRow {
  readonly ids: readonly string[];
  readonly line: string;
  readonly why?: string;
}

export interface StartsCard {
  readonly ask: string;
  /** How much of the plan still holds and is under way. */
  readonly says: string;
  readonly rows: readonly StartsRow[];
  /** What stays as it is until they answer. */
  readonly until: string;
}

/** What the history keeps when its person starts the plan as it was. */
const AS_IT_WAS = 'Started without the changes.';

const SMALL = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const named = (k: string): string => k.trim().toUpperCase();
const sentence = (s: string): string => `${s.trim().replace(/[.\s]+$/, '')}.`;

/** What one change does to its item, and why, in the words of whoever reads the card. */
function rowOf(r: Resolved, block: Block): Omit<StartsRow, 'ids'> {
  const c = r.change;
  const title = `"${r.target?.item.title ?? ''}"`;
  const why = (s: string | undefined): Pick<StartsRow, 'why'> => (s?.trim() ? { why: sentence(s) } : {});
  switch (c.do) {
    case 'create': {
      const cause = block.refresh?.causes.find((x) => x.fix.trim() === c.id);
      return { line: `Add "${c.title}"`, ...why(cause?.cause ?? changeCard(r).lead) };
    }
    case 'report':
    case 'drop':
      return { line: `Close ${title}`, ...why(c.note) };
    case 'merge': {
      const into = r.reshape?.also.find((a) => a.f.item.key === named(c.into))?.f.item.title;
      return { line: `Join ${title} into ${into ? `"${into}"` : named(c.into)}`, ...why(c.note) };
    }
    case 'split':
      return { line: `Split ${title} into ${c.into.length}`, ...why(c.note) };
    case 'plan':
      return { line: r.planning?.to ? `Add ${title} to the plan` : `Take ${title} out of the plan`, ...why(c.why) };
    default: {
      const card = changeCard(r);
      const said = card.from !== undefined && card.to !== undefined ? `Its ${card.field ?? 'value'} goes from ${card.from} to ${card.to}` : changeLine(r).replace(/^\S+\s+/, '');
      return { line: `Update ${title}`, ...why(said) };
    }
  }
}

/** The changes as rows: a wait on new work goes with the change that makes it, and the order is one row. */
export function startsRows(resolved: readonly Resolved[], block: Block): StartsRow[] {
  const makes = new Set(resolved.map((r) => r.change.id));
  const order = resolved.filter((r) => r.change.do === 'arrange' || (r.change.do === 'link' && r.change.rel === 'waits-on' && !(r.made && makes.has(r.made.change))));
  const ordered = new Set(order);
  const rows = resolved
    .filter((r) => !ordered.has(r) && !(r.change.do === 'link' && r.made && makes.has(r.made.change)))
    .map((r): StartsRow => ({ ids: [r.change.id, ...resolved.filter((x) => x.change.do === 'link' && x.made?.change === r.change.id).map((x) => x.change.id)], ...rowOf(r, block) }));
  if (!order.length) return rows;
  const why = order.flatMap((r) => ('why' in r.change && r.change.why ? [sentence(r.change.why)] : []));
  return [...rows, { ids: order.map((r) => r.change.id), line: 'Put the work in a new order', ...(why.length ? { why: [...new Set(why)].join(' ') } : {}) }];
}

/** How much of the plan still holds: `waits` of it waits for other work, so it is not under way yet. */
export function startsSays(all: number, held: number, waits: number, rows: number): string {
  const n = all - held;
  const now = n - waits;
  const these = rows === 1 ? 'This one' : `These ${SMALL[rows] ?? rows}`;
  const changed = `${these} changed since you picked the day.`;
  if (n <= 0) return changed;
  const of = n === all ? (all === 1 ? 'Its 1 item' : all === 2 ? 'Both items' : `All ${all} items`) : `${n} of ${all} items`;
  const holds = n === 1 ? 'holds' : 'hold';
  const has = (k: number): string => (k === 1 ? 'has' : 'have');
  if (!waits) return `${of} still ${holds} and ${has(n)} started. ${changed}`;
  return now > 0 ? `${of} still ${holds}: ${now} ${has(now)} started, and ${waits} ${waits === 1 ? 'starts' : 'start'} after other work. ${changed}` : `${of} still ${holds} and ${n === 1 ? 'starts' : 'start'} after other work. ${changed}`;
}

/** The card of a check whose plan started by itself; none for any other roadmap change, which keeps the card it has. */
export async function startsCard(ctx: AppContext, p: Principal, body: string): Promise<StartsCard | undefined> {
  const block = blockIn(body);
  if (!block?.refresh) return undefined;
  const plan = await findItem(ctx, p, named(block.refresh.plan)).catch((err: unknown) => {
    if (err instanceof HttpError && err.status < 500) return undefined;
    throw err;
  });
  if (!plan?.item.auto?.ran || plan.item.class !== 'in-progress') return undefined;
  const vis = visibleWhere(await reachOf(ctx, p), 4);
  const [{ resolved }, items] = await Promise.all([
    readChanges(ctx, p, block),
    ctx.dbRead.query<{ key: string; waits: boolean; stuck: string | null }>(
      `select i.key, (i.class = 'not-started' and ${WAITS}) as waits, i.auto -> 'from' ->> 'stuck' as stuck from items i join item_kinds k on k.id = i.kind_id
        where i.org_id = $1 and i.plan_id = $2 and i.key = any($3::text[]) and i.class <> 'parked' and ${vis.sql} order by i.plan_rank collate "C", i.key`,
      [p.orgId, plan.item.id, block.refresh.read.map(named), ...vis.params],
    ),
  ]);
  if (!resolved.length) return undefined;
  const holds = touched(block.changes);
  const held = items.filter((i) => holds.has(i.key));
  const rows = startsRows(resolved, block);
  const stuck = [...new Set(held.flatMap((i) => (i.stuck ? [sentence(i.stuck)] : [])))];
  return {
    ask: `${rows.length} ${rows.length === 1 ? 'change' : 'changes'} to approve before the rest starts`,
    says: startsSays(items.length, held.length, items.filter((i) => i.waits && !holds.has(i.key)).length, rows.length),
    rows,
    until: stuck.length ? stuck.join(' ') : 'this work waits, and so does anything that comes after it.',
  };
}

/** The card's two answers: the ticked changes, or the plan as it was. `declined` is where the second leaves the change. */
export const startsActs = (api: string, declined: string | undefined): Act[] => [
  { label: APPROVE_AND_START, key: 'a', icon: 'check', method: 'POST', api, body: {}, ticks: 'accept', primary: true, result: 'the plan changes, and the rest starts' },
  ...(declined ? [{ label: 'Start without the changes', key: 'd' as const, icon: 'enter' as const, method: 'POST' as const, api, body: { to: declined, note: AS_IT_WAS }, result: 'the rest starts as it was' }] : []),
];
