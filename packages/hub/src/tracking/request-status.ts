/**
 * One ask, one status (VAN-3211). A request keeps its asker's words, and
 * once it waits on the work it became, or joined, it has no status of its
 * own: it reads that work's stage. The work, in turn, names everyone who
 * asked for it, so many asks on one piece of work show as many people.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { reachOf, visibleWhere } from './access.ts';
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
export async function askedFor(ctx: AppContext, p: Principal, item: Pick<ItemState, 'id' | 'links'>): Promise<string[]> {
  const from = item.links.filter((l) => l.rel === 'came-from').map((l) => l.target);
  const vis = visibleWhere(await reachOf(ctx, p), 4);
  const rows = await ctx.dbRead.query<{ asker: string }>(
    `select i.asker_id as asker from items i join item_kinds k on k.id = i.kind_id
      where i.org_id = $1 and k.root = 'request' and i.asker_id is not null and i.class <> 'parked'
        and (i.id = any($3::text[]) or exists (select 1 from item_links l where l.item_id = i.id and l.rel = 'proof' and l.target = $2)) and ${vis.sql}
      group by i.asker_id order by min(i.created_at)`,
    [p.orgId, item.id, from, ...vis.params],
  );
  const names = await people(ctx, rows.map((r) => r.asker));
  return rows.map((r) => names.get(r.asker) ?? 'a person');
}
