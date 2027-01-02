/**
 * Facts the hub works out about an item and never stores (VAN-3071), the
 * way it works out overdue and due soon (VAN-3025). Each is a filter, a
 * chip, and an outline part, and each reads only what the item and its
 * kind already hold, so no event sets one and none can go stale.
 *
 * - backlog: approved and not started (it stands in a state an approval
 *   leads to), with no go, in no plan, with no open work under it in one,
 *   and with no milestone it works toward (VAN-3211).
 * - stale: approved, open, and something its approval pinned has moved
 *   since (VAN-3111): an item above it, a record, a box, or its standard.
 *   Only a kind that draws an approval has it.
 * - quiet: open, with no activity for the kind's `stale_days`: for an item a
 *   tracker brought, its tracker's own last change (`active_at`).
 * - blocked: open, with a waits-on link to an item that is not done or
 *   parked, to a ticket in another tracker that is not closed, or to a run
 *   in the catalog that has not ended (ORC-1019); or not started before
 *   the day it starts (VAN-3140).
 * - waiting: not done, with a question open on it (VAN-3137): it waits on
 *   the person the question asks, in whatever state it stands.
 * - released: under way in a state proof alone never moves on, nobody
 *   holds it or claims it, and a release carries every commit that names
 *   it: its work shipped and nobody closed it. The close-shipped job fires
 *   on it (VAN-3129), with lines of its Done when open or none. Work its
 *   owner set aside is never released: it waits for them, on the shelf.
 *   A goal, a milestone, or a risk is never released: a commit that names
 *   one is progress toward it, and shipping that commit finishes nothing.
 * - orphan: released, and nothing names whose turn it is (VAN-3129): no open line of its
 *   Done when, no open part, no item it waits on, no question waiting. Its work shipped,
 *   but nobody will move it. `unreported`, its old name, reads the same set.
 * - unproven: done on a person's word (attested or approved), in a state
 *   proof moves on from, and it names proof (a part, an item, a box, a
 *   ticket, a commit, or a pipeline) that has not certified it yet
 *   (VAN-3079). An item that names no proof is never unproven: nothing
 *   more will come, and its grade says so.
 * - freed: not started, nobody holds or claims it, not stale, and it
 *   waited on items now all done or parked, or runs now ended (VAN-0007),
 *   or on the day it starts, which has come (VAN-3140): free to start. It
 *   stays until someone starts it.
 * - unclear: a newcomer could not read its title in its present words,
 *   and no rewrite got past the title judge (VAN-0023): it waits for a
 *   person to retitle it.
 * - needs-look: a request filed with no type, as mail is, that has one
 *   now and holds a blank its type asks (VAN-3163): a person fills it.
 *   Only a kind built on request has it.
 */
import { holdingAsk } from './question-shape.ts';
import type { Db } from '../db/db.ts';
import { NOT_WORK } from '../forecast/not-work.ts';
import { rootOf, type KindDef } from './kinds.ts';
import { goesHolding } from './go.ts';
import { LOOK_TEXT } from './look-shape.ts';
import { NEEDS_LOOK } from './needs-look.ts';
import { ASKED_BY_READER, ASKED_OUTSIDE, OPEN_WAIT, STALE, WAIT_LINKS, WAIT_WORDS, stepPartSql } from './sql-rules.ts';

export const FACTS = ['backlog', 'stale', 'quiet', 'blocked', 'waiting', 'freed', 'released', 'orphan', 'unproven', 'unclear', 'needs-look'] as const;
export type Fact = (typeof FACTS)[number];

/** Whether a word names a fact. */
export const isFact = (v: string): v is Fact => (FACTS as readonly string[]).includes(v);

/** The fact a word names, the old `unreported` as `orphan` (VAN-3129); none for a word that names no fact. */
export const factNamed = (v: string): Fact | undefined => (v === 'unreported' ? 'orphan' : isFact(v) ? v : undefined);

/** The states of a kind its backlog is read in: not started, and reached by an approval. */
export function backlogStates(def: Pick<KindDef, 'states' | 'moves'>): string[] {
  return def.states.filter((s) => s.class === 'not-started' && def.moves.some((m) => m.to === s.id && m.approval)).map((s) => s.id);
}

/** Whether proof moves any of a kind's items, so a release could ship one reported done. */
const provedBy = (def: Pick<KindDef, 'moves'>): boolean => def.moves.some((m) => (m.who ?? []).includes('proof'));

