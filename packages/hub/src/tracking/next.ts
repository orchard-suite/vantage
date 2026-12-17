/**
 * The lineup (VAN-3164 point 3, VAN-3165 point 6): what is next, for an
 * initiative and for a program. Every reader that names a next item calls
 * this: the board, the queue, the program read the chief of staff and the
 * roadmap skill read, the Inbox, and an order's check (VAN-5055).
 *
 * A program's initiatives go horizon first, then place; work under no
 * initiative shares one line of its own, last. Inside an initiative, place orders
 * the parts, at every depth, and a place is horizon, then rank, as every
 * list shows it. An item with open parts is never next; its
 * first open part is. An item that is held, blocked, asks a question, or
 * would start one past its initiative's limit is skipped, and the answer says
 * why. Asked for a program, the answer is the next item of each running
 * initiative (one with an item started or held), in the initiatives' order; with
 * none running, the first initiative that has a next item. The next goal to
 * hand out is the first initiative not running that has a next item: its
 * initiative, or that item where it is under no initiative.
 */
import type { Db } from '../db/db.ts';
import type { AppContext } from '../context.ts';
import { personLabels } from '../auth/people.ts';
import { agentLabels } from '../auth/agents.ts';
import { kindById, type KindDef } from './kinds.ts';
import { horizonOf } from './rank.ts';
import { ASKED, WAITS } from './facts.ts';
import { OPEN_WAIT, WAIT_NAME } from './sql-rules.ts';
import { itemLink, titledLink } from '../text/links.ts';
import type { StreamTop } from './streams.ts';

/** The most skipped items an answer names for one initiative; it counts the rest. */
export const SKIPPED_MAX = 5;

/** An item as the lineup names it. */
export interface NextItem {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly state: string;
  readonly workspace: string;
}

/** An item the order passed over, and why. */
export interface Skipped extends NextItem {
  readonly why: string;
}

/** What one initiative answers. */
export interface StreamNext {
  /** Its initiative, or null for work under no initiative. */
  readonly top: StreamTop | null;
  /** The kind of a line of work under no initiative, which is one per kind. */
  readonly kindId: string;
  /** It has an item started: under way or paused. */
  readonly running: boolean;
  readonly next?: NextItem;
  /** What it passed over before its next item, at most `SKIPPED_MAX`. */
  readonly skipped: readonly Skipped[];
  /** Skipped items past `SKIPPED_MAX`. */
  readonly more: number;
}

/** An open item as the lineup lays it out. */
export interface Node {
  readonly id: string;
  readonly parent_id: string | null;
  readonly key: string;
  readonly title: string;
  readonly state: string;
  readonly class: string;
  readonly kind_id: string;
  readonly workspace: string;
  readonly horizon: string | null;
  readonly rank: string | null;
  readonly updated_at: Date;
  readonly parts: boolean;
  readonly holders: string[];
  readonly claim_agent: string | null;
  readonly blocked: boolean;
  readonly asked: boolean;
  readonly waits: string[];
}

/** Every open item of these kinds' trees: each top of the kinds, and every open part under one, of any kind. */
const TREE = `with recursive t(id) as (
    select i.id from items i where i.org_id = $1 and i.kind_id = any($2::text[]) and i.parent_id is null and i.class in ('not-started', 'in-progress')
    union all select c.id from items c join t on c.parent_id = t.id where c.class in ('not-started', 'in-progress'))
  select i.id, i.parent_id, i.key, i.title, i.state, i.class, i.kind_id, (select w.slug from workspaces w where w.id = i.workspace_id) as workspace,
    i.labels ->> 'horizon' as horizon, i.rank, i.updated_at, exists (select 1 from items c where c.parent_id = i.id) as parts, i.holders,
    case when i.claim_until > now() then i.claim_agent end as claim_agent, ${WAITS} as blocked, ${ASKED} as asked,
    (select coalesce(array_agg(${WAIT_NAME} order by ${WAIT_NAME}), '{}') from item_links l where l.item_id = i.id and l.rel = 'waits-on' and ${OPEN_WAIT}) as waits
  from items i where i.id in (select id from t)`;

