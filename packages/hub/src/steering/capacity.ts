/**
 * What each owner can carry against what it holds now (VAN-3050). An owner
 * is a scope, a team or a program, and it states its committed hours a week
 * in its own steering (`hours`). It holds the open work of its tree, and
 * the work its own team owns elsewhere, that is in a running plan and has
 * no parts of its own: a parent's size is its parts' (VAN-3174). Work that
 * waits only on proof or on an approval is finished, and holds no hours.
 *
 * An item's hours are the measured agent time of its size, as a plan's fit
 * reads them (plan-fit.ts). An item with no size, or a size not measured
 * yet, adds none and is counted apart, so a total is never a guess. Only
 * the items the reader may see are read. With no scope stating hours,
 * nothing is read.
 */
import type { OwnerHours } from '@vantage/layout';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { once } from '../load/loader.ts';
import { scopeRows } from '../scopes/repo.ts';
import { kinds as heldKinds, type Kinds } from '../shared/facts.ts';
import { visibleWhere, reachOf } from '../tracking/access.ts';
import { horizonSql } from '../tracking/item-facts.ts';
import { teamsNamed } from '../tracking/owner.ts';
import { hoursText, needsOf } from '../tracking/plan-fit.ts';
import { scopeSet, topsOf } from '../tracking/scope-set.ts';
import { waitsOnPerson, waitsOnProof } from '../tracking/worked.ts';
import { entriesOf } from './rules.ts';

/** Whose now is asked about: the work of some kinds, or of one space. */
export type NowOf = { readonly kinds: readonly string[] } | { readonly space: string };

/** Open now work that is alike to every owner: one kind, state, size, place, and team. */
interface HeldRow {
  readonly kind_id: string;
  readonly state: string;
  readonly size: string | null;
  readonly scope: string | null;
  readonly workspace_id: string;
  readonly team: string | null;
  /** It has parts, so its hours are theirs. */
  readonly split: boolean;
  readonly n: number;
}

/** Every open item in now the reader may see, alike ones counted together. */
async function heldNow(ctx: AppContext, p: Principal): Promise<readonly HeldRow[]> {
  const vis = visibleWhere(await reachOf(ctx, p), 2);
  return once(`capacity held\n${p.userId}`, ['items', 'item_rows', 'item_kinds', 'grants'], () =>
    ctx.dbRead.query<HeldRow>(
      `select i.kind_id, i.state, nullif(i.labels ->> 'size', '') as size, i.scope, i.workspace_id, case when i.owner_kind = 'team' then i.owner_id end as team,
              exists (select 1 from items c where c.parent_id = i.id) as split, count(*)::int as n
         from items i where i.org_id = $1 and i.class in ('not-started', 'in-progress') and ${vis.sql} and ${horizonSql('i')} = 'now'
        group by 1, 2, 3, 4, 5, 6, 7`,
      [p.orgId, ...vis.params],
    ),
  );
}

/** Whether a lane has finished an open item: it waits only on its proof or an approval, and holds no hours. */
export const laneDone = (held: Kinds, r: { readonly kind_id: string; readonly state: string }): boolean => {
  const def = held.byId.get(r.kind_id)?.definition;
  return def !== undefined && (waitsOnProof(def, r.state) || waitsOnPerson(def, r.state));
};

/** Each owner with stated hours that holds work in this now, the furthest over first; empty when no scope states hours. */
export async function capacityOf(ctx: AppContext, p: Principal, of: NowOf): Promise<OwnerHours[]> {
  const stated = [...(await entriesOf(ctx.dbRead, p.orgId)).values()].filter((s) => s.rules.hours !== undefined);
  if (!stated.length) return [];
  const [scopes, set, rows, held] = await Promise.all([scopeRows(ctx.dbRead, p.orgId), scopeSet(ctx.dbRead, p.orgId, stated.map((s) => s.scope)), heldNow(ctx, p), heldKinds(ctx.dbRead, p.orgId)]);
  const byId = new Map(scopes.map((s) => [s.id, s]));
  // A team scope's own team may own work that sits in another scope.
  const ownersOf = new Map<string, string[]>();
  for (const s of stated)
    if (byId.get(s.scope)?.kind === 'team') for (const t of await teamsNamed(ctx.dbRead, p.orgId, s.scope.split(':')[1] ?? s.scope)) ownersOf.set(t, [...(ownersOf.get(t) ?? []), s.scope]);
  const drawn = (r: HeldRow): boolean => ('space' in of ? r.workspace_id === of.space : of.kinds.includes(r.kind_id));
  const needs = await needsOf(ctx, p, rows.map((r) => ({ kindId: r.kind_id, root: null, size: r.size, ownerUser: null })));
  const sums = new Map<string, { need: number; unsized: number; unmeasured: number; here: boolean }>();
  rows.forEach((r, i) => {
    const need = needs[i];
    for (const top of new Set([...topsOf(set, r.scope, r.workspace_id), ...(r.team ? (ownersOf.get(r.team) ?? []) : [])])) {
      const s = sums.get(top) ?? { need: 0, unsized: 0, unmeasured: 0, here: false };
      sums.set(top, s);
      if (drawn(r)) s.here = true;
      if (r.split || laneDone(held, r)) continue;
      if (need === null) s.unsized += r.n;
      else if (need === undefined) s.unmeasured += r.n;
      else s.need += need * r.n;
    }
  });
  return stated
    .flatMap((s) => {
      const sum = sums.get(s.scope);
      if (!sum?.here || !byId.has(s.scope)) return [];
      return [ownerHours(byId.get(s.scope)!, s.rules.hours!, sum)];
    })
    .sort((a, b) => b.over - a.over || a.name.localeCompare(b.name));
}

/** One owner's hours, to the half hour a person reads, with its words: the page and the text form say the same. */
export function ownerHours(scope: { readonly id: string; readonly name: string }, hours: number, sum: { readonly need: number; readonly unsized: number; readonly unmeasured: number }): OwnerHours {
  const need = Math.round(sum.need * 2) / 2;
  const over = Math.max(0, need - hours);
  const apart = [sum.unsized ? `${sum.unsized} not sized` : '', sum.unmeasured ? `${sum.unmeasured} not measured yet` : ''].filter(Boolean).join(', ');
  const words = `${hoursText(need)} of ${hoursText(hours)} hours a week${over ? `, over by ${hoursText(over)} h` : ''}${apart ? ` (${apart})` : ''}`;
  return { scope: scope.id, name: scope.name, hours, need, over, unsized: sum.unsized, unmeasured: sum.unmeasured, words };
}