/** Whether a person can make one of a kind's items done in a state proof moves on to another done state, so it can wait on proof while done. */
const certifiedBy = (def: Pick<KindDef, 'states' | 'moves'>): boolean => {
  const done = new Set(def.states.filter((st) => st.class === 'done').map((st) => st.id));
  return [...done].some((st) => def.moves.some((m) => m.to === st && !(m.who ?? []).includes('proof')) && def.moves.some((m) => m.from === st && done.has(m.to) && (m.who ?? []).includes('proof')));
};

/** Whether a kind draws an approval, so its items pin a footing (VAN-3111). */
const approves = (def: Pick<KindDef, 'moves'>): boolean => def.moves.some((m) => m.approval);

/** Whether a kind's items are work a release can finish: a goal, a milestone, or a risk a commit names is not (VAN-3129). */
const shipsAsWork = (def: Pick<KindDef, 'base' | 'root'>): boolean => !(NOT_WORK as readonly string[]).includes(rootOf(def) ?? '');

/** The facts a kind's items can have: backlog when an approval leads to a state not started, stale when it draws an approval, quiet when the kind sets its days, released and orphan when proof moves it and it is work, unproven when a person can make it done where proof moves it on, and needs-look on a request, and blocked and waiting always. */
export function factsOf(def: Pick<KindDef, 'states' | 'moves' | 'staleDays' | 'base' | 'root'>): Fact[] {
  return FACTS.filter((f) => (f === 'backlog' ? backlogStates(def).length > 0 : f === 'stale' ? approves(def) : f === 'quiet' ? def.staleDays !== undefined : f === 'orphan' || f === 'released' ? provedBy(def) && shipsAsWork(def) : f === 'unproven' ? certifiedBy(def) : f === 'needs-look' ? rootOf(def) === 'request' : true));
}

/** Whether the item's state waits only on proof: it has moves out, and every one is a proof move. */
const WAITS_ON_PROOF = "(exists (select 1 from jsonb_array_elements(k.definition -> 'moves') mo where mo ->> 'from' = i.state) and not exists (select 1 from jsonb_array_elements(k.definition -> 'moves') mo where mo ->> 'from' = i.state and not coalesce(mo -> 'who' ? 'proof', false)))";

/** A commit proof link with no release proof link for the same repository and commit; each commit's release pattern is worked out once, not once for every link it is compared with. */
const UNRELEASED = `exists (select 1 from item_links c cross join lateral (select 'release:' || m[1] || '@%@' || m[2] as released from regexp_match(c.target, '^commit:(.+)@([0-9a-f]+)@[^@]+$') as m) x where c.item_id = i.id and c.rel = 'proof' and c.target like 'commit:%' and not exists (select 1 from item_links r where r.item_id = i.id and r.rel = 'proof' and r.target like x.released))`;

/** The item names proof: a part that is not a step (VAN-3139), an item toward it, or a proof link of any kind. */
const NAMES_PROOF = `(exists (select 1 from item_links p where p.item_id = i.id and p.rel = 'proof') or exists (select 1 from items c where c.parent_id = i.id and c.class <> 'parked' and not ${stepPartSql('i.id')}) or exists (select 1 from item_links t where t.rel = 'toward' and t.target = i.id))`;

/** Whether proof moves the item on from its state to another done state: it is done on a person's word, and proof certifies it. The states proof moves on from are read once for every kind, never once an item. */
const PROOF_MOVES_ON = "(i.kind_id, i.state) in (select pk.id, mo ->> 'from' from item_kinds pk cross join jsonb_array_elements(pk.definition -> 'moves') mo where coalesce(mo -> 'who' ? 'proof', false) and exists (select 1 from jsonb_array_elements(pk.definition -> 'states') st where st ->> 'id' = mo ->> 'to' and st ->> 'class' = 'done'))";

/** Done on a person's word where proof moves it on, and it names proof that has not certified it (VAN-3079). */
const UNPROVEN = `(i.class = 'done' and i.grade in ('attested', 'approved') and ${PROOF_MOVES_ON} and ${NAMES_PROOF})`;

const OPEN = "i.class not in ('done', 'parked')";

/** A newcomer read the item's present title and failed it (VAN-0023): a title that passed or was rewritten has a passing read in its own words. */
const UNCLEAR = '(exists (select 1 from title_reads r where r.target_id = i.id and r.title = i.title and not r.pass))';

/** The item (aliased `i`) names a day it starts; false, never null, when it names none. */
const START_DAY = "coalesce(i.labels ->> 'start' ~ '^\\d{4}-\\d{2}-\\d{2}$', false)";

