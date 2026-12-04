/**
 * Where a plan stands (VAN-0007), read from the links and states the hub
 * already has, and never stored. The frontier is what can be decided or
 * built now: the open parts under an item, at any depth, and the open
 * items it or they wait on (an unknown, most often), that are not blocked, not
 * stale, and that nobody holds. Each counts the items it frees, those it
 * is the last open blocker of. The rest of the tree either waits, on what
 * it names, or is fog: parts not shaped yet, in a state before the
 * approval its kind draws.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { itemLink } from '../text/links.ts';
import type { Found } from './access.ts';
import { UNCLAIMED, WAITS } from './facts.ts';
import { find, type Row } from './read.ts';
import { STALE, TICKET_NOT_CLOSED } from './sql-rules.ts';

/** The most rows each list of a frontier shows; a longer one says how many it leaves out. */
export const FRONTIER_MAX = 50;

/** Whether the kind (aliased `k`) draws an approval and the item (aliased `i`) stands short of it, not started. */
const UNSHAPED = `(i.class = 'not-started'
  and exists (select 1 from jsonb_array_elements(k.definition -> 'moves') mv where coalesce((mv ->> 'approval')::boolean, false))
  and not exists (select 1 from jsonb_array_elements(k.definition -> 'moves') mv where mv ->> 'to' = i.state and coalesce((mv ->> 'approval')::boolean, false)))`;

/** What the item (aliased `i`) waits on and is not closed yet: an item's key, or a ticket. */
const OPEN_WAITS = `(select coalesce(array_agg(coalesce(w.key, l.target) order by coalesce(w.key, l.target)), '{}') from item_links l left join items w on w.id = l.target
  where l.item_id = i.id and l.rel = 'waits-on' and ((l.target like 'ticket:%' and ${TICKET_NOT_CLOSED}) or w.class not in ('done', 'parked')))`;

/** Every open item under the top, and every open item outside it that the top or one of them waits on. */
const CANDIDATES = `with recursive t(id) as (select $1::text union select c.id from items c join t on c.parent_id = t.id),
  tree as (select i.id from items i where i.id in (select id from t) and i.id <> $1 and i.class not in ('done', 'parked')),
  beyond as (select w.id from item_links l join items w on w.id = l.target where (l.item_id in (select id from tree) or l.item_id = $1) and l.rel = 'waits-on' and w.class not in ('done', 'parked') and w.id not in (select id from t))
  select i.key, i.id in (select id from tree) as inside, ${UNCLAIMED} as unclaimed, ${STALE} as stale, ${WAITS} as blocked, ${UNSHAPED} as unshaped,
    exists (select 1 from items c where c.parent_id = i.id and c.class not in ('done', 'parked')) as parent, ${OPEN_WAITS} as waits
  from items i join item_kinds k on k.id = i.kind_id where i.id in (select id from tree union select id from beyond)`;

interface Candidate {
  readonly key: string;
  readonly inside: boolean;
  readonly unclaimed: boolean;
  readonly stale: boolean;
  readonly blocked: boolean;
  readonly unshaped: boolean;
  readonly parent: boolean;
  readonly waits: readonly string[];
}

export interface FrontierRow {
  readonly row: Row;
  readonly url: string;
}

export interface Frontier {
  readonly key: string;
  /** What can be worked now, the one that frees the most first. */
  readonly now: readonly (FrontierRow & { readonly frees: number })[];
  /** What waits, and on what. */
  readonly waits: readonly (FrontierRow & { readonly on: readonly string[] })[];
  /** The parts not shaped yet. */
  readonly fog: readonly FrontierRow[];
  /** Open work at it already, and open work whose ground moved (stale), counted. */
  readonly working: number;
  readonly stale: number;
  /** Rows each list leaves out past its page, and rows the reader may not see. */
  readonly more: number;
  readonly hidden: number;
}

/** The frontier of an item: what under it can be worked now, what waits, and what is not shaped yet. */
export async function frontierOf(ctx: AppContext, p: Principal, f: Found): Promise<Frontier> {
  const all = await ctx.dbRead.query<Candidate>(CANDIDATES, [f.item.id]);
  const seen = new Map((await find(ctx, p, { keys: all.map((c) => c.key), limit: all.length || 1 })).rows.map((r) => [r.key, r]));
  const visible = all.filter((c) => seen.has(c.key)).sort((a, b) => a.key.localeCompare(b.key, 'en', { numeric: true }));
  const at = (c: Candidate): FrontierRow => ({ row: seen.get(c.key)!, url: itemLink(ctx, seen.get(c.key)!.workspace, c.key) });
  // An item frees another when it is that one's last open blocker.
  const frees = (key: string): number => visible.filter((c) => c.inside && c.waits.length === 1 && c.waits[0] === key).length;
  const now = visible.filter((c) => !c.blocked && !c.parent && !c.stale && c.unclaimed && !(c.inside && c.unshaped)).map((c) => ({ ...at(c), frees: frees(c.key) }));
  now.sort((a, b) => b.frees - a.frees || a.row.key.localeCompare(b.row.key, 'en', { numeric: true }));
  const waits = visible.filter((c) => c.inside && c.blocked).map((c) => ({ ...at(c), on: c.waits }));
  const fog = visible.filter((c) => c.inside && !c.blocked && !c.parent && c.unshaped).map(at);
  const page = <T>(xs: readonly T[]): T[] => xs.slice(0, FRONTIER_MAX);
  const more = [now, waits, fog].reduce((s, xs) => s + Math.max(0, xs.length - FRONTIER_MAX), 0);
  return {
    key: f.item.key,
    now: page(now),
    waits: page(waits),
    fog: page(fog),
    working: visible.filter((c) => c.inside && !c.blocked && !c.parent && !c.unclaimed).length,
    stale: visible.filter((c) => c.inside && !c.blocked && c.unclaimed && c.stale).length,
    more,
    hidden: all.length - visible.length,
  };
}

const line = (x: FrontierRow): string => `${x.row.key} ${x.row.title}; ${x.row.state}; owner ${x.row.owner ?? 'none'}; ${x.url}`;

/** The `#frontier` read. */
export function frontierText(f: Frontier): string {
  const head = `${f.key} frontier: ${f.now.length} can be worked now, ${f.waits.length} wait, ${f.fog.length} not shaped yet${f.working ? `; ${f.working} being worked` : ''}${f.stale ? `; ${f.stale} stale, for their owners` : ''}`;
  return [
    head,
    ...(f.now.length ? ['Now, the one that frees the most first:', ...f.now.map((x) => `- ${line(x)}${x.frees ? `; frees ${x.frees}` : ''}`)] : []),
    ...(f.waits.length ? ['Waits:', ...f.waits.map((x) => `- ${line(x)}; waits on ${x.on.join(', ')}`)] : []),
    ...(f.fog.length ? ['Not shaped yet:', ...f.fog.map((x) => `- ${line(x)}`)] : []),
    ...(f.more ? [`${f.more} more past ${FRONTIER_MAX} a list; ?under: ${f.key} is: blocked, or ?under: ${f.key} state: open, reads them`] : []),
    ...(f.hidden ? [`${f.hidden} you may not see`] : []),
  ].join('\n');
}
