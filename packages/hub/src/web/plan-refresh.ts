/**
 * A plan's refresh as its page draws it (VAN-3211): an agent reading it
 * now, with how many of its items it has opened, or the changes it
 * proposes, each kind of change one row with a box: what is done, what to
 * take out, what to add, what is one piece of work, and the order. The
 * rows are the open proposal's changes, read against the plan as it
 * stands, so any agent that writes such a proposal gets the same card.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { findItem } from '../tracking/access.ts';
import { blockIn, changeLine, readChanges, type Resolved } from '../tracking/proposal.ts';
import { openRefresh } from '../tracking/plan-refresh.ts';
import { bodyOf } from '../tracking/read.ts';
import { readingsOf } from '../sprout/plan-refresh.ts';
import { readSoFar } from '../sprout/read-so-far.ts';
import { SPROUT_PAGE } from '../sprout/contract.ts';
import { workspaceSlug } from '../text/links.ts';
import { itemUrl } from './work-views.ts';

/** One item a row names: its key and title as one link, and why. */
export interface RefreshItem {
  readonly key: string;
  readonly title: string;
  readonly href: string;
  readonly why?: string;
}

/** One row of the changes: what kind they are, the changes it ticks, what it says, and what it names. */
export interface RefreshRow {
  readonly verb: 'Mark' | 'Drop' | 'Take out' | 'Add' | 'Merge' | 'Split' | 'Order' | 'Change';
  readonly ids: readonly string[];
  readonly line: string;
  readonly items: readonly RefreshItem[];
  /** Why, once for the whole row. */
  readonly why?: string;
}

export type PlanRefresh =
  /** An agent reads it now. `yours`: the reader may stop it and open it. */
  | { readonly state: 'reading'; readonly read: number; readonly of: number; readonly open: string; readonly yours: boolean }
  /** It asked its person something, or it stopped before it answered. */
  | { readonly state: 'asks' | 'stopped'; readonly open: string; readonly yours: boolean }
  | {
      readonly state: 'ready';
      readonly key: string;
      readonly href: string;
      readonly read: number;
      /** How many of what it read it leaves as they are. */
      readonly still: number;
      readonly rows: readonly RefreshRow[];
    };

const s = (n: number): string => (n === 1 ? '1 item' : `${n} items`);

