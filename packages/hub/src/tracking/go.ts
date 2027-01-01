/**
 * A go (VAN-3211 point 12, VAN-5041 points 6 to 8): a person's start, as
 * one fact on the item. It holds who gave it, when, the conversation it
 * came from, and what they said. Running a plan gives one to every piece
 * of its work a builder takes, and to each that joins while it runs; a
 * person's Start on one item gives that item its own; a `handout` gives
 * one to each item it names. A go is an event (`go`), and taking it back
 * is one too (`go-off`). What the check keeps on it as it carries the item
 * (whose move it is, how often it was tried, what holds it) is a third
 * (`go-kept`), so its history says who changed what.
 *
 * The check (go-check.ts) carries every open item that has a go. It
 * imports nothing of the store, so a page or a metric reads these rules
 * without it.
 */
import { hostedConversation, type Principal } from '../auth/principal.ts';
import { inHand } from '../sprout/chat-step.ts';
import type { NewsLine } from './wake-words.ts';

/** Whose move an open item with a go is, as its check keeps it: a run's, the person's machine's, the person's, the hub's while only proof moves it, or a fuse's or a yes's while one holds it (VAN-3200, starters.ts). */
export const MOVES = ['run', 'machine', 'person', 'proof', 'held'] as const;
export type GoMove = (typeof MOVES)[number];

/** What a `go` event says: who gave it and what they said; the fold stamps when. */
export interface GoGiven {
  /** The person who gave it, by id. A plan that runs gives its work a go as the person who ran it. */
  readonly by: string;
  /** Where it was given: a Sprout conversation (`sprout:<id>`) or an agent run on a person's machine (`run:<id>`). */
  readonly from?: string;
  /** What the person said, in their words. */
  readonly words?: string;
  /** The running plan that gave it, by id; none for a start outside a plan. */
  readonly plan?: string;
  /** The agent template the item runs on; none runs it on its person's own agents and machine. */
  readonly seat?: string;
  /** The builder it is there, by the name the estate's shed declares; none is the item's own default where it starts. */
  readonly builder?: string;
  /** A session's own claim outside a plan (VAN-3172): its session works it, and the check never starts it. */
  readonly walkIn?: true;
  /** Started past what it waits on then: it starts while it waits. A wait linked later holds it. */
  readonly past?: true;
  /** A `handout` gave it (VAN-3172 point 2): the run it came from builds it, so that run is never woken with its news. */
  readonly handed?: true;
}

/** What the check or a person keeps on a go as the item is carried; `null` clears a fact. */
export interface GoKept {
  readonly move?: GoMove | null;
  /** How often its run stopped with nothing gained between (VAN-5041 point 11). */
  readonly tries?: number | null;
  /** The limit that holds its start (VAN-3200): a fuse, a lock, or `right`, the yes it waits for (VAN-2045). */
  readonly held?: string | null;
  /** Its person paused it: it starts only when they start it again. */
  readonly paused?: boolean;
}

/** A go as the item keeps it. */
export interface Go extends Omit<GoGiven, 'past'> {
  /** What it waited on when its person started it past that, by target: none of these holds it any more. */
  readonly past?: readonly string[];
  readonly at: string;
  /** The position of the event that gave it: a start the check made before it belongs to an earlier go. */
  readonly position: number;
  readonly move?: GoMove;
  readonly tries?: number;
  readonly held?: string;
  readonly paused?: true;
}

/** The go a `go` event gives: a new one, so whatever the check kept on the last is gone. `waits` is what the item waits on now, which a start past its waits goes past. */
export function goGiven({ past, ...d }: GoGiven, at: string, position: number, waits: readonly string[]): Go {
  return { ...d, ...(past ? { past: waits } : {}), at, position };
}

/** The links of an item that say what it waits on, less each wait its person started it past. */
export const waitsLeft = <L extends { readonly rel: string; readonly target: string }>(item: { readonly links: readonly L[]; readonly go: Go | null }): L[] =>
  item.links.filter((l) => l.rel === 'waits-on' && !item.go?.past?.includes(l.target));

/** A go with what the check or a person kept on it. */
export function goKept(go: Go, d: GoKept): Go {
  const out: Record<string, unknown> = { ...go };
  for (const [k, v] of Object.entries(d)) {
    if (k === 'type') continue;
    if (v === null || v === false || v === undefined) delete out[k];
    else out[k] = v;
  }
  return out as unknown as Go;
}

