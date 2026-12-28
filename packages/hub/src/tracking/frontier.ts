/**
 * Where a plan stands (VAN-0007), read from the links and states the hub
 * already has, and never stored. The frontier is what can be decided or
 * built now: the open parts under an item, at any depth, and the open
 * items it or they wait on (an unknown, most often), that are not blocked, not
 * stale, and that nobody holds. Each counts the items it frees, those it
 * is the last open blocker of. The rest of the tree either waits, on what
 * it names, or is fog: parts not shaped yet, in a state before the
 * approval its kind draws.
 *
 * A plan's frontier is its graph (VAN-3211): its work is the items planned
 * in it, each taken whole, in the plan's order. What can be worked now is
 * what starts at once when it runs. Each wait says who set it and why, and
 * a wait on open work outside the plan says so, with the two fixes: add
 * that work to the plan, or start past it. Two items that can start
 * together say what they share: a box both touch, a feature both name, or
 * an item that waits on both.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { keysOf, lastPart } from '../catalog/features.ts';
import { itemLink } from '../text/links.ts';
import type { Found } from './access.ts';
import { UNCLAIMED, WAITS } from './facts.ts';
import { linkText } from './links.ts';
import { builderTakes } from './go.ts';
import { isPlan } from './plans.ts';
import { find, FIND_LIMIT, type Row } from './read.ts';
import { OPEN_WAIT, STALE, WAIT_LINKS, WAIT_NAME } from './sql-rules.ts';

/** The most rows each list of a frontier shows; a longer one says how many it leaves out. */
export const FRONTIER_MAX = 50;

/** Whether the kind (aliased `k`) draws an approval and the item (aliased `i`) stands short of it, not started. */
const UNSHAPED = `(i.class = 'not-started'
  and exists (select 1 from jsonb_array_elements(k.definition -> 'moves') mv where coalesce((mv ->> 'approval')::boolean, false))
  and not exists (select 1 from jsonb_array_elements(k.definition -> 'moves') mv where mv ->> 'to' = i.state and coalesce((mv ->> 'approval')::boolean, false)))`;

/** What the item (aliased `i`) waits on and is not closed yet: an item's key, a record's citation, or a ticket or a run. */
const OPEN_WAITS = `(select coalesce(array_agg(${WAIT_NAME} order by ${WAIT_NAME}), '{}') from ${WAIT_LINKS} l
  where l.item_id = i.id and ${OPEN_WAIT})`;

/** The work of an item, under `t(id)`: every part below it, at any depth. */
const UNDER = 'with recursive t(id) as (select $1::text union select c.id from items c join t on c.parent_id = t.id)';
/** The work of a plan: the items planned in it, each taken whole with its own parts (VAN-3131). */
const PLANNED = 'with t(id) as (select $1::text union select x.id from items x where x.plan_id = $1)';

/** Every open item of the top's work, and every open item outside it that the top or one of them waits on. */
const candidates = (plan: boolean): string => `${plan ? PLANNED : UNDER},
  tree as (select i.id from items i where i.id in (select id from t) and i.id <> $1 and i.class not in ('done', 'parked')),
  beyond as (select w.id from item_links l join items w on w.id = l.target where (l.item_id in (select id from tree) or l.item_id = $1) and l.rel = 'waits-on' and w.class not in ('done', 'parked') and w.id not in (select id from t))
  select i.id, i.key, k.root, i.id in (select id from tree) as inside, ${UNCLAIMED} as unclaimed, ${STALE} as stale, ${WAITS} as blocked, ${UNSHAPED} as unshaped, i.plan_rank as rank,
    ${plan ? 'false' : "exists (select 1 from items c where c.parent_id = i.id and c.class not in ('done', 'parked'))"} as parent, ${OPEN_WAITS} as waits,
    ${plan ? '(select x.key from items x where x.id = i.parent_id)' : 'null'} as epic,
    (select coalesce(json_agg(json_build_object('rel', l.rel, 'target', l.target) order by l.target), '[]'::json) from item_links l where l.item_id = i.id and l.rel in ('adds', 'changes', 'retires') and l.target not like 'feature:%') as boxes
  from items i join item_kinds k on k.id = i.kind_id where i.id in (select id from tree union select id from beyond)`;