/** Place: rank byte by byte, an item with none after the ranked; then newest first, then key, as every list shows them (rank.ts). */
function byPlace(a: Node, b: Node): number {
  if (a.rank !== b.rank) return a.rank === null ? 1 : b.rank === null ? -1 : a.rank < b.rank ? -1 : 1;
  return b.updated_at.getTime() - a.updated_at.getTime() || a.key.localeCompare(b.key, 'en', { numeric: true });
}

/** One initiative laid out in the lineup: its top, and its items with no open part, first to last. */
export interface Laid {
  readonly top: Node | null;
  readonly kindId: string;
  readonly leaves: readonly Node[];
  /** Every item of the initiative, parents before their parts, in the lineup. */
  readonly all: readonly Node[];
}

/** The initiatives of these kinds, in the lineup, each with its items laid out; the path to an item reads the same lines. */
export async function laidOut(db: Db, orgId: string, kindIds: readonly string[]): Promise<{ streams: Laid[]; defs: Map<string, KindDef | undefined>; nodes: Node[] }> {
  const nodes = kindIds.length ? await db.query<Node>(TREE, [orgId, [...kindIds]]) : [];
  const defs = new Map<string, KindDef | undefined>();
  for (const k of new Set(nodes.map((n) => n.kind_id))) defs.set(k, (await kindById(db, k))?.definition);
  const horizon = (n: Node): number => {
    const def = defs.get(n.kind_id);
    const at = ((def && horizonOf(def)) ?? []).indexOf(n.horizon ?? '');
    return at < 0 ? Number.MAX_SAFE_INTEGER : at;
  };
  // A rank is written only against its own horizon (rank.ts), so a place is the horizon, then the rank, at every depth.
  const inPlace = (a: Node, b: Node): number => horizon(a) - horizon(b) || byPlace(a, b);
  const kids = new Map<string, Node[]>();
  for (const n of nodes) if (n.parent_id) kids.set(n.parent_id, [...(kids.get(n.parent_id) ?? []), n]);
  for (const xs of kids.values()) xs.sort(inPlace);
  const walk = (n: Node, all: Node[], leaves: Node[]): void => {
    all.push(n);
    const under = kids.get(n.id) ?? [];
    if (!under.length) leaves.push(n);
    for (const c of under) walk(c, all, leaves);
  };
  const tops = nodes.filter((n) => !n.parent_id).sort(inPlace);
  const streams: Laid[] = [];
  const loose = new Map<string, Node[]>();
  for (const t of tops) {
    if (!t.parts) {
      loose.set(t.kind_id, [...(loose.get(t.kind_id) ?? []), t]);
      continue;
    }
    const all: Node[] = [];
    const leaves: Node[] = [];
    walk(t, all, leaves);
    streams.push({ top: t, kindId: t.kind_id, leaves, all });
  }
  for (const kindId of kindIds) {
    const xs = loose.get(kindId);
    if (xs) streams.push({ top: null, kindId, leaves: xs, all: xs });
  }
  return { streams, defs, nodes };
}

const item = (n: Node): NextItem => ({ id: n.id, key: n.key, title: n.title, state: n.state, workspace: n.workspace });

/** Each initiative of these kinds and its next item, in the lineup. */
export async function streamsNext(db: Db, orgId: string, kindIds: readonly string[]): Promise<StreamNext[]> {
  const { streams, defs, nodes } = await laidOut(db, orgId, kindIds);
  const people = await personLabels(db, nodes.flatMap((n) => n.holders));
  const agents = await agentLabels(db, nodes.map((n) => n.claim_agent));
  const holder = (n: Node): string | undefined => (n.holders.length ? n.holders.map((id) => people.get(id) ?? id).join(', ') : n.claim_agent ? (agents.get(n.claim_agent) ?? 'an agent') : undefined);
  return streams.map((s) => {
    const started = s.leaves.filter((n) => n.class === 'in-progress');
    const running = started.length > 0 || s.leaves.some((n) => holder(n));
    const skipped: Skipped[] = [];
    let next: NextItem | undefined;
    for (const n of s.leaves) {
      const by = holder(n);
      const limit = defs.get(n.kind_id)?.startLimit ?? 0;
      const why = by
        ? `held by ${by}`
        : n.blocked
          ? `waits on ${n.waits.length ? n.waits.join(', ') : 'a ticket or a run'}`
          : n.asked
            ? 'waits on the answer to its question'
            : n.class === 'not-started' && limit && started.length >= limit
              ? `its initiative starts ${limit} item${limit === 1 ? '' : 's'} at a time, and ${started.map((x) => x.key).join(', ')} ${started.length === 1 ? 'is' : 'are'} started`
              : undefined;
      if (!why) {
        next = item(n);
        break;
      }
      skipped.push({ ...item(n), why });
    }
    const top = s.top ? { id: s.top.id, key: s.top.key, title: s.top.title, workspace: s.top.workspace } : null;
    return { top, kindId: s.kindId, running, ...(next ? { next } : {}), skipped: skipped.slice(0, SKIPPED_MAX), more: Math.max(0, skipped.length - SKIPPED_MAX) };
  });
}

