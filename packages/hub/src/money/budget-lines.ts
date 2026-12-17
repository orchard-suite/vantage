/**
 * Initiative budgets in the `budgets` text (VAN-0007, VAN-5002): one line an
 * initiative, `- initiative PLAN-4: 40000 USD` (`- outcome`, its older word, still reads), with what was spent read past.
 * A reader sees the lines of the initiatives they may see in workspaces where
 * they read numbers about people (VAN-3094); they set one where they also
 * write the initiative's workspace. A line left out is lifted.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest, forbidden, HttpError } from '../http.ts';
import { findItem, reachOf, requireAuthor, visibleWhere } from '../tracking/access.ts';
import { budgetOf, moneyOf, moneyText, putOutcomeBudget, readsMoney, takesBudget, type Money } from './outcome.ts';

/** The start of an initiative's line; the rest is checked when it is written. */
export const INITIATIVE_START = /^- (?:initiative|outcome) /;
const OUTCOME_LINE = /^- (?:initiative|outcome) ([A-Z][A-Z0-9]{1,11}-\d{1,9}): (\d+(?:\.\d+)?) ([A-Z]{3})\s*(?:;.*)?$/;

interface Held {
  readonly id: string;
  readonly key: string;
  readonly money: Money;
  /** The caller may set it. */
  readonly sets: boolean;
}

/** The initiative budgets the caller may read. */
async function held(ctx: AppContext, p: Principal): Promise<Held[]> {
  const reach = await reachOf(ctx, p);
  const vis = visibleWhere(reach, 2);
  const rows = await ctx.db.query<{ id: string; key: string; workspace_id: string; amount: string; currency: string }>(
    `select i.id, i.key, i.workspace_id, b.amount::text, b.currency from outcome_budgets b join items i on i.id = b.item_id where b.org_id = $1 and ${vis.sql} order by i.key`,
    [p.orgId, ...vis.params],
  );
  const out: Held[] = [];
  for (const r of rows) {
    if (!(await readsMoney(ctx.db, p, r.workspace_id))) continue;
    out.push({ id: r.id, key: r.key, money: { amount: Number(r.amount), currency: r.currency }, sets: reach.roles.get(r.workspace_id) === 'author' });
  }
  return out;
}

/** One line for each initiative budget the caller may read, with what was spent and the forecast. */
export async function outcomeLines(ctx: AppContext, p: Principal): Promise<string[]> {
  const out: string[] = [];
  for (const h of await held(ctx, p)) {
    const f = await findItem(ctx, p, h.key);
    const v = await moneyOf(ctx, p, f.item, f.kind.definition);
    const cap = v ? budgetOf(v) : null;
    const spent = v ? `; ${moneyText(v.spent, v.currency)} is spent${v.finish ? `, ${moneyText(v.finish.spent, v.currency)} forecast by ${v.finish.day}` : ''}${v.over && cap !== null ? ', past its budget' : ''}` : '';
    out.push(`- initiative ${h.key}: ${moneyText(h.money.amount, h.money.currency)}${spent}`);
  }
  return out;
}

/** Sets the initiative budgets the lines name and lifts the ones the caller may set that they leave out. Answers how many were set and lifted. */
export async function writeOutcomeLines(ctx: AppContext, p: Principal, lines: readonly string[]): Promise<{ set: number; lifted: number }> {
  const want = new Map<string, { id: string; money: Money }>();
  for (const raw of lines) {
    const m = OUTCOME_LINE.exec(raw);
    if (!m) throw badRequest(`${raw} is not an initiative budget line; write - initiative PLAN-4: 40000 USD`);
    const f = await findItem(ctx, p, m[1]!);
    if (!takesBudget(f.kind.definition)) throw badRequest(`${f.item.key} is a ${f.kind.name} item; a budget goes on an initiative, an item of a kind built on roadmap-item`);
    if (want.has(f.item.id)) throw badRequest(`${raw}: one budget an initiative`);
    want.set(f.item.id, { id: f.item.id, money: { amount: Number(m[2]), currency: m[3]! } });
  }
  const had = await held(ctx, p);
  const sets = [...want.values()].filter((w) => {
    const h = had.find((x) => x.id === w.id);
    return !h || h.money.amount !== w.money.amount || h.money.currency !== w.money.currency;
  });
  const lifts = had.filter((h) => h.sets && !want.has(h.id));
  for (const s of sets) {
    const key = (await ctx.db.query<{ key: string }>('select key from items where id = $1', [s.id]))[0]?.key ?? s.id;
    const f = await findItem(ctx, p, key);
    try {
      requireAuthor(f);
    } catch (err) {
      if (err instanceof HttpError) throw forbidden(`an initiative's budget is set by a person who writes its space; ${key}: ${err.message}`);
      throw err;
    }
    if (!(await readsMoney(ctx.db, p, f.item.workspaceId))) throw forbidden(`${key}'s budget is set by a person who may read numbers about people in its space (VAN-3094): a Platform admin or reader, or a holder of an analytics grant there`);
  }
  await ctx.db.transaction(async (tx) => {
    for (const s of sets) await putOutcomeBudget(tx, p.orgId, s.id, s.money, p.userId);
    for (const l of lifts) await putOutcomeBudget(tx, p.orgId, l.id, null, p.userId);
  });
  return { set: sets.length, lifted: lifts.length };
}
