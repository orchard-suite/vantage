/**
 * The lineup (VAN-3164 point 3, VAN-3165 point 6): what is next, for an
 * initiative and for a program. Every reader that names a next item calls
 * this: the board, the queue, the program read the chief of staff and the
 * roadmap skill read, the Inbox, and the check of started work (VAN-5055).
 *
 * A program's initiatives go horizon first, then place; work under no
 * initiative shares one line of its own, last. Inside an initiative, place orders
 * the parts, at every depth, and a place is horizon, then rank, as every
 * list shows it. An item with open parts is never free; its open parts
 * are. An item that is held, blocked, or asks a question is skipped, and
 * the answer says why.
 *
 * An epic only groups work (VAN-3211): every item of it that waits on
 * nothing is free to start, each with a builder of its own, and the
 * answer names each one, first to last, never one for an epic. One a
 * person started is the hub's to start, inside builders at once and
 * spend; one nobody started waits to be handed out. Asked for a
 * program, the answer is the free items of each running initiative (one
 * with an item started or held), in the initiatives' order; with none
 * running, the first initiative that may start whole. The next goal to
 * hand out is that one too, among those not running: the initiative, with
 * the item it begins at, or that item where it is under no initiative. One
 * may start whole when nothing it needs is unstarted work outside it
 * (start-order.ts): a free item alone is not enough.
 */
import type { Db } from '../db/db.ts';
import type { AppContext } from '../context.ts';
import { personLabels } from '../auth/people.ts';
import { agentLabels } from '../auth/agents.ts';
import type { KindDef } from './kinds.ts';
import { KEPT } from './item-facts.ts';
import { byIds, once } from '../load/loader.ts';
import { kinds } from '../shared/facts.ts';
import { horizonOf } from './rank.ts';
import { ASKED, DATE_WAIT } from './facts.ts';
import { CHANGED, OPEN_WAIT, WAIT_LINKS, WAIT_NAME } from './sql-rules.ts';
import { itemLink, titledLink } from '../text/links.ts';
import { GO_OPEN, WALKED_IN } from './go.ts';
import type { StreamTop } from './streams.ts';
import { horizonSql } from './item-facts.ts';
import { builderTakes } from './go.ts';
import { rootOf } from './kinds.ts';
import { startOrder, type EpicStart, type OrderPart } from './start-order.ts';
import { beyond, going, goingAt, startedOf, unknownWaits } from './start-beyond.ts';

/** The most skipped items an answer names for one initiative; it counts the rest. */
export const SKIPPED_MAX = 5;

/** The most free items an answer names for one initiative; it counts the rest, and the initiative's `#frontier` names them all. */
export const FREE_MAX = 8;

/** An item as the lineup names it. */
export interface NextItem {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly state: string;
  readonly workspace: string;
}

/** An item free to start now. */
export interface FreeItem extends NextItem {
  /** What carries it: its own go, so the hub starts it, or a run's own go (a walk-in, or work it sits under that a run took whole), so that run takes it. With neither it waits to be handed out. */
  readonly carried?: 'go' | 'run';
}

/** An item that may not start now, and why. */
export interface Skipped extends NextItem {
  readonly why: string;
}

/** Where an initiative stands in the order epics start in (start-order.ts). */
export interface StreamStart extends Pick<EpicStart, 'parts' | 'behind' | 'holds'> {
  /** The free item it begins at. */
  readonly first: NextItem;
  /** The unstarted work it needs from outside it, by key; it may start whole with none. */
  readonly needs: readonly string[];
}

/** What one initiative answers. */
export interface StreamNext {
  /** Its initiative, or null for work under no initiative. */
  readonly top: StreamTop | null;
  /** The kind of a line of work under no initiative, which is one per kind. */
  readonly kindId: string;
  /** Its work is someone's: an item started or held. */
  readonly running: boolean;
  /** Every item free to start now, first to last, at most `FREE_MAX`. */
  readonly free: readonly FreeItem[];
  /** Free items past `FREE_MAX`. */
  readonly freeMore: number;
  /** The first free item, for a reader that shows one. */
  readonly next?: NextItem;
  /** What may not start now, and why, at most `SKIPPED_MAX`. */
  readonly skipped: readonly Skipped[];
  /** Skipped items past `SKIPPED_MAX`. */
  readonly more: number;
  /** An initiative with work a builder could take now that nobody started. */
  readonly start?: StreamStart;
}