/** Where a go was given: a Sprout conversation in the hub, or an agent run on a person's machine. */
export type GoFrom = { readonly conversation: string } | { readonly run: string };

const SPROUT = 'sprout:';
const RUN = 'run:';

/** The `from` of a go for what a principal writes from, or none when it writes from neither. A session on a machine is named by its run, whatever conversation it works: its items are found, and it is woken, by that run. */
export function fromLabel(p: Pick<Principal, 'conversation' | 'run'>): string | undefined {
  const conversation = p.run ? hostedConversation(p.run) : p.conversation;
  if (conversation) return `${SPROUT}${conversation}`;
  if (p.run) return `${RUN}${p.run}`;
  return undefined;
}

/** Where a go was given, from its `from`. */
export function fromOf(v: unknown): GoFrom | undefined {
  if (typeof v !== 'string') return undefined;
  if (v.startsWith(SPROUT) && v.length > SPROUT.length) return { conversation: v.slice(SPROUT.length) };
  if (!v.startsWith(RUN) || v.length === RUN.length) return undefined;
  const run = v.slice(RUN.length);
  const conversation = hostedConversation(run);
  return conversation ? { conversation } : { run };
}

/** Where a go runs its item when it names no agent template. */
export const MACHINE = 'machine';
/** Where a go runs its item: the agent template it names, or its person's machine. */
export const seatOf = (go: Pick<GoGiven, 'seat'> | null | undefined): string => (go?.seat?.trim() ? go.seat.trim() : MACHINE);

/**
 * What a pass found on the work one conversation started, in three parts.
 * A woken turn tells its person two of them: what shipped, and what waits
 * on them. What runs next is for the agent alone, to act on: the order of
 * work is the person's, and they read it on the hub (VAN-3186 point 4).
 */
export interface GoNews {
  readonly shipped: readonly string[];
  readonly next: readonly string[];
  readonly waits: readonly string[];
  /** What is new in it, one line for each thing, as the chat shows its person. */
  readonly lines?: readonly NewsLine[];
  /** What waits on its person now, each by what it is and never by its words: a question by its id. A later pass that finds the same thing has nothing new to say of it. */
  readonly ids?: readonly string[];
}

/** The roots whose items no builder takes: a person works them, or nobody builds them. */
export const NOT_BUILDERS = ['task', 'people-work', 'follow-up', 'request', 'unknown', 'order', 'plan', 'goal', 'milestone', 'insight', 'proposal', 'risk'] as const;

/** Whether a builder takes work built on this shipped kind: never a person's own work, a plan, or a request. */
export const builderTakes = (root: string | null | undefined): boolean => !(NOT_BUILDERS as readonly string[]).includes(root ?? '');

/**
 * Whether the reader may press Start on a row that names an item
 * (VAN-5084): they write its space, and a builder takes its kind. The
 * press starts it, or asks someone who may start builders there. A
 * list of work and an item's blocker row ask this one rule, and the press
 * itself is judged by the hub again.
 */
export const handsOut = (p: { readonly module?: unknown }, role: string | undefined, root: string | null | undefined): boolean => !p.module && role === 'author' && builderTakes(root);

/** SQL: the item aliased `g` is open and has a go. */
export const GO_OPEN = `(g.go is not null and g.class in ('not-started', 'in-progress'))`;
/** SQL: the item aliased `g` has a go its own session works, never the check (VAN-3172). */
export const WALKED_IN = `coalesce((g.go ->> 'walkIn')::boolean, false)`;

/** SQL: the start of the item aliased `a` stands: someone gave it a go nobody paused, no yes holds it, and nothing about it asks its person. */
export const goStands = (a: string): string =>
  `coalesce(${a}.go is not null and not coalesce((${a}.go ->> 'walkIn')::boolean, false) and not coalesce((${a}.go ->> 'paused')::boolean, false) and coalesce(${a}.go ->> 'held', '') <> 'right' and coalesce(${a}.go ->> 'move', '') <> 'person', false)`;

/** An item whose run stops this many times with nothing gained between goes to its person (VAN-5041 point 11). */
export const TRIES = 2;

/**
 * The work one conversation started, carried and told as one: the work one
 * person started in a running plan, a session's own walk-in, or each
 * person's starts from one place on one seat. A plan's work can have more
 * than one giver: a yes from someone who may start builders in an item's
 * space starts it as theirs (start-asks.ts). The check reads a group whole, so its news says when
 * the last of it is done (VAN-5041 point 15).
 */