/** Each open wait an item wrote itself, with the newest event that set it: who, and the one line of why. */
const WAIT_SET = `select i.key as item, ${WAIT_NAME} as name, ev.why, ev.by
  from item_links l join items i on i.id = l.item_id
  left join lateral (select e.data ->> 'why' as why, e.actor_kind as by from item_events e
    where e.item_id = l.item_id and e.type = 'linked' and e.data ->> 'rel' = 'waits-on' and e.data ->> 'target' = l.target order by e.position desc limit 1) ev on true
  where l.item_id = any($1::text[]) and l.rel = 'waits-on' and ${OPEN_WAIT}`;

/** The most things one row says it shares; the count says how many more. */
const SHARES_MAX = 3;

interface Candidate {
  readonly id: string;
  readonly rank: string | null;
  readonly key: string;
  readonly root: string | null;
  readonly inside: boolean;
  readonly unclaimed: boolean;
  readonly stale: boolean;
  readonly blocked: boolean;
  readonly unshaped: boolean;
  readonly parent: boolean;
  readonly waits: readonly string[];
  /** In a plan: the key of the epic the item sits in, whose design says what it needs. */
  readonly epic: string | null;
  /** The boxes of a diagram it adds, changes, or retires. */
  readonly boxes: readonly { readonly rel: 'adds' | 'changes' | 'retires'; readonly target: string }[];
}

export interface FrontierRow {
  readonly row: Row;
  readonly url: string;
  /** In a plan: the epic it sits in, when the reader may see it. */
  readonly epic?: string;
}

/** One open wait, as the graph says it. */
export interface WaitOn {
  /** What it waits on: an item's key, a record's citation, a ticket, or a run. */
  readonly name: string;
  readonly title?: string;
  readonly url?: string;
  /** The one line its writer gave. */
  readonly why?: string;
  /** Who set it, when no person did. */
  readonly by?: 'hub' | 'agent';
  /** Open work outside the plan: nothing in the plan starts it. */
  readonly outside?: true;
}

/** What a row that can start shares with another that can. */
export interface Share {
  readonly with: string;
  readonly what: string;
}

export interface Frontier {
  readonly key: string;
  /** A plan's graph, and whether it runs: its rows are in the plan's order. */
  readonly plan?: 'draft' | 'running';
  /** What can be worked now, the one that frees the most first; a plan's in its order. */
  readonly now: readonly (FrontierRow & { readonly frees: number; readonly shares?: readonly Share[]; readonly sharesMore?: number; /** A plan's work no builder takes: its person's own. */ readonly own?: true })[];
  /** What waits, and on what. */
  readonly waits: readonly (FrontierRow & { readonly on: readonly string[]; readonly set: readonly WaitOn[] })[];
  /** The parts not shaped yet. */
  readonly fog: readonly FrontierRow[];
  /** Open work at it already, and open work whose ground moved (stale), counted. */
  readonly working: number;
  readonly stale: number;
  /** Rows each list leaves out past its page, and rows the reader may not see. */
  readonly more: number;
  readonly hidden: number;
}