/** A program's answer: the next item of each running initiative, in the initiatives' order; with none running, the first initiative that has a next item. */
export async function programNext(db: Db, orgId: string, kindIds: readonly string[]): Promise<StreamNext[]> {
  return programOf(await streamsNext(db, orgId, kindIds));
}

/** A program's answer, from its initiatives. */
export function programOf(all: readonly StreamNext[]): StreamNext[] {
  const running = all.filter((s) => s.running);
  if (running.length) return running;
  const first = all.find((s) => s.next);
  return first ? [first] : [];
}

/** The next item to hand out, from a program's initiatives: the first initiative, in the lineup, that runs nothing yet, and its next item; that initiative is the item, or the item itself where it is under no initiative. */
export function goalOf(all: readonly StreamNext[]): { readonly goal: Pick<NextItem, 'key' | 'title' | 'workspace'>; readonly first: NextItem } | undefined {
  const s = all.find((x) => !x.running && x.next);
  return s?.next ? { goal: s.top ?? s.next, first: s.next } : undefined;
}

/**
 * Where each item stands in its program's lineup, by id: the program
 * (its top's kind) and its place in it, parents before their parts. An
 * item in no roadmap tree of these kinds is left out.
 */
export async function placesIn(db: Db, orgId: string, kindIds: readonly string[]): Promise<Map<string, Place>> {
  const { streams, defs } = await laidOut(db, orgId, kindIds);
  const out = new Map<string, Place>();
  let at = 0;
  for (const s of streams) {
    const started = s.leaves.filter((n) => n.class === 'in-progress').length;
    const leaves = new Set(s.leaves.map((n) => n.id));
    for (const n of s.all) {
      const limit = defs.get(n.kind_id)?.startLimit ?? 0;
      const skip = !leaves.has(n.id) ? 'its open parts are the work' : n.class === 'not-started' && limit && started >= limit ? `its initiative starts ${limit} at a time, and ${started} ${started === 1 ? 'is' : 'are'} started` : undefined;
      out.set(n.id, { key: n.key, program: s.kindId, at: at++, ...(skip ? { skip } : {}) });
    }
  }
  return out;
}

/** Where an item stands in its program's lineup, and why it may not start now, when it may not. */
export interface Place {
  readonly key: string;
  readonly program: string;
  readonly at: number;
  readonly skip?: string;
}

/** The kinds of an organization whose items count in initiatives: each kind with a start limit (VAN-3165). */
export async function streamKinds(db: Db, orgId: string): Promise<string[]> {
  return (await db.query<{ id: string }>("select id from item_kinds where org_id = $1 and coalesce((definition ->> 'startLimit')::int, 0) > 0 order by address", [orgId])).map((r) => r.id);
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

/** The answer as lines, each item a titled link: an initiative, its next item, and what it passed over. */
export function nextLines(ctx: Pick<AppContext, 'config'>, streams: readonly StreamNext[], none: string): string[] {
  if (!streams.length) return [none];
  const link = (x: Pick<NextItem, 'key' | 'title' | 'workspace'>): string => titledLink(x.key, x.title, itemLink(ctx, x.workspace, x.key));
  return streams.flatMap((s) => [
    `  ${s.top ? link(s.top) : 'work under no initiative'}${s.running ? '' : ' (no initiative is running; the first that may start)'}: ${s.next ? `${link(s.next)}  ${s.next.state}` : 'nothing may start now'}`,
    ...s.skipped.map((x) => `    skipped ${link(x)}: ${x.why}`),
    ...(s.more ? [`    and ${s.more} more skipped`] : []),
  ]);
}