/** Every item of the organization a person started (VAN-3211), and whether its go is a run's own (a walk-in), which that run works and the hub starts nothing of. A part under one is carried with it. */
const CARRIED = `select g.id, ${WALKED_IN} as run from items g where g.org_id = $1 and ${GO_OPEN}`;

/** What gives an item its place in the lineup. */
export interface Spot {
  readonly id: string;
  readonly parent_id: string | null;
  readonly key: string;
  readonly kind_id: string;
  readonly horizon: string | null;
  readonly rank: string | null;
  /** When it last changed, in milliseconds. */
  readonly changed: number;
  /** It has parts, open or not. */
  readonly parts: boolean;
}

/** An open item as the lineup lays it out. */
export interface Node extends Spot {
  readonly title: string;
  readonly state: string;
  readonly class: string;
  readonly workspace: string;
  readonly holders: string[];
  readonly claim_agent: string | null;
  readonly blocked: boolean;
  readonly asked: boolean;
  readonly waits: string[];
}

/**
 * Every open item of these kinds' trees: each top of the kinds, and every
 * open part under one, of any kind. The open items under the tops come by
 * index from the kept items above each item (VAN-3123 point 1), a few more
 * than the tree holds (an open part under a closed one), which `laidOut`
 * leaves out; until the facts are first kept, the tree is walked. Their
 * open waits are read and grouped once for the whole tree, by `WAITS`'s
 * rule, never once an item. `tops` is the statement that names the tops:
 * every one of the kinds, or only the ones some items sit under.
 */
const treeSql = (tops: string, before = ''): string => `with recursive ${before}tops(id) as (${tops}),
  walked(id) as (select id from tops where not ${KEPT} union all select c.id from items c join walked on c.parent_id = walked.id where not ${KEPT} and c.class in ('not-started', 'in-progress')),
  t(id) as (select id from tops union select id from walked
    union select a.item_id from item_above a join items c on c.id = a.item_id where ${KEPT} and a.above_id = any(array(select id from tops)) and c.class in ('not-started', 'in-progress')),
  open_waits as (select n.item_id, array_agg(n.name order by n.name) as names from (select l.item_id, ${WAIT_NAME} as name from ${WAIT_LINKS} l where l.item_id in (select id from t) and ${OPEN_WAIT}) n group by 1)
  select i.id, i.parent_id, i.key, i.title, i.state, i.class, i.kind_id, ws.slug as workspace,
    ${horizonSql('i')} as horizon, i.rank, ${CHANGED} as changed, coalesce((select true from items c where c.parent_id = i.id limit 1), false) as parts, i.holders,
    case when i.claim_until > now() then i.claim_agent end as claim_agent, (${DATE_WAIT} or ow.names is not null) as blocked, ${ASKED} as asked,
    coalesce(ow.names, '{}') as waits
  from items i left join workspaces ws on ws.id = i.workspace_id left join open_waits ow on ow.item_id = i.id where i.id in (select id from t)`;

/** An open top of the kinds `$2`, aliased `i`. */
const OPEN_TOP = "i.org_id = $1 and i.kind_id = any($2::text[]) and i.parent_id is null and i.class in ('not-started', 'in-progress')";

/** Every top of the kinds. */
const TREE = treeSql(`select i.id from items i where ${OPEN_TOP}`);

/**
 * Only the lines the items `$3` sit in: the top each sits under, laid out
 * whole, and for an item that is a top with no parts, every such top of
 * its kind, which share one line. A page that needs an item's own line
 * reads it here, never every line of the program.
 */
const TREE_AT = treeSql(
  `select i.id from items i where ${OPEN_TOP} and i.id = any(array(select id from up where parent_id is null))
   union select i.id from items i where ${OPEN_TOP} and not exists (select 1 from items c where c.parent_id = i.id)
     and i.kind_id = any(array(select r.kind_id from up join items r on r.id = up.id where up.parent_id is null and not exists (select 1 from items c where c.parent_id = r.id)))`,
  'up(id, parent_id) as (select i.id, i.parent_id from items i where i.id = any($3::text[]) union select p.id, p.parent_id from items p join up on p.id = up.parent_id), ',
);

/** What the tree reads, so a request that wrote one of them reads it again. */
const TREE_READS = ['items', 'item_rows', 'item_links', 'item_above', 'item_facts', 'workspaces'];