/** The frontier of an item: what under it can be worked now, what waits, and what is not shaped yet. `max` is the most rows each list holds. */
export async function frontierOf(ctx: AppContext, p: Principal, f: Found, max: number = FRONTIER_MAX): Promise<Frontier> {
  const plan = isPlan(f.kind.definition);
  const all = await ctx.dbRead.query<Candidate>(candidates(plan), [f.item.id]);
  // One row past them all, so a full answer is known whole and never counted again.
  const seen = new Map((all.length ? (await find(ctx, p, { keys: all.map((c) => c.key), limit: all.length + 1 })).rows : []).map((r) => [r.key, r]));
  const byKey = (a: Candidate, b: Candidate): number => a.key.localeCompare(b.key, 'en', { numeric: true });
  // A plan reads in the order its person and the hub gave it; anything else by key.
  const inOrder = (a: Candidate, b: Candidate): number => (plan && a.rank !== b.rank ? (a.rank === null ? 1 : b.rank === null ? -1 : a.rank < b.rank ? -1 : 1) : byKey(a, b));
  const visible = all.filter((c) => seen.has(c.key)).sort(inOrder);
  // An epic the reader may not see is left unnamed.
  const named = [...new Set(visible.flatMap((c) => (c.epic ? [c.epic] : [])))];
  const epics = new Set(named.length ? (await find(ctx, p, { keys: named, limit: FIND_LIMIT })).rows.map((r) => r.key) : []);
  const at = (c: Candidate): FrontierRow => ({ row: seen.get(c.key)!, url: itemLink(ctx, seen.get(c.key)!.workspace, c.key), ...(c.epic && epics.has(c.epic) ? { epic: c.epic } : {}) });
  // An item frees another when it is that one's last open blocker.
  const frees = (key: string): number => visible.filter((c) => c.inside && c.waits.length === 1 && c.waits[0] === key).length;
  // A running plan starts every item of its own that waits on nothing and nobody holds, shaped or not; a tree offers what is ready to pick up.
  const free = (c: Candidate): boolean => (plan ? c.inside && !c.blocked && c.unclaimed : !c.blocked && !c.parent && !c.stale && c.unclaimed && !(c.inside && c.unshaped));
  const now = visible.filter(free).map((c) => ({ ...at(c), frees: frees(c.key), ...(plan && !builderTakes(c.root) ? { own: true as const } : {}) }));
  if (!plan) now.sort((a, b) => b.frees - a.frees || a.row.key.localeCompare(b.row.key, 'en', { numeric: true }));
  const held = visible.filter((c) => c.inside && c.blocked);
  const set = new Map<string, { why: string | null; by: string | null }>();
  if (held.length) for (const r of await ctx.dbRead.query<{ item: string; name: string; why: string | null; by: string | null }>(WAIT_SET, [held.map((c) => c.id)])) set.set(`${r.item}\n${r.name}`, r);
  const inside = new Set(visible.filter((c) => c.inside).map((c) => c.key));
  const waitOn = (c: Candidate, name: string): WaitOn => {
    const s = set.get(`${c.key}\n${name}`);
    const on = seen.get(name);
    const by = s?.by === 'system' ? ('hub' as const) : s?.by === 'agent' ? ('agent' as const) : undefined;
    return { name, ...(on ? { title: on.title, url: itemLink(ctx, on.workspace, name) } : {}), ...(s?.why ? { why: s.why } : {}), ...(by ? { by } : {}), ...(plan && on && !inside.has(name) ? { outside: true as const } : {}) };
  };
  const waits = held.map((c) => ({ ...at(c), on: c.waits, set: c.waits.map((name) => waitOn(c, name)) }));
  const shared = await sharesOf(ctx, visible.filter((c) => now.some((n) => n.row.key === c.key)), seen, held);
  const starts = now.map((n) => {
    const all = shared.get(n.row.key) ?? [];
    return { ...n, ...(all.length ? { shares: all.slice(0, SHARES_MAX) } : {}), ...(all.length > SHARES_MAX ? { sharesMore: all.length - SHARES_MAX } : {}) };
  });
  const fog = plan ? [] : visible.filter((c) => c.inside && !c.blocked && !c.parent && c.unshaped).map(at);
  const page = <T>(xs: readonly T[]): T[] => xs.slice(0, max);
  const more = [now, waits, fog].reduce((s, xs) => s + Math.max(0, xs.length - max), 0);
  return {
    key: f.item.key,
    ...(plan ? { plan: f.item.class === 'in-progress' ? ('running' as const) : ('draft' as const) } : {}),
    now: page(starts),
    waits: page(waits),
    fog: page(fog),
    working: visible.filter((c) => c.inside && !c.blocked && !c.parent && !c.unclaimed).length,
    stale: plan ? 0 : visible.filter((c) => c.inside && !c.blocked && c.unclaimed && c.stale).length,
    more,
    hidden: all.length - visible.length,
  };
}

