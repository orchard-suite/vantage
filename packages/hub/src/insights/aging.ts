/**
 * Open work older than its pace (VAN-3055). An item under way ages from the
 * first time it entered an in-progress state, the start of its cycle time.
 * It is held against the 85th percentile of the cycle times its scope's
 * items of its kind took to finish. Work with parts is held against
 * finished work with parts, since it takes as long as its parts do, and a
 * single piece against single pieces. Work that waits only on its proof is
 * finished work, and is left out (VAN-3058).
 */
import type { Db } from '../db/db.ts';
import { dayOf } from '../day.ts';
import { addDays } from '../tracking/due.ts';
import { inService } from '../in-service.ts';
import { NOT_WORK } from '../forecast/not-work.ts';
import { cycleOf, FLOW_WINDOW_DAYS, percentile } from '../forecast/flow.ts';
import { flowLogs } from '../forecast/plan.ts';
import { placeSql } from '../tracking/item-facts.ts';
import { waitsOnProof } from '../tracking/worked.ts';
import type { KindDef } from '../tracking/kinds.ts';

/** How many finished items a pace needs before open work is held against it. */
export const AGING_MIN = 10;
const DAY = 86_400_000;

/** The open work of one scope and kind that is older than most of its finished work. */
export interface AgingWork {
  readonly scope: string | null;
  readonly kind: string;
  /** The kind's name, as a person reads it. */
  readonly name: string;
  /** Whether this is the work with parts, or the single pieces. */
  readonly parts: boolean;
  /** The 85th percentile of the finished cycle times, in whole days, rounded up. */
  readonly days: number;
  /** The oldest first. */
  readonly items: readonly { readonly key: string; readonly began: string; readonly passed: string }[];
}

const PARTS = "exists (select 1 from items c where c.parent_id = i.id and c.class <> 'parked')";

export async function agingWork(db: Db, orgId: string, now = new Date()): Promise<AgingWork[]> {
  const open = await db.query<{ key: string; state: string; began: Date; scope: string | null; kind: string; parts: boolean; address: string; name: string }>(
    `select i.key, i.state, b.at as began, ${placeSql()} as scope, i.kind_id as kind, ${PARTS} as parts, k.address, k.name
       from items i join item_kinds k on k.id = i.kind_id
       cross join lateral (select min(e.at) as at from item_events e where e.item_id = i.id and e.type in ('created', 'moved') and e.data ->> 'class' = 'in-progress') b
      where i.org_id = $1 and i.class = 'in-progress' and coalesce(k.root, '') <> all($2::text[]) and ${inService('i.workspace_id')} and b.at < $3
      order by b.at, i.key`,
    [orgId, [...NOT_WORK], new Date(now.getTime() - DAY)],
  );
  if (!open.length) return [];
  const defs = new Map((await db.query<{ id: string; definition: KindDef }>('select id, definition from item_kinds where id = any($1::text[])', [[...new Set(open.map((o) => o.kind))]])).map((k) => [k.id, k.definition]));
  const logs = (await flowLogs(db, orgId, now)).filter((l) => open.some((o) => o.address === l.kind));
  const places = new Map((await db.query<{ id: string; scope: string | null; parts: boolean }>(`select i.id, ${placeSql()} as scope, ${PARTS} as parts from items i where i.id = any($1::text[])`, [logs.map((l) => l.id)])).map((r) => [r.id, r]));
  const paceKey = (scope: string | null, address: string, parts: boolean): string => `${scope ?? ''}|${address}|${parts}`;
  const took = new Map<string, number[]>();
  for (const l of logs) {
    const c = cycleOf(l.events);
    const at = places.get(l.id);
    if (!at || !c?.start || Date.parse(c.end) <= now.getTime() - FLOW_WINDOW_DAYS * DAY) continue;
    const key = paceKey(at.scope, l.kind, at.parts);
    (took.get(key) ?? took.set(key, []).get(key)!).push(Math.round(((Date.parse(c.end) - Date.parse(c.start)) / DAY) * 10) / 10);
  }
  const out = new Map<string, AgingWork & { items: { key: string; began: string; passed: string }[] }>();
  for (const o of open) {
    const key = paceKey(o.scope, o.address, o.parts);
    const cycles = took.get(key) ?? [];
    if (cycles.length < AGING_MIN || waitsOnProof(defs.get(o.kind)!, o.state)) continue;
    const days = Math.max(1, Math.ceil(percentile(cycles.sort((a, b) => a - b), 85)));
    if (now.getTime() - new Date(o.began).getTime() <= days * DAY) continue;
    const began = dayOf(o.began);
    const group = out.get(key) ?? out.set(key, { scope: o.scope, kind: o.address, name: o.name, parts: o.parts, days, items: [] }).get(key)!;
    group.items.push({ key: o.key, began, passed: addDays(began, days) });
  }
  return [...out.values()];
}
