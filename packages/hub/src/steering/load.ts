/**
 * What steering reads from the items (VAN-3086): per scope, the work in
 * progress, the newest claim, the last touch, and this month's claims,
 * rolled up over a program's tree; and a lineup spread over the items
 * under each lined-up item, so lining up a feature lines up its parts.
 */
import type { Db } from '../db/db.ts';
import { NOT_WORK } from '../forecast/not-work.ts';
import { timeZone } from '../day.ts';
import { acts } from '../models/agent-acts.ts';

/** Kinds whose items never count as work in flight: outcomes move from their parts, and the rest are not work. */
const NOT_FLIGHT = [...NOT_WORK, 'roadmap-item'];
const ROOT = "coalesce(k.definition ->> 'root', k.definition ->> 'base', '')";
/** The item (aliased `i`) is the goal of a running walk-in order: it counts against `walkins`, never the cap (VAN-3172 point 4). */
const IN_WALK_IN = `exists (select 1 from item_links wl join items wo on wo.id = wl.item_id where wl.target = i.id and wl.rel = 'waits-on' and wo.class = 'in-progress' and wo.labels ->> 'walk_in' = 'yes')`;
const SCOPE = '(coalesce(i.scope, (select w.scope from workspaces w where w.id = i.workspace_id)))';
/** How deep a lineup reaches below a lined-up item. */
const DEPTH = 8;

/** What one scope's own items say, before rolling up. */
export interface ScopeFacts {
  /** Work items in progress, or under a live claim, now. */
  readonly load: number;
  /** The newest change to any item, as epoch ms. */
  readonly touched: number;
  /** The newest claim, as epoch ms. */
  readonly served: number;
  /** Claims since the start of this month in the estate's time zone. */
  readonly month: number;
}

const NONE: ScopeFacts = { load: 0, touched: 0, served: 0, month: 0 };

/** Each scope's own facts. `vis` narrows to the items a reader may see, as SQL over `i` with its parameters from `$2`. */
export async function scopeFacts(db: Db, orgId: string, vis?: { readonly sql: string; readonly params: readonly unknown[] }): Promise<Map<string, ScopeFacts>> {
  const where = `i.org_id = $1${vis ? ` and ${vis.sql}` : ''}`;
  const params = [orgId, ...(vis?.params ?? [])];
  const extra = params.length + 1;
  const items = await db.query<{ scope: string; load: number; touched: Date | null }>(
    `select ${SCOPE} as scope,
            count(*) filter (where (i.class = 'in-progress' or (i.class = 'not-started' and i.claim_until > now())) and ${ROOT} <> all($${extra}::text[]) and not ${IN_WALK_IN})::int as load,
            max(i.updated_at) as touched
       from items i join item_kinds k on k.id = i.kind_id where ${where} group by 1`,
    [...params, NOT_FLIGHT],
  );
  const claims = await db.query<{ scope: string; served: Date | null; month: number }>(
    `select ${SCOPE} as scope, max(a.at) as served,
            count(*) filter (where a.at >= (date_trunc('month', now() at time zone $${extra}::text) at time zone $${extra}::text))::int as month
       from ${acts('$1')} a join items i on i.id = a.item_id join item_kinds k on k.id = i.kind_id
      where ${where} and a.type = 'claimed' and not a.back and a.at > now() - interval '120 days' group by 1`,
    [...params, timeZone()],
  );
  const out = new Map<string, ScopeFacts>();
  for (const r of items) if (r.scope) out.set(r.scope, { ...NONE, load: Number(r.load), touched: r.touched ? new Date(r.touched).getTime() : 0 });
  for (const r of claims) if (r.scope) out.set(r.scope, { ...(out.get(r.scope) ?? NONE), served: r.served ? new Date(r.served).getTime() : 0, month: Number(r.month) });
  return out;
}

/** A scope's facts over its whole tree: loads and claims add up, the newest times win. */
export function rollUp(facts: ReadonlyMap<string, ScopeFacts>, parents: ReadonlyMap<string, string | null>, root: string): ScopeFacts {
  let acc = NONE;
  for (const [scope, f] of facts) {
    const seen = new Set<string>();
    let under = false;
    for (let at: string | null | undefined = scope; at && !seen.has(at); at = parents.get(at)) {
      if (at === root) {
        under = true;
        break;
      }
      seen.add(at);
    }
    if (under) acc = { load: acc.load + f.load, touched: Math.max(acc.touched, f.touched), served: Math.max(acc.served, f.served), month: acc.month + f.month };
  }
  return acc;
}

/** An item's place in a lineup: the lined-up item's place at or above it, and how far below that item it sits. */
export interface Place {
  readonly pos: number;
  readonly depth: number;
}

/** A lineup spread down its parts: each item takes the place of the nearest lined-up item at or above it. */
export async function lineupPlaces(db: Db, lineup: readonly string[]): Promise<Map<string, Place>> {
  if (!lineup.length) return new Map();
  const rows = await db.query<{ id: string; pos: number; depth: number }>(
    `with recursive down(id, pos, depth) as (
       select u.id, u.pos::int, 0 from unnest($1::text[]) with ordinality as u(id, pos)
       union all select i.id, d.pos, d.depth + 1 from items i join down d on i.parent_id = d.id where d.depth < ${DEPTH}
     ) select distinct on (id) id, pos, depth from down order by id, pos, depth`,
    [[...lineup]],
  );
  return new Map(rows.map((r) => [r.id, { pos: Number(r.pos), depth: Number(r.depth) }]));
}

/** The SQL that orders items (aliased `i`) by a lineup's places, a lined-up item before its parts, and items not in it after; it pushes its parameters. */
export function lineupSql(places: ReadonlyMap<string, Place>, params: unknown[], desc = false): string {
  const rows = [...places];
  params.push(rows.map(([id]) => id), rows.map(([, p]) => p.pos), rows.map(([, p]) => p.depth));
  const n = params.length;
  const at = (col: 'pos' | 'depth'): string => `coalesce((select x.${col} from unnest($${n - 2}::text[], $${n - 1}::int[], $${n}::int[]) as x(id, pos, depth) where x.id = i.id), 2147483647)`;
  const way = desc ? ' desc' : '';
  return `${at('pos')}${way}, ${at('depth')}${way}`;
}
