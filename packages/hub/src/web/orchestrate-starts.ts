/**
 * Where to start, for Orchestrate's Work, Map, and New plan (VAN-3180):
 * each epic in the order they start in (tracking/start-order.ts), and how
 * much of each place's work names what it waits on. Read over every open
 * item in view, so a page that sends only its first rows says the same.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { reachOf, visibleWhere } from '../tracking/access.ts';
import { builderTakes } from '../tracking/go.ts';
import { rootOf, type KindRow } from '../tracking/kinds.ts';
import { inLineup } from '../tracking/next.ts';
import type { OutlineRow } from '../tracking/open-rows.ts';
import { beyond, goingAt, unknownWaits } from '../tracking/start-beyond.ts';
import { startOrder, type OrderPart } from '../tracking/start-order.ts';
import type { CountedRow, OrchestrateWork } from './orchestrate-work-model.ts';

export interface StartsAsk {
  /** Every open item read. */
  readonly items: readonly OutlineRow[];
  /** The ones with no open part, each as it is counted. */
  readonly counted: readonly { readonly i: OutlineRow; readonly row: CountedRow; readonly starting: unknown }[];
  /** The epics in view, by key. */
  readonly tops: ReadonlyMap<string, { readonly i: OutlineRow }>;
  readonly kinds: ReadonlyMap<string, KindRow>;
  /** Everything a person started, by id. */
  readonly gos: ReadonlySet<string>;
}

/** Which of these items the reader may see. */
async function seen(ctx: AppContext, p: Principal, keys: readonly string[]): Promise<ReadonlySet<string>> {
  if (!keys.length) return new Set();
  const vis = visibleWhere(await reachOf(ctx, p), 3);
  return new Set((await ctx.dbRead.query<{ key: string }>(`select i.key from items i where i.org_id = $1 and i.key = any($2::text[]) and ${vis.sql}`, [p.orgId, [...keys], ...vis.params])).map((r) => r.key));
}

/** The order the epics in view start in, and how much work in each place says what it waits on. */
export async function startsIn(ctx: AppContext, p: Principal, { items, counted, tops, kinds, gos }: StartsAsk): Promise<Pick<OrchestrateWork, 'starts' | 'said'>> {
  const byId = new Map(items.map((i) => [i.id, i]));
  const carried = goingAt(gos, byId);
  const work = counted.filter(({ i, row }) => row.state !== 'aside' && builderTakes(rootOf(kinds.get(i.kind_id)?.definition ?? {})));
  const parts = work.map(({ i, row, starting }): OrderPart => {
    const waits = row.waits ?? [];
    const moving = i.held || !!i.claim_run || !!starting || carried(i.id);
    return { key: i.key, ...(row.epic ? { epic: row.epic } : {}), waits, moving, free: row.state === 'ready' && !waits.length };
  });
  const said: Record<string, { parts: number; alone: number }> = {};
  for (const { row } of work) {
    const at = (said[row.lane!] ??= { parts: 0, alone: 0 });
    at.parts++;
    if (!row.waits?.length) at.alone++;
  }
  if (!tops.size) return { said };
  const under = new Map<string, string[]>();
  for (const { i } of work) for (let at = i.parent_id ? byId.get(i.parent_id) : undefined; at; at = at.parent_id ? byId.get(at.parent_id) : undefined) (under.get(at.key) ?? under.set(at.key, []).get(at.key)!).push(i.key);
  const lined = await inLineup(ctx.dbRead, p.orgId, [...tops.values()].map((t) => t.i.id));
  const epics = lined.map((key) => ({ key, waits: tops.get(key)?.i.waits ?? [] }));
  const held = new Set(parts.map((x) => x.key));
  const far = (await beyond(ctx.dbRead, p.orgId, unknownWaits(parts, under, epics.flatMap((e) => e.waits)))).filter((x) => !held.has(x.key));
  const order = startOrder([...parts, ...far], epics, under);
  // Work in a space the reader may not see still holds an epic back, and is not named.
  const outside = order.flatMap((e) => e.needs.flatMap((n) => (n.epic ? [] : n.parts)));
  const named = await seen(ctx, p, [...new Set(outside)]);
  return { said, starts: order.map((e) => ({ ...e, needs: e.needs.map((n) => (n.epic || n.parts.every((k) => named.has(k)) ? n : { parts: [] })) })) };
}
