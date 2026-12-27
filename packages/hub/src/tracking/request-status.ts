/**
 * One ask, one status (VAN-3211). A request keeps its asker's words, and
 * once it waits on the work it became, or joined, it has no status of its
 * own: it reads that work's stage. The work, in turn, names everyone who
 * asked for it, so many asks on one piece of work show as many people.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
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

/**
 * Who asked for a piece of work: the askers of each request it is the work
 * of, by the request's proof or by the work coming from it, first asked
 * first. A request the reader may not see names nobody, and a request
 * withdrawn or declined no longer asks.
 */
export async function askedFor(ctx: AppContext, p: Principal, item: ItemState): Promise<string[]> {
  const from = new Set(item.links.filter((l) => l.rel === 'came-from').map((l) => l.target));
  const near = await neighboursOf(ctx, p, item);
  const asking = new Map<string, Date>();
  for (const n of [...[...near.out.values()].filter((o) => from.has(o.id)), ...near.into.filter((i) => i.rel === 'proof')]) {
    if (!shown(n) || n.root !== 'request' || !n.asker_id || n.class === 'parked') continue;
    const first = asking.get(n.asker_id);
    if (!first || n.created_at < first) asking.set(n.asker_id, n.created_at);
  }
  const askers = [...asking].sort((a, b) => a[1].getTime() - b[1].getTime()).map(([id]) => id);
  const names = await people(ctx, askers);
  return askers.map((id) => names.get(id) ?? 'a person');
}