/** The items the tree holds: each top, and each item whose parent it holds, so an open part under a closed one is left out. */
function inTree<N extends Spot>(found: readonly N[]): N[] {
  const byId = new Map(found.map((n) => [n.id, n]));
  const memo = new Map<string, boolean>();
  const holds = (n: N, seen: Set<string>): boolean => {
    const known = memo.get(n.id);
    if (known !== undefined) return known;
    const parent = n.parent_id ? byId.get(n.parent_id) : undefined;
    const yes = !n.parent_id || (parent !== undefined && !seen.has(parent.id) && holds(parent, seen.add(n.id)));
    memo.set(n.id, yes);
    return yes;
  };
  return found.filter((n) => holds(n, new Set()));
}

/** Place: rank byte by byte, an item with none after the ranked; then newest first, then key, as every list shows them (rank.ts). */
function byPlace(a: Pick<Spot, 'rank' | 'changed' | 'key'>, b: Pick<Spot, 'rank' | 'changed' | 'key'>): number {
  if (a.rank !== b.rank) return a.rank === null ? 1 : b.rank === null ? -1 : a.rank < b.rank ? -1 : 1;
  return b.changed - a.changed || a.key.localeCompare(b.key, 'en', { numeric: true });
}

/** An initiative's place among the initiatives of every kind: its top's horizon in its kind, its rank, when it last changed, and its key. */
export type StreamPlace = readonly [horizon: number, rank: string | null, updated: number, key: string];

/** Two initiatives in the order the lineup lays out their tops, across kinds. */
export function comparePlace(a: StreamPlace, b: StreamPlace): number {
  return a[0] - b[0] || byPlace({ rank: a[1], changed: a[2], key: a[3] }, { rank: b[1], changed: b[2], key: b[3] });
}

/** These initiatives, by id, as their keys in the lineup, first to last. */
export async function inLineup(db: Db, orgId: string, ids: readonly string[]): Promise<readonly string[]> {
  if (!ids.length) return [];
  const [rows, held] = await Promise.all([
    db.query<Omit<Spot, 'id' | 'parent_id' | 'parts'>>(`select i.key, i.kind_id, ${horizonSql('i')} as horizon, i.rank, ${CHANGED} as changed from items i where i.org_id = $1 and i.id = any($2::text[])`, [orgId, [...ids]]),
    kinds(db, orgId),
  ]);
  const place = (r: (typeof rows)[number]): StreamPlace => {
    const def = held.byId.get(r.kind_id)?.definition;
    const at = ((def && horizonOf(def)) ?? []).indexOf(r.horizon ?? '');
    return [at < 0 ? Number.MAX_SAFE_INTEGER : at, r.rank, r.changed, r.key];
  };
  return rows.map(place).sort(comparePlace).map((x) => x[3]);
}

/** One initiative laid out in the lineup: its top, and its items with no open part, first to last. */
export interface Laid<N extends Spot = Node> {
  readonly top: N | null;
  readonly kindId: string;
  readonly leaves: readonly N[];
  /** Every item of the initiative, parents before their parts, in the lineup. */
  readonly all: readonly N[];
}

/** The initiatives of these kinds, in the lineup, each with its items laid out; the path to an item reads the same lines. */
export async function laidOut(db: Db, orgId: string, kindIds: readonly string[]): Promise<Lineup> {
  const ids = [...new Set(kindIds)].sort();
  // Read once a request: the item page and a roadmap drawn twice ask for the same tree.
  const found = ids.length ? await once(`tree\n${orgId}\n${ids.join(',')}`, TREE_READS, () => db.query<Node>(TREE, [orgId, ids])) : [];
  return layOut(found, [...new Set(kindIds)], await kinds(db, orgId));
}

/** Only the lines these items sit in, laid out as `laidOut` lays out every line of the kinds. */
export async function laidOutAt(db: Db, orgId: string, kindIds: readonly string[], itemIds: readonly string[]): Promise<Lineup> {
  const ids = [...new Set(kindIds)].sort();
  // Each item answers with the lines its read found, so a line read once in a request is not read again for another item in it.
  const read = async (at: readonly string[]): Promise<Map<string, readonly Node[]>> => {
    const found = await db.query<Node>(TREE_AT, [orgId, ids, [...at].sort()]);
    return new Map(at.map((id) => [id, found]));
  };
  const lines = ids.length && itemIds.length ? new Set((await byIds(`tree-at\n${orgId}\n${ids.join(',')}`, itemIds, TREE_READS, read)).values()) : [];
  const found = new Map([...lines].flatMap((nodes) => nodes.map((n) => [n.id, n] as const)));
  return layOut([...found.values()], [...new Set(kindIds)], await kinds(db, orgId));
}