/**
 * The item (aliased `i`) waits on the date (VAN-3140): it names a day it
 * starts that has not come in the estate's zone, and nobody started it. A
 * person who starts it early, or finishes it, clears the wait; the day
 * stays on it.
 */
export const DATE_WAIT = `(${START_DAY} and i.labels ->> 'start' > hub_today() and i.class = 'not-started' and i.began is null)`;

/** The item's person started it past the wait `l` (VAN-3211), so that no longer holds it. */
export const PASSED = "coalesce(i.go -> 'past' ? l.target, false)";

/** The item (aliased `i`) waits on an item that is not done or parked, on a ticket in another tracker that is not closed, on a catalog run that has not ended, on a record not ruled, or on the day it starts. A wait its person started it past no longer holds it (VAN-3211). The blocked fact and the agent queue read this one rule. */
export const WAITS = waitsSql();

/** The item (aliased `i`) cannot go on now: it waits, or it asks its person. A builder has nothing to do on it until that ends. */
export const CANNOT_GO_ON = `(${holdingAsk('i')} or ${WAITS})`;

/** The waits rule, leaving out a wait on the item whose id is `beside`: what still holds the item once that one closes. */
export function waitsSql(beside?: string): string {
  return `((${DATE_WAIT} and not coalesce(i.go ? 'past', false)) or exists (select 1 from ${WAIT_LINKS} l where l.item_id = i.id${beside ? ` and l.target <> ${beside}` : ''} and not ${PASSED} and ${OPEN_WAIT}))`;
}

/** One thing an item waits on, as a reader is told of it. */
export interface OpenWait {
  readonly name: string;
  /** The reader may see it; one they may not is never named to them. */
  readonly seen: boolean;
}

/** SQL for every open wait that holds an item (aliased `i`), by name; `visible` is the reader's own condition on an item aliased `i`. A wait on what is no item is seen with the item. */
export const openWaits = (visible: string): string =>
  `(select coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'seen', x.seen) order by x.name), '[]'::jsonb) from (
      select ${WAIT_WORDS} as name, not exists (select 1 from items t where t.id = l.target) or exists (select 1 from items i where i.id = l.target and ${visible}) as seen
        from ${WAIT_LINKS} l where l.item_id = i.id and not ${PASSED} and ${OPEN_WAIT}) x)`;

/** The open items that wait on this one and on nothing else open: what closing it frees, by key. */
export async function freesOnClose(db: Db, itemId: string): Promise<{ readonly key: string; readonly title: string; readonly held: boolean }[]> {
  return db.query<{ key: string; title: string; held: boolean }>(`select i.key, i.title, (i.claim_run is not null and i.claim_until > now()) as held from items i where i.class not in ('done', 'parked') and exists (select 1 from item_links l0 where l0.item_id = i.id and l0.rel = 'waits-on' and l0.target = $1) and not ${waitsSql('$1')} order by i.key`, [itemId]);
}

/** Work on the item (aliased `i`) started: it stands under way, or it was and went back when nobody held it (VAN-3136). The agent queue and the turn read this one rule. */
export const STARTED = "(i.class = 'in-progress' or (i.class = 'not-started' and i.began is not null))";

/** Nobody holds the item (aliased `i`) and no claim on it is live. */
export const UNCLAIMED = "(i.holders = '[]'::jsonb and not (i.claim_until is not null and i.claim_until > now()))";

/** A question is open on the item (aliased `i`) (VAN-3137): the person it asks has the turn. */
export const ASKED = `(i.class <> 'done' and ${holdingAsk('i')})`;

/** All that is open on the item (aliased `i`) is steps someone does: it waits for an act, never an answer. */
export const ON_STEP = `(${ASKED} and not exists (select 1 from jsonb_array_elements(i.questions) q where not coalesce((q ->> 'step')::boolean, false)))`;

/** An answer waits to start the item (aliased `i`), and nobody started it since (answer-go.ts). */
export const ANSWER_WAITS = "(i.answer ? 'go' and i.go is null and i.class in ('not-started', 'in-progress'))";

/** The item (aliased `i`, its kind `k`) stands in a state its lifecycle marks: set aside, or started and at rest. */
export const marked = (mark: 'aside' | 'rest'): string => `exists (select 1 from jsonb_array_elements(k.definition -> 'states') ms where ms ->> 'id' = i.state and coalesce((ms ->> '${mark}')::boolean, false))`;

/** The item's kind (aliased `k`) is work a release can finish, the rule `shipsAsWork` reads from a kind. */
export const SHIPS_AS_WORK = `(coalesce(k.root, '') <> all(array[${NOT_WORK.map((r) => `'${r}'`).join(', ')}]))`;