/** What each item that can start shares with another that can: a box both touch, a feature both name, or an item that waits on both. */
async function sharesOf(ctx: AppContext, free: readonly Candidate[], seen: ReadonlyMap<string, Row>, held: readonly Candidate[]): Promise<Map<string, Share[]>> {
  const out = new Map<string, Share[]>();
  if (free.length < 2) return out;
  // What each names, by the words a reader would use for it.
  const names = new Map<string, Set<string>>();
  const name = (what: string, key: string): void => void names.set(what, (names.get(what) ?? new Set()).add(key));
  for (const c of free) for (const b of c.boxes) name(await linkText(ctx, b.rel, b.target), c.key);
  for (const c of free) {
    const feature = seen.get(c.key)?.labels['feature'];
    if (typeof feature === 'string') for (const k of keysOf(feature)) name(`the feature ${lastPart(k)}`, c.key);
  }
  for (const h of held) {
    const both = h.waits.filter((w) => free.some((c) => c.key === w));
    if (both.length > 1) for (const k of both) name(`${h.key}, which waits on both`, k);
  }
  for (const [what, keys] of names) {
    if (keys.size < 2) continue;
    for (const k of keys) for (const other of keys) if (other !== k) out.set(k, [...(out.get(k) ?? []), { with: other, what }]);
  }
  return out;
}

/** The fixes for a wait on open work outside a plan: add that work, or start past it. */
const outsideFix = (plan: string, item: string, on: string): string => `outside this plan, so nothing here starts it; add it with {"item": "${on}", "plan": "${plan}"} or start past it with {"item": "${item}", "start": "anyway"}`;

/** One wait in words: what it waits on, then who set it and why, and the fixes when it is outside the plan. */
function waitText(plan: string, item: string, w: WaitOn): string {
  const said = [w.by === 'hub' ? 'the hub' : w.by === 'agent' ? 'an agent' : '', w.why ?? ''].filter(Boolean).join(': ');
  const notes = [said, w.outside ? outsideFix(plan, item, w.name) : ''].filter(Boolean);
  return notes.length ? `${w.name} (${notes.join('; ')})` : w.name;
}

const line = (x: FrontierRow): string => `${x.row.key} ${x.row.title}; ${x.row.state}; owner ${x.row.owner ?? 'none'}${x.epic ? `; in ${x.epic}` : ''}; ${x.url}`;

/** The `#frontier` read. */
export function frontierText(f: Frontier): string {
  const own = f.now.filter((x) => x.own).length;
  const built = f.now.length - own;
  const can = f.plan === 'draft' ? `${built === 1 ? 'starts' : 'start'} at once when it runs` : f.plan ? 'can start now, each with a builder of its own' : 'can be worked now';
  const head = `${f.key} frontier: ${built} ${can}${own ? `, ${own} ${own === 1 ? "is a person's own and waits" : "are people's own and wait"} on nothing` : ''}, ${f.waits.length} ${f.waits.length === 1 ? 'waits' : 'wait'}${f.plan ? '' : `, ${f.fog.length} not shaped yet`}${f.working ? `; ${f.working} being worked` : ''}${f.stale ? `; ${f.stale} stale, for their owners` : ''}`;
  const shares = (x: Frontier['now'][number]): string => (x.shares ? `; shares ${x.shares.map((s) => `${s.what} with ${s.with}`).join(', ')}${x.sharesMore ? `, and ${x.sharesMore} more` : ''}` : '');
  return [
    head,
    ...(f.now.length ? [f.plan ? "Now, in the plan's order:" : 'Now, the one that frees the most first:', ...f.now.map((x) => `- ${line(x)}${x.own ? "; a person's own, so no builder takes it" : ''}${x.frees ? `; frees ${x.frees}` : ''}${shares(x)}`)] : []),
    ...(f.waits.length ? ['Waits:', ...f.waits.map((x) => `- ${line(x)}; waits on ${x.set.map((w) => waitText(f.key, x.row.key, w)).join(', ')}`)] : []),
    ...(f.fog.length ? ['Not shaped yet:', ...f.fog.map((x) => `- ${line(x)}`)] : []),
    ...(f.more ? [`${f.more} more past ${FRONTIER_MAX} a list; ?under: ${f.key} is: blocked, or ?under: ${f.key} state: open, reads them`] : []),
    ...(f.hidden ? [`${f.hidden} you may not see`] : []),
  ].join('\n');
}
