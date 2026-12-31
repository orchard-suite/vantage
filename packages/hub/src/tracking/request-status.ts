/**
 * One ask, one status (VAN-3211). A request keeps its asker's words, and
 * once it waits on the work it became, or joined, it has no status of its
 * own: it reads that work's stage. The work, in turn, names everyone who
 * asked for it, so many asks on one piece of work show as many people.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { lanesOf } from './asker-read.ts';
import { askersOf } from './asker-shape.ts';
import { neighboursOf, shown } from './neighbours.ts';
import { people } from './item-turn.ts';
import type { KindDef } from './kinds.ts';
import { waitsOnWork } from './request-work.ts';
import { isRequest } from './risk.ts';
import type { ItemState } from './state.ts';
import { workBehind, type WorkStage } from './work-behind.ts';

/** A request's stage while it waits on its work; none for any other item, or for a request whose work was all dropped. */
export async function requestStage(ctx: AppContext, p: Principal, def: KindDef, item: Pick<ItemState, 'key' | 'state'>): Promise<Exclude<WorkStage, 'dropped'> | undefined> {
  if (!isRequest(def) || !waitsOnWork(def, item.state)) return undefined;
  const stage = (await workBehind(ctx, p, [item.key])).get(item.key)?.stage;
  return stage && stage !== 'dropped' ? stage : undefined;
}

/** Who asked for a piece of work, as one reader reads it. */
export interface AskedWork {
  /** The people who asked on a request the reader may see, first asked first. */
  readonly who: readonly string[];
  /** Those people counted by the lane each is in, the largest first. */
  readonly lanes: readonly { readonly name: string; readonly count: number }[];
  /** How many more asked, on requests the reader may not see. */
  readonly more: number;
}

/**
 * Who asked for a piece of work: the askers of each request it is the work
 * of, by the request's proof or by the work coming from it, first asked
 * first, each person once and in the lane of the space they asked in. A
 * request the reader may not see names nobody, and a request withdrawn or
 * declined no longer asks.
 */
export async function askedFor(ctx: AppContext, p: Principal, item: ItemState): Promise<AskedWork | undefined> {
  const from = new Set(item.links.filter((l) => l.rel === 'came-from').map((l) => l.target));
  const near = await neighboursOf(ctx, p, item);
  const requests = [...[...near.out.values()].filter((o) => from.has(o.id)), ...near.into.filter((i) => i.rel === 'proof')]
    .filter((n) => !n.discarded && n.root === 'request' && n.class !== 'parked')
    .sort((a, b) => a.created_at.getTime() - b.created_at.getTime());
  const asking = new Map<string, string>();
  const unseen = new Set<string>();
  for (const n of requests) {
    for (const person of askersOf({ askerId: n.asker_id, askers: n.askers }).filter((a) => !a.startsWith('app:'))) {
      if (!shown(n)) unseen.add(person);
      else if (!asking.has(person)) asking.set(person, n.workspace_id);
    }
  }
  const more = [...unseen].filter((u) => !asking.has(u)).length;
  if (!asking.size && !more) return undefined;
  const askers = [...asking.keys()];
  const [names, lanes] = await Promise.all([people(ctx, askers), lanesOf(ctx.dbRead, askers.map((person) => ({ person, workspaceId: asking.get(person)! })))]);
  const counts = new Map<string, number>();
  for (const l of lanes) if (l) counts.set(l, (counts.get(l) ?? 0) + 1);
  return { who: askers.map((id) => names.get(id) ?? 'a person'), lanes: [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count), more };
}

/** The askers of a piece of work counted by lane, in one line: 3 Customers, 1 Team. */
export const askedLanes = (a: AskedWork): string => [...a.lanes.map((l) => `${l.count} ${l.name}`), ...(a.more ? [`${a.more} on requests you cannot open`] : [])].join(', ');