/** Shipped work nobody closed (VAN-3129): work a release can finish, open, not set aside by its owner, nobody at it, and a release carries every commit that names it. Landed work is progress, not a start (VAN-3136), so an item nobody ever held counts too. */
const RELEASED = `(${OPEN} and ${SHIPS_AS_WORK} and not ${WAITS_ON_PROOF} and ${UNCLAIMED} and not ${marked('aside')} and exists (select 1 from item_links c where c.item_id = i.id and c.rel = 'proof' and c.target like 'commit:%') and not ${UNRELEASED})`;

/** A state with a gate out: an approval, a check, or a review by someone who did not work it, whose turn names who makes it (VAN-3152). */
export const AT_A_GATE = "exists (select 1 from jsonb_array_elements(k.definition -> 'moves') mg where mg ->> 'from' = i.state and (coalesce((mg ->> 'approval')::boolean, false) or mg ->> 'step' = 'check' or coalesce((mg ->> 'independent')::boolean, false)))";

/** The parts of an item, `of`, that are still open: what is left of it is in them, whatever its own commits shipped. */
export const openPartsOf = (of: string): string => `select c.id, c.key, c.number from items c where c.parent_id = ${of} and c.class not in ('done', 'parked')`;

/** Something on the item (aliased `i`, its kind `k`) says what is left of it: an open line of its Done when, an open part, a wait, or a gate out of its state. */
export const LEFT_NAMED = `(coalesce(i.open_lines, 0) > 0 or exists (${openPartsOf('i.id')}) or ${WAITS} or ${AT_A_GATE})`;

/** Shipped work with no next turn (VAN-3129): released, no question open, and nothing on it says what is left. */
const ORPHAN = `(${RELEASED} and not ${ASKED} and not ${LEFT_NAMED})`;

/** Free to start: not started, nobody at it, not stale, and every item it waits on done or parked, with at least one wait that ended well (VAN-0007, VAN-3156), or the day it starts has come (VAN-3140). */
const FREED = `(i.class = 'not-started' and ${UNCLAIMED} and not ${WAITS} and not ${STALE} and (${START_DAY} or exists (select 1 from item_links l where l.item_id = i.id and l.rel = 'waits-on' and (exists (select 1 from catalog_runs cr where l.target like 'run:%' and cr.run_id = split_part(l.target, '#', 2) and cr.state = 'succeeded') or exists (select 1 from decisions d where l.target like 'record:%' and d.id = substr(l.target, 8) and d.status = 'accepted') or exists (select 1 from items w where w.id = l.target)))))`;

/** The item stands in its kind's inbox, as the gate reads one: its first state, not started, with a move on to another state not started. */
const IN_INBOX = `(i.class = 'not-started' and i.state = k.definition -> 'states' -> 0 ->> 'id' and exists (select 1 from jsonb_array_elements(k.definition -> 'moves') im join jsonb_array_elements(k.definition -> 'states') ib on ib ->> 'id' = im ->> 'to' where im ->> 'from' = i.state and ib ->> 'class' = 'not-started'))`;

/** A request from someone who does not write the space, or whose lane is weighed, that nobody has answered (VAN-3214): the one item that is asked "Should we do this?". */
export const INCOMING = `(${IN_INBOX} and (${ASKED_BY_READER} or ${ASKED_OUTSIDE}))`;

/** Not started, and the way on from its state is an approval or a check (VAN-5043): nobody builds it until it has that yes. */
export const UNAPPROVED = `(i.class = 'not-started' and ${AT_A_GATE})`;

/** An open go holds the item (aliased `i`), its own or its parent's: it is started, and the hub starts it when its turn comes. */
const IN_LINE = `exists ${goesHolding('i.id')}`;

/**
 * Where an item stands for a person who wants to start work (VAN-5084),
 * each item in exactly one:
 * - ready: nothing is in its way, and nobody is on it.
 * - blocked: it waits on something open, by the one waits rule, on an answer to a question open on it, or on the approval that lets it be built.
 * - moving: it is under way, someone holds it or claims it, or it is started and in line.
 * - incoming: a request from outside the team, not answered yet.
 * - aside: dropped, or set aside by its owner.
 * - done.
 */
export const READINESS = ['ready', 'blocked', 'moving', 'incoming', 'aside', 'done'] as const;
export type Readiness = (typeof READINESS)[number];

/** Whether a word names where an item stands. */
export const isReadiness = (v: string): v is Readiness => (READINESS as readonly string[]).includes(v);