/** The lineup of some kinds: its initiatives laid out, each kind's definition, every item in it, and an item's horizon as a place. */
export interface Lineup<N extends Spot = Node> {
  readonly streams: Laid<N>[];
  readonly defs: Map<string, KindDef | undefined>;
  readonly nodes: N[];
  readonly horizon: (n: N) => number;
}

/** Adds one to the list a map keeps under a key. */
function put<K, V>(to: Map<K, V[]>, key: K, one: V): void {
  const had = to.get(key);
  if (had) had.push(one);
  else to.set(key, [one]);
}

/** `kindIds` in the order the caller named them: work under no initiative is laid out kind by kind in it. */
function layOut<N extends Spot>(found: readonly N[], kindIds: readonly string[], held: Awaited<ReturnType<typeof kinds>>): Lineup<N> {
  const nodes = inTree(found);
  const defs = new Map<string, KindDef | undefined>([...new Set(nodes.map((n) => n.kind_id))].map((k) => [k, held.byId.get(k)?.definition]));
  const horizons = new Map([...defs].map(([k, def]) => [k, (def && horizonOf(def)) ?? []]));
  const horizon = (n: N): number => {
    const at = (horizons.get(n.kind_id) ?? []).indexOf(n.horizon ?? '');
    return at < 0 ? Number.MAX_SAFE_INTEGER : at;
  };
  // A rank is written only against its own horizon (rank.ts), so a place is the horizon, then the rank, at every depth.
  const inPlace = (a: N, b: N): number => horizon(a) - horizon(b) || byPlace(a, b);
  const kids = new Map<string, N[]>();
  for (const n of nodes) if (n.parent_id) put(kids, n.parent_id, n);
  for (const xs of kids.values()) xs.sort(inPlace);
  const walk = (n: N, all: N[], leaves: N[]): void => {
    all.push(n);
    const under = kids.get(n.id) ?? [];
    if (!under.length) leaves.push(n);
    for (const c of under) walk(c, all, leaves);
  };
  const tops = nodes.filter((n) => !n.parent_id).sort(inPlace);
  const streams: Laid<N>[] = [];
  const loose = new Map<string, N[]>();
  for (const t of tops) {
    if (!t.parts) {
      put(loose, t.kind_id, t);
      continue;
    }
    const all: N[] = [];
    const leaves: N[] = [];
    walk(t, all, leaves);
    streams.push({ top: t, kindId: t.kind_id, leaves, all });
  }
  for (const kindId of kindIds) {
    const xs = loose.get(kindId);
    if (xs) streams.push({ top: null, kindId, leaves: xs, all: xs });
  }
  return { streams, defs, nodes, horizon };
}

const item = (n: Node): NextItem => ({ id: n.id, key: n.key, title: n.title, state: n.state, workspace: n.workspace });

/** Each initiative of these kinds and its free items, in the lineup. */
export async function streamsNext(db: Db, orgId: string, kindIds: readonly string[]): Promise<StreamNext[]> {
  return (await streamsPlaced(db, orgId, kindIds)).map((s) => s.stream);
}

