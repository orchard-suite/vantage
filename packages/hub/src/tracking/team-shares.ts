/**
 * The shares a write gives the teams on a parent, checked, and what each
 * team spent beside its share (VAN-3050): the agent time of every run on
 * the item and all below it, read from the runs' own events. A run counts
 * for the team that owned the work when it ended, so work that changes
 * hands later leaves each team what it did.
 */
import { hoursText } from '@vantage/layout';
import type { AppContext } from '../context.ts';
import type { TeamOutlook } from '../forecast/read.ts';
import { ownersOf, type Owners } from '../scopes/owning.ts';
import { badRequest } from '../http.ts';
import type { Db } from '../db/db.ts';
import type { KindDef } from './kinds.ts';
import { checkScope } from './owner.ts';
import type { Shares } from './shares.ts';
import type { ItemState } from './state.ts';

const FORM = 'shares is a map of a team\'s scope to its percent of the work: shares: {payments: 40, platform: 60}';
const FULL = 100;

/** The shares a write gives, checked: each a scope of the tree and a whole percent, together at most the whole. */
export async function checkShares(db: Db, orgId: string, def: Pick<KindDef, 'partIds'>, kind: string, given: unknown): Promise<Shares> {
  if (typeof given !== 'object' || given === null || Array.isArray(given)) throw badRequest(FORM);
  const rows = Object.entries(given as Record<string, unknown>);
  if (rows.length && !def.partIds?.length) throw badRequest(`a ${kind} item has no parts, so no team takes a share of it; put shares on the item it is part of`);
  const out: Record<string, number> = {};
  for (const [name, v] of rows) {
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > FULL) throw badRequest(`${name}'s share is a whole percent from 1 to ${FULL}; leave a team out to give it none. ${FORM}`);
    const scope = await checkScope(db, orgId, name);
    if (scope in out) throw badRequest(`${name} is named twice in shares`);
    out[scope] = v;
  }
  const sum = Object.values(out).reduce((t, n) => t + n, 0);
  if (sum > FULL) throw badRequest(`the shares add up to ${sum} percent; together they are at most ${FULL}`);
  return out;
}

/** One team on a parent. */
export interface TeamRow {
  readonly scope: string;
  readonly name: string;
  /** The percent of the work it was given. */
  readonly share?: number;
  /** The agent hours it spent, and the percent they are of all spent. */
  readonly hours: number;
  readonly spent?: number;
  /** How many open parts it has, and what their forecast rests on. */
  readonly parts?: number;
  readonly pace?: string;
}

/** Agent seconds spent on an item and all below it, by the scope that owned each piece when its run ended. */
async function secondsBy(ctx: AppContext, item: Pick<ItemState, 'id' | 'orgId'>, owners: Owners): Promise<Map<string, number>> {
  const rows = await ctx.dbRead.query<{ workspace_id: string; scope: string | null; team: string | null; seconds: number }>(
    `with recursive t(id) as (select $1::text union select c.id from items c join t on c.parent_id = t.id)
     select i.workspace_id, s.scope, o.team, sum((e.data -> 'run' ->> 'seconds')::float8) as seconds
       from t join items i on i.id = t.id
       join item_events e on e.item_id = i.id and e.type = 'ran' and e.data -> 'run' ? 'seconds'
       left join lateral (select x.data ->> 'scope' as scope from item_events x where x.item_id = i.id and x.type in ('created', 'scoped') and x.position < e.position order by x.position desc limit 1) s on true
       left join lateral (select case when x.data -> 'owner' ->> 'kind' = 'team' then x.data -> 'owner' ->> 'id' end as team from item_events x where x.item_id = i.id and x.type in ('created', 'assigned') and x.position < e.position order by x.position desc limit 1) o on true
      where i.org_id = $2
      group by 1, 2, 3`,
    [item.id, item.orgId],
  );
  const out = new Map<string, number>();
  for (const r of rows) {
    const scope = owners.of({ scope: r.scope, workspaceId: r.workspace_id, team: r.team })?.id;
    if (scope) out.set(scope, (out.get(scope) ?? 0) + Number(r.seconds));
  }
  return out;
}

/** Each team on a parent, the largest share first: what it was given, what it spent, and its pace. None when one team does it all and no share was set. */
export async function teamsOn(ctx: AppContext, item: ItemState, outlook: readonly TeamOutlook[]): Promise<readonly TeamRow[] | undefined> {
  const given = Object.keys(item.shares);
  const owners = await ownersOf(ctx.dbRead, item.orgId);
  const seconds = await secondsBy(ctx, item, owners);
  const scopes = new Set([...given, ...outlook.map((t) => t.scope), ...seconds.keys()]);
  if (scopes.size < 2 && !given.length) return undefined;
  const all = [...seconds.values()].reduce((t, n) => t + n, 0);
  const rows = [...scopes].map((scope): TeamRow => {
    const share = item.shares[scope];
    const mine = seconds.get(scope) ?? 0;
    const open = outlook.find((t) => t.scope === scope);
    return { scope, name: owners.byId.get(scope)?.name ?? scope, ...(share !== undefined ? { share } : {}), hours: mine / 3600, ...(all > 0 ? { spent: Math.round((mine / all) * 100) } : {}), ...(open ? { parts: open.parts, pace: open.pace } : {}) };
  });
  return rows.sort((a, b) => (b.share ?? 0) - (a.share ?? 0) || b.hours - a.hours || (b.parts ?? 0) - (a.parts ?? 0) || a.name.localeCompare(b.name));
}

/** What the teams spent, as an item's text says it: each team's hours and percent, beside the share it was given. */
export const spentLines = (rows: readonly TeamRow[]): string[] =>
  rows.map((r) => `${r.name}: ${r.spent !== undefined ? `${r.spent}%, ${hoursText(r.hours)} h` : 'nothing yet'}${r.share !== undefined ? `, of a ${r.share}% share` : ', with no share set'}`);