/** Where the item (aliased `i`, its kind `k`) stands, as one word: the rule its kept facts are worked out by (item-facts.ts), which every page reads as `READINESS_SQL`. */
export const READINESS_RULE = `(case when i.class = 'done' then 'done' when i.class = 'parked' or ${marked('aside')} then 'aside' when ${INCOMING} then 'incoming'
  when (i.class = 'in-progress' and not ${marked('rest')}) or not ${UNCLAIMED} or ${IN_LINE} then 'moving' when ${WAITS} or ${ASKED} or ${UNAPPROVED} then 'blocked' else 'ready' end)`;


/** The condition a list of items (aliased `i`, its kind `k`) adds to hold only the items with a fact. */
export function factWhere(fact: Fact): string {
  switch (fact) {
    case 'backlog':
      return `(i.class = 'not-started' and exists (select 1 from jsonb_array_elements(k.definition -> 'moves') mv where mv ->> 'to' = i.state and coalesce((mv ->> 'approval')::boolean, false)) and i.plan_id is null and i.go is null and not exists (select 1 from item_above pa join item_rows pd on pd.id = pa.item_id where pa.above_id = i.id and pd.plan_id is not null and pd.class not in ('done', 'parked')) and not exists (select 1 from item_links tw where tw.item_id = i.id and tw.rel = 'toward'))`;
    case 'stale':
      return STALE;
    case 'quiet':
      return `(${OPEN} and k.definition ? 'staleDays' and i.active_at < now() - make_interval(days => (k.definition ->> 'staleDays')::int))`;
    case 'blocked':
      return `(${OPEN} and ${WAITS})`;
    case 'waiting':
      return ASKED;
    case 'freed':
      return FREED;
    case 'released':
      return RELEASED;
    case 'orphan':
      return ORPHAN;
    case 'unproven':
      return UNPROVEN;
    case 'unclear':
      return UNCLEAR;
    case 'needs-look':
      return NEEDS_LOOK;
  }
}

/** A fact as a person says it. */
export const FACT_TEXT: Readonly<Record<Fact, string>> = { backlog: 'Backlog', stale: 'Stale', quiet: 'Quiet', blocked: 'Blocked', waiting: 'Waits on a person', freed: 'Free to start', released: 'Released', orphan: 'Orphan', unproven: 'Awaits proof', unclear: 'Unclear title', 'needs-look': LOOK_TEXT };

/** What a fact means for a kind, in one line, for an outline or a refusal. */
export function factMeaning(def: Pick<KindDef, 'states' | 'moves' | 'staleDays'>, fact: Fact): string {
  switch (fact) {
    case 'backlog':
      return `in ${backlogStates(def).join(' or ')}, in no plan, not started, and toward no milestone`;
    case 'stale':
      return 'approved, and something it rests on moved since';
    case 'quiet':
      return `open with no activity for ${def.staleDays} days`;
    case 'blocked':
      return 'open and waiting on an item or a ticket that is not closed, a catalog run that has not ended, or the day it starts';
    case 'waiting':
      return 'a question is open on it, and it waits on the person it asks';
    case 'freed':
      return 'not started, unheld, its waits all closed or the day it starts come';
    case 'released':
      return 'under way, nobody holds it, and a release carries every commit that names it';
    case 'orphan':
      return 'under way, nobody holds it, a release carries every commit that names it, no gate waits on anyone, and nothing names whose turn it is';
    case 'unproven':
      return 'done on a person\'s word, and the proof it names has not certified it yet';
    case 'unclear':
      return 'a newcomer could not read its title, and no rewrite passed the title judge; a person retitles it';
    case 'needs-look':
      return 'a request filed with no type, as mail is, where something its type asks is still blank; a person fills it';
  }
}

/** Whether one item has a fact now, read the way a list reads it. */
export async function hasFact(db: Db, itemId: string, fact: Fact): Promise<boolean> {
  const rows = await db.query<{ n: number }>(`select 1 as n from items i join item_kinds k on k.id = i.kind_id where i.id = $1 and ${factWhere(fact)}`, [itemId]);
  return rows.length > 0;
}

/** What an agent that lets go of shipped work with no next turn is told, with the calls that give it one. */
export async function orphanHint(db: Db, itemId: string, key: string): Promise<string> {
  if (!(await hasFact(db, itemId, 'orphan'))) return '';
  return `; ${key} is an orphan: a release carries every commit that names it, and nothing names whose turn it is, so nothing will move it. If your part is done, report it: vantage_item {"actions":[{"item":"${key}","move":"<its report-done state>","note":"what shipped"}]} (its moves are on its card). If work is left, write it as lines of its Done when, so its next turn is named`;
}