/** Each initiative of these kinds, in the lineup, with its place among every kind's initiatives; none for work under no initiative, which comes last. */
export async function streamsPlaced(db: Db, orgId: string, kindIds: readonly string[]): Promise<{ readonly stream: StreamNext; readonly place: StreamPlace | null }[]> {
  const line = await laidOut(db, orgId, kindIds);
  const { streams, nodes, horizon } = line;
  const starts = await startsOf(db, orgId, line);
  const people = await personLabels(db, nodes.flatMap((n) => n.holders));
  const agents = await agentLabels(db, nodes.map((n) => n.claim_agent));
  const holder = (n: Node): string | undefined => (n.holders.length ? n.holders.map((id) => people.get(id) ?? id).join(', ') : n.claim_agent ? (agents.get(n.claim_agent) ?? 'an agent') : undefined);
  const ordered = new Map(nodes.length ? (await db.query<{ id: string; run: boolean }>(CARRIED, [orgId])).map((r) => [r.id, r.run ? ('run' as const) : ('go' as const)]) : []);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  // The hub starts an item a person started. A part under one is its builder's, taken whole with it (VAN-3131), as a walk-in's item is its session's.
  const carried = (n: Node): 'go' | 'run' | undefined => {
    if (ordered.has(n.id)) return ordered.get(n.id);
    for (let at = n.parent_id ? byId.get(n.parent_id) : undefined; at; at = at.parent_id ? byId.get(at.parent_id) : undefined) if (ordered.has(at.id)) return 'run';
    return undefined;
  };
  return streams.map((s) => {
    const started = s.leaves.filter((n) => n.class === 'in-progress');
    // An initiative runs once its work is anyone's: an item started or held, or one a person started, which starts as a builder frees up.
    const running = started.length > 0 || s.leaves.some((n) => holder(n) || carried(n));
    const skipped: Skipped[] = [];
    const free: FreeItem[] = [];
    for (const n of s.leaves) {
      const by = holder(n);
      const why = by ? `held by ${by}` : n.blocked ? `waits on ${n.waits.length ? n.waits.join(', ') : 'a ticket or a run'}` : n.asked ? 'waits on the answer to its question' : undefined;
      if (why) skipped.push({ ...item(n), why });
      else {
        const by = carried(n);
        free.push({ ...item(n), ...(by ? { carried: by } : {}) });
      }
    }
    const first = s.leaves.find((n) => n.id === free[0]?.id);
    const top = s.top ? { id: s.top.id, key: s.top.key, title: s.top.title, workspace: s.top.workspace } : null;
    const stream = { top, kindId: s.kindId, running, free: free.slice(0, FREE_MAX), freeMore: Math.max(0, free.length - FREE_MAX), ...(first ? { next: item(first) } : {}), skipped: skipped.slice(0, SKIPPED_MAX), more: Math.max(0, skipped.length - SKIPPED_MAX), ...(s.top && starts.has(s.top.key) ? { start: starts.get(s.top.key)! } : {}) };
    return { stream, place: s.top ? ([horizon(s.top), s.top.rank, s.top.changed, s.top.key] as const) : null };
  });
}

/** Where each initiative laid out stands in the order they start in, by its key: only those with work a builder could take now. */
async function startsOf(db: Db, orgId: string, { streams, nodes, defs }: Lineup): Promise<Map<string, StreamStart>> {
  const tops = streams.filter((s) => s.top);
  if (!tops.length) return new Map();
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const carried = goingAt(await going(db, orgId), byId);
  const builds = (n: Node): boolean => builderTakes(rootOf(defs.get(n.kind_id) ?? {}));
  const parts = streams.flatMap((s) =>
    s.leaves.filter(builds).map((n): OrderPart => {
      const moving = n.holders.length > 0 || n.claim_agent !== null || carried(n.id);
      return { key: n.key, ...(s.top ? { epic: s.top.key } : {}), waits: n.waits, moving, free: !n.blocked && !n.asked };
    }),
  );
  const under = new Map<string, string[]>();
  for (const s of streams) for (const n of s.leaves) for (let at = n.parent_id ? byId.get(n.parent_id) : undefined; at; at = at.parent_id ? byId.get(at.parent_id) : undefined) put(under, at.key, n.key);
  const epics = tops.map((s) => ({ key: s.top!.key, waits: s.top!.waits }));
  const far = await beyond(db, orgId, unknownWaits(parts, under, epics.flatMap((e) => e.waits)));
  const known = new Set(parts.map((x) => x.key));
  const order = startOrder([...parts, ...far.filter((x) => !known.has(x.key))], epics, under);
  const byKey = new Map(nodes.map((n) => [n.key, n]));
  return new Map(order.flatMap((e) => (e.first ? [[e.epic, { parts: e.parts, behind: e.behind, holds: e.holds, first: item(byKey.get(e.first)!), needs: e.needs.flatMap((n) => n.parts) }] as const] : [])));
}

/** Kept lineups, with what each initiative still needs: work outside one may have started since its lineup was kept. */
export async function stillNeeding(db: Db, orgId: string, lined: readonly (readonly StreamNext[])[]): Promise<StreamNext[][]> {
  const started = await startedOf(db, orgId, lined.flat().flatMap((s) => s.start?.needs ?? []));
  return lined.map((streams) => streams.map((s) => (started.size && s.start?.needs.length ? { ...s, start: { ...s.start, needs: s.start.needs.filter((k) => !started.has(k)) } } : s)));
}