export function groupKey(go: Pick<GoGiven, 'by' | 'from' | 'plan' | 'seat' | 'walkIn'>, id: string): string {
  if (go.plan) return `plan:${go.plan}|${go.by}`;
  if (go.walkIn) return `walk:${go.from ?? id}`;
  return `go:${go.by}|${go.from ?? ''}|${go.seat ?? ''}`;
}

/** SQL for `groupKey` of the item aliased `a`. */
export const groupOf = (a: string): string =>
  `(case when ${a}.go ? 'plan' then 'plan:' || (${a}.go ->> 'plan') || '|' || (${a}.go ->> 'by') when coalesce((${a}.go ->> 'walkIn')::boolean, false) then 'walk:' || coalesce(${a}.go ->> 'from', ${a}.id) else 'go:' || (${a}.go ->> 'by') || '|' || coalesce(${a}.go ->> 'from', '') || '|' || coalesce(${a}.go ->> 'seat', '') end)`;

/** SQL for the started work of the item aliased `a` as a page shows it: `groupOf`, with a running plan's work whole, whoever gave it. */
export const shownGroup = (a: string): string => `(case when ${a}.go ? 'plan' then 'plan:' || (${a}.go ->> 'plan') else ${groupOf(a)} end)`;

/** SQL for the line behind a full limit, over items aliased `g`: the go given last goes first (VAN-3211). The check starts items in this order, and a page counts places in it. */
export const LINE_ORDER = `(g.go ->> 'at') desc nulls last, g.id`;

/** How long a run that went quiet has to come back before its item starts again. */
export const NUDGE_MINUTES = 10;

/**
 * SQL for whether a conversation a Start opened on the item (aliased `i`)
 * is live: a turn runs there or waits on its person, or a message waits to
 * begin one, on a machine that sleeps too. One that rests is not.
 */
export const START_LIVE = `exists (select 1 from sprout_conversations lc where lc.org_id = i.org_id and lc.item_id = i.id and lc.works = 'start' and ${inHand('lc')}
  and (lc.state in ('working', 'waiting') or exists (select 1 from sprout_queue lq where lq.conversation_id = lc.id and lq.state in ('queued', 'taken'))))`;

/**
 * SQL for whether a builder is at the item (aliased `g`) that has a go: no
 * question is open on it, and a live agent claim holds it or a part of
 * it, or the check started it in the last `NUDGE_MINUTES` and nothing ended
 * that start since: no run let go of it, it did not fail, its person did
 * not pause it, and no new go was given. So a builder on its way counts
 * before it claims. The builders limit and the telemetry read this one rule.
 */
export const AT_WORK = `(jsonb_array_length(g.questions) = 0
  and ((g.claim_until > now() and g.claim_agent is not null)
       or exists (select 1 from item_links pl join items pt on pt.id = pl.item_id where pl.rel = 'part-of' and pl.target = g.id and pt.claim_until > now() and pt.claim_agent is not null)
       or (g.go is not null and not coalesce((g.go ->> 'paused')::boolean, false)
           and exists (select 1 from item_events t where t.item_id = g.id and t.type = 'told' and t.data -> 'started' ? g.id and t.at > now() - make_interval(mins => ${NUDGE_MINUTES})
                    and t.position > (g.go ->> 'position')::bigint
                    and not exists (select 1 from item_events v where v.item_id = g.id and v.type = 'told' and v.position > t.position and v.data -> 'failed' ? g.id)
                    and not exists (select 1 from item_events r where r.item_id = g.id and r.type in ('released', 'run-ended') and r.position > t.position)))))`;

/** SQL for the same rule on an item under another alias. */
export const atWork = (a: string): string => `exists (select 1 from items g where g.id = ${a}.id and ${AT_WORK})`;

/** How far up an item's parents a go that holds it is looked for. */
export const GO_DEPTH = 6;

/**
 * SQL for the ids of the items with an open go that hold the item whose
 * id is the SQL `id`: the item itself, or an item it is a part of. A page
 * and a list read this one rule, so both say the same of an item in line.
 */
export const goesHolding = (id: string): string =>
  `(with recursive up (id, depth) as (select ${id}::text, 0 union select pl.target, up.depth + 1 from item_links pl join up on pl.item_id = up.id where pl.rel = 'part-of' and up.depth < ${GO_DEPTH})
    select g.id from items g where g.id in (select id from up) and ${GO_OPEN})`;