/** The changes as rows, in the order a person weighs them: done, out, in, one piece of work, then the order. */
export function refreshRows(changes: readonly Resolved[], hrefs: ReadonlyMap<string, string>): RefreshRow[] {
  const item = (r: Resolved, why?: string): RefreshItem => ({ key: r.target!.item.key, title: r.target!.item.title, href: hrefs.get(r.target!.item.workspaceId) ? itemUrl(hrefs.get(r.target!.item.workspaceId)!, r.target!.item.key) : '#', ...(why ? { why } : {}) });
  const rows: RefreshRow[] = [];
  const group = (verb: RefreshRow['verb'], of: readonly Resolved[], words: (n: number) => string, why: (r: Resolved) => string | undefined): void => {
    if (of.length) rows.push({ verb, ids: of.map((r) => r.change.id), line: words(of.length), items: of.map((r) => item(r, why(r))) });
  };
  const note = (r: Resolved): string | undefined => {
    const c = r.change;
    return c.do === 'report' || c.do === 'drop' || c.do === 'merge' || c.do === 'split' ? c.note : c.do === 'plan' ? c.why : undefined;
  };
  const left = new Set(changes);
  const take = (test: (r: Resolved) => boolean): Resolved[] => {
    const out = [...left].filter(test);
    for (const r of out) left.delete(r);
    return out;
  };
  group('Mark', take((r) => r.change.do === 'report'), (n) => `${s(n)} done`, note);
  group('Drop', take((r) => r.change.do === 'drop'), (n) => `${s(n)}, closed as not needed`, note);
  group('Take out', take((r) => r.change.do === 'plan' && !r.planning?.to), (n) => `${s(n)}, back to the backlog`, note);
  group('Add', take((r) => r.change.do === 'plan'), s, note);
  const merges = take((r) => r.change.do === 'merge');
  for (const into of new Set(merges.map((r) => (r.change.do === 'merge' ? r.change.into.trim().toUpperCase() : '')))) {
    const of = merges.filter((r) => r.change.do === 'merge' && r.change.into.trim().toUpperCase() === into);
    const kept = of[0]!.reshape!.also.find((a) => a.f.item.key === into)?.f.item;
    rows.push({ verb: 'Merge', ids: of.map((r) => r.change.id), line: `${s(of.length + 1)} with one cause, into ${into}${kept ? ` (${kept.title})` : ''}`, items: of.map((r) => item(r, note(r))) });
  }
  group('Split', take((r) => r.change.do === 'split'), s, note);
  const waits = take((r) => r.change.do === 'link' && r.change.rel === 'waits-on');
  const order = take((r) => r.change.do === 'arrange');
  if (order.length || waits.length) {
    const placed = order.reduce((n, r) => n + (r.change.do === 'arrange' ? r.change.items.length : 0), 0);
    const now = waits.filter((r) => r.change.do === 'link' && !r.change.remove).length;
    const free = waits.length - now;
    const says = [...(placed ? [s(placed)] : []), ...(now ? [`${placed ? now : s(now)} now ${now === 1 ? 'waits' : 'wait'} on another`] : []), ...(free ? [`${placed || now ? free : s(free)} no longer ${free === 1 ? 'waits' : 'wait'}`] : [])];
    const why = [...order.flatMap((r) => (r.change.do === 'arrange' && r.change.why ? [r.change.why] : [])), ...waits.flatMap((r) => (r.change.do === 'link' && r.change.why ? [`${r.target!.item.key}: ${r.change.why}`] : []))].join(' ');
    rows.push({ verb: 'Order', ids: [...order, ...waits].map((r) => r.change.id), line: says.join(', and '), items: [], ...(why ? { why } : {}) });
  }
  // Any other change is said as the proposal's own page says it.
  for (const r of left) rows.push({ verb: 'Change', ids: [r.change.id], line: changeLine(r).replace(/^\S+\s+/, ''), items: [] });
  return rows;
}

/** The refresh of a plan as its reader sees it; none when nobody had it read since it was last checked. */
export async function planRefresh(ctx: AppContext, p: Principal, plan: { readonly id: string; readonly key: string }, open: readonly string[]): Promise<PlanRefresh | undefined> {
  const [reading, found] = await Promise.all([readingsOf(ctx.db, p.orgId, [plan.id]).then((m) => m.get(plan.id)), openRefresh(ctx.db, p.orgId, plan.key)]);
  const at = reading && { open: `${SPROUT_PAGE}/${reading.id}`, yours: reading.userId === p.userId };
  if (at && reading.state === 'working') return { state: 'reading', read: await readSoFar(ctx.db, reading, open), of: open.length, ...at };
  if (at && reading.state === 'waiting') return { state: 'asks', ...at };
  const proposal =
    found &&
    (await findItem(ctx, p, found.key).catch((err: unknown) => {
      if (err instanceof HttpError && err.status < 500) return undefined;
      throw err;
    }));
  const block = proposal && blockIn(await bodyOf(ctx, proposal.item));
  if (!proposal || !block?.refresh) return at ? { state: 'stopped', ...at } : undefined;
  const { resolved } = await readChanges(ctx, p, block);
  if (!resolved.length) return at ? { state: 'stopped', ...at } : undefined;
  const spaces = [...new Set([proposal.item.workspaceId, ...resolved.flatMap((r) => (r.target ? [r.target.item.workspaceId] : []))])];
  const hrefs = new Map(await Promise.all(spaces.map(async (id) => [id, await workspaceSlug(ctx, id)] as const)));
  const gone = new Set(resolved.flatMap((r) => (['report', 'drop', 'merge'].includes(r.change.do) || (r.change.do === 'plan' && !r.planning?.to) ? [r.target!.item.key] : [])));
  return { state: 'ready', key: proposal.item.key, href: itemUrl(hrefs.get(proposal.item.workspaceId)!, proposal.item.key), read: block.refresh.read.length, still: open.filter((k) => !gone.has(k)).length, rows: refreshRows(resolved, hrefs) };
}