/** Whether an initiative may start whole: something in it is free, and nothing it needs is unstarted work outside it. Work under no initiative may start as soon as an item of it is free. */
const startsWhole = (s: StreamNext): boolean => (s.top ? s.start?.needs.length === 0 : s.next !== undefined);

/** A program's answer: the free items of each running initiative, in the initiatives' order; with none running, the first initiative that may start whole. */
export async function programNext(db: Db, orgId: string, kindIds: readonly string[]): Promise<StreamNext[]> {
  return programOf(await streamsNext(db, orgId, kindIds));
}

/** A program's answer, from its initiatives. */
export function programOf(all: readonly StreamNext[]): StreamNext[] {
  const running = all.filter((s) => s.running);
  if (running.length) return running;
  // Where none may start whole, the first with a free item is named with what it needs.
  const first = all.find(startsWhole) ?? all.find((s) => s.next);
  return first ? [first] : [];
}

/** What to hand out next: an initiative with the item it begins at and how much waits behind it, or an item under no initiative. */
export interface Goal {
  readonly goal: Pick<NextItem, 'key' | 'title' | 'workspace'>;
  readonly first: NextItem;
  readonly start?: Pick<StreamStart, 'parts' | 'behind' | 'holds'>;
}

/** The next work to hand out, from a program's initiatives: the first, in the lineup, that runs nothing yet and may start whole. */
export function goalOf(all: readonly StreamNext[]): Goal | undefined {
  const s = all.find((x) => !x.running && startsWhole(x));
  if (!s) return undefined;
  if (s.top && s.start) return { goal: s.top, first: s.start.first, start: { parts: s.start.parts, behind: s.start.behind, holds: s.start.holds } };
  return s.next ? { goal: s.next, first: s.next } : undefined;
}

/**
 * Where each item stands in its program's lineup, by id: the program
 * (its top's kind) and its place in it, parents before their parts. An
 * item in no roadmap tree of these kinds is left out.
 */
export async function placesIn(db: Db, orgId: string, kindIds: readonly string[], itemIds?: readonly string[]): Promise<Map<string, Place>> {
  // Asked for some items, only the lines they sit in are laid out: a place is only ever compared with another's, and the lines keep their order.
  const { streams } = itemIds ? await laidOutAt(db, orgId, kindIds, itemIds) : await laidOut(db, orgId, kindIds);
  return placed(streams);
}

/** The place of every item laid out, first to last. */
function placed(streams: readonly Laid<Spot>[]): Map<string, Place> {
  const out = new Map<string, Place>();
  let at = 0;
  for (const s of streams) {
    const leaves = new Set(s.leaves.map((n) => n.id));
    for (const n of s.all) {
      const skip = leaves.has(n.id) ? undefined : 'its open parts are the work';
      out.set(n.id, { key: n.key, program: s.kindId, at: at++, ...(skip ? { skip } : {}) });
    }
  }
  return out;
}

/**
 * As `placesIn`, for open items already in hand (VAN-3123): only what they
 * do not say is read. That is the open items above them that the reader's
 * read left out, and whether a top with no open part in hand has parts at
 * all. An item under a closed one has no place, so the way up stops there.
 */
export async function placesOf(db: Db, orgId: string, kindIds: readonly string[], items: readonly Omit<Spot, 'parts'>[]): Promise<Map<string, Place>> {
  const inKinds = new Set(kindIds);
  const held = new Set(items.map((i) => i.id));
  const parents = new Set(items.flatMap((i) => i.parent_id ?? []));
  const outside = [...parents].filter((id) => !held.has(id));
  const alone = items.filter((i) => !i.parent_id && inKinds.has(i.kind_id) && !parents.has(i.id)).map((i) => i.id);
  const [above, withParts, known] = await Promise.all([
    outside.length
      ? db.query<Omit<Spot, 'parts'>>(
          `with recursive up(id, parent_id) as (
             select i.id, i.parent_id from items i where i.id = any($1::text[]) and i.class in ('not-started', 'in-progress')
             union select p.id, p.parent_id from up join items p on p.id = up.parent_id where p.class in ('not-started', 'in-progress'))
           select i.id, i.parent_id, i.key, i.kind_id, ${horizonSql('i')} as horizon, i.rank, ${CHANGED} as changed from items i where i.id in (select id from up)`,
          [outside],
        )
      : [],
    alone.length ? db.query<{ id: string }>('select t.id from unnest($1::text[]) t(id) where exists (select 1 from items c where c.parent_id = t.id)', [alone]) : [],
    kinds(db, orgId),
  ]);
  const parted = new Set([...parents, ...above.flatMap((i) => i.parent_id ?? []), ...withParts.map((i) => i.id)]);
  const found = [...items, ...above.filter((i) => !held.has(i.id))].filter((i) => i.parent_id || inKinds.has(i.kind_id));
  return placed(layOut(found.map((i) => ({ id: i.id, parent_id: i.parent_id, key: i.key, kind_id: i.kind_id, horizon: i.horizon, rank: i.rank, changed: i.changed, parts: parted.has(i.id) })), [...new Set(kindIds)], known).streams);
}

/** Where an item stands in its program's lineup, and why it may not start now, when it may not; `at` only orders two places. */
export interface Place {
  readonly key: string;
  readonly program: string;
  readonly at: number;
  readonly skip?: string;
}

/** The kinds of an organization whose items line up as epics and their parts (VAN-3211). */
export async function streamKinds(db: Db, orgId: string): Promise<string[]> {
  // As LINES_UP reads the kind's stored root.
  return (await kinds(db, orgId)).rows.filter((k) => (k.definition.root ?? k.definition.base) === 'roadmap-item').map((k) => k.id);
}

/**
 * Puts the items each program holds in its lineup, in the slots they
 * hold: an item of no program keeps its slot, and one program's items
 * take the slots its items held, first to last. Two programs never mix
 * their orders, which have nothing to compare.
 */
export function inOneOrder<T>(xs: readonly T[], place: (x: T) => { readonly program: string; readonly at: number } | undefined): T[] {
  const groups = new Map<string, T[]>();
  for (const x of xs) {
    const p = place(x);
    if (p) groups.set(p.program, [...(groups.get(p.program) ?? []), x]);
  }
  for (const g of groups.values()) g.sort((a, b) => place(a)!.at - place(b)!.at);
  const taken = new Map<string, number>();
  return xs.map((x) => {
    const p = place(x);
    if (!p) return x;
    const i = taken.get(p.program) ?? 0;
    taken.set(p.program, i + 1);
    return groups.get(p.program)![i]!;
  });
}

/** How many of an initiative's items are free to start, in words. */
export const freeWords = (n: number): string => (n ? `${n} free to start, each with a builder of its own` : 'nothing may start now');

/** What a free item's line says of what carries it: the hub starts one a person started, a run takes one it was started with, and one with neither waits to be handed out. */
export const CARRIED_BY = { go: 'started, so the hub starts it', run: 'a run took it, so that run works it' } as const;

/** What an initiative nobody started still needs from outside it, in words; nothing where it may start whole. */
export function needsWords(s: { readonly running: boolean; readonly start?: Pick<StreamStart, 'needs'> }): string {
  const needs = s.running ? [] : (s.start?.needs ?? []);
  if (!needs.length) return '';
  const more = needs.length - SKIPPED_MAX;
  return `; it does not start whole: it also needs ${needs.slice(0, SKIPPED_MAX).join(', ')}${more > 0 ? `, and ${more} more` : ''}, which nobody started`;
}

/** The answer as lines, each item a titled link: an initiative, each item free to start, and what may not start. */
export function nextLines(ctx: Pick<AppContext, 'config'>, streams: readonly StreamNext[], none: string): string[] {
  if (!streams.length) return [none];
  const link = (x: Pick<NextItem, 'key' | 'title' | 'workspace'>): string => titledLink(x.key, x.title, itemLink(ctx, x.workspace, x.key));
  return streams.flatMap((s) => [
    `  ${s.top ? link(s.top) : 'work under no epic'}${s.running ? '' : ' (no epic is running; the first that may start)'}: ${freeWords(s.free.length + s.freeMore)}${needsWords(s)}`,
    ...s.free.map((x) => `    free ${link(x)}  ${x.state}${x.carried ? `, ${CARRIED_BY[x.carried]}` : ''}`),
    ...(s.freeMore ? [`    and ${s.freeMore} more free${s.top ? `: ${s.top.key}#frontier names each` : ''}`] : []),
    ...s.skipped.map((x) => `    skipped ${link(x)}: ${x.why}`),
    ...(s.more ? [`    and ${s.more} more skipped`] : []),
  ]);
}
