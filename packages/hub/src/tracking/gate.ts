/**
 * The one gate every move passes (VAN-3015). It answers which
 * moves a caller may make from where an item stands, and refuses any other
 * with that same list, so a refusal and the way forward cannot disagree.
 * A lifecycle that does not draw a move makes it impossible.
 */
import { BUILT_IN_ROLES, type JobAct, type LifecycleMove } from '@vantage/model';
import { workspaceById } from '../workspace-by-id.ts';
import type { Db } from '../db/db.ts';
import type { Role } from '../auth/principal.ts';
import { dayOf } from '../day.ts';
import { classOf, rootOf, stateOf, type KindDef } from './kinds.ts';
import type { Ground } from './ground.ts';
import { agentWorker, type EventData, type ItemState } from './state.ts';
import type { Named } from './store.ts';
import { isOwner } from './owner.ts';
import { ACT_WORDS, DELEGATIONS, type PolicyAct, type Standing } from './standing.ts';
import { peopleByAddress } from '../auth/people.ts';
import { levelsOf, openAtCheck, shapeMove, type ShapedMove, type SomeLevels } from './steps.ts';
import { normalAddress } from '../auth/address.ts';
import { closeOnProof, isProofClose } from './proof-close.ts';

/** What the gate knows of the caller. */
export interface Caller {
  readonly userId: string;
  /** A Platform admin or an org reader: they read numbers about every person (VAN-3094). */
  readonly estate?: true;
  readonly teamIds: readonly string[];
  /** Their role in the item's workspace; undefined when they see it only because it names them. */
  readonly role: Role | undefined;
  /** An agent acting for the person (VAN-2009): it holds the person's roles, and never makes a move for people only. */
  readonly agent: boolean;
  /** For an agent: the standing delegation in force that gives it the item (VAN-2010), when one does. */
  readonly standing?: string;
  /** The agent acting for the person, by id, when one is: where self approval is off, it never approves an item it asked for (VAN-2031). */
  readonly agentId?: string;
  /** The item's workspace turns self approval off (`approvals.self_approve: false`, VAN-2031). */
  readonly selfApproveOff?: true;
  /** A background run, a standing delegation's or a routine's (VAN-2010): a headless agent, which never approves (VAN-2031). */
  readonly background?: true;
  /** An automation token: it holds its role and no more, never a right its maker holds as a person (VAN-2014). */
  readonly automation?: true;
  /** A job's agent, signed in by its template's token (VAN-3106): it judges and proposes, and never approves (VAN-3111). */
  readonly job?: true;
  /** What the jobs installed and on in the item's space do (VAN-3134): a move or a state marked with one is open only where it is here. */
  readonly jobs?: readonly JobAct[];
  /** For an agent: a delegation in force that gives it the item was granted by the item's owner, so it holds the owner's role there (VAN-2010, VAN-3071). */
  readonly forOwner?: true;
  /** Who does each step in the item's space (`steps` in its settings, VAN-3135): a move marked with a step takes the gates its level asks for. */
  readonly steps?: SomeLevels;
}

/** The item's kind's moves as the levels of the caller's space shape them (VAN-3135). */
export const shapedMoves = (def: KindDef, caller: Pick<Caller, 'steps'>): ShapedMove[] => {
  const levels = levelsOf(def.steps, caller.steps);
  return def.moves.filter((m) => openAtCheck(def, m, levels.check)).map((m) => shapeMove(m, levels));
};

/** Whether the move or the workspace turns self approval off (VAN-2031). Unset, a person approves their own work and their agents' work. */
export const selfApprovalOff = (move: LifecycleMove, workspaceOff: boolean | undefined): boolean => move.self_approve === false || workspaceOff === true;

/** Who submitted the work an approval judges: the move into its state, or before any move submitted it, the request itself. */
const submitterOf = (item: ItemState): { readonly userId: string | null; readonly agentId: string | null } => item.submitted ?? { userId: item.askerId, agentId: item.askerAgent };

/** The words that name where self approval was turned off. */
const offAt = (move: LifecycleMove): string => (move.self_approve === false ? 'the lane' : 'the space');

/**
 * Why an approval is not this caller's to make, or nothing (VAN-2031). A
 * job's agent and a background run never approve. Anyone else may approve
 * their own submission and their agents', and an agent in a session its
 * person started approves for them, unless the move or the workspace turns
 * self approval off. Then the agent that asked never approves, nobody
 * approves their own submission, and the person who asked still approves
 * what an agent submitted for them.
 */
export function approvalBar(move: ShapedMove, item: ItemState, caller: Caller): string | undefined {
  if (!move.approval) return undefined;
  if (caller.job) return `a job never approves ${item.key}; a person in the role does`;
  // The plan at the agent level: a run under a standing delegation approves it as the agent its person handed the work (VAN-3135).
  if (caller.background && !(move.byStanding && caller.standing)) return `a background run never approves ${item.key}; its person or someone else in the role does`;
  if (!selfApprovalOff(move, caller.selfApproveOff)) return undefined;
  if (caller.agentId && item.askerAgent === caller.agentId) return `the agent that asked for ${item.key} never approves it, because ${offAt(move)} turns self approval off`;
  const sub = submitterOf(item);
  const own = sub.userId === caller.userId && (sub.agentId === null || sub.agentId === caller.agentId);
  if (own) return `${caller.agentId ? 'this agent' : 'you'} submitted the work on ${item.key}, and ${offAt(move)} turns self approval off; someone else in the role approves it`;
  return undefined;
}

/**
 * Why a review by someone other than the worker is not this caller's, or
 * nothing (VAN-3024, VAN-2031). No agent reviews work it or its person's
 * agents held. A person reviews their own work and their agents' work
 * unless the move or the workspace turns self approval off.
 */
export function reviewBar(move: ShapedMove, item: ItemState, caller: Caller): string | undefined {
  // The check at the agent level (VAN-3135): an agent that never held the item, told apart by identity, even when it acts for the same person.
  if (move.agentsOnly) {
    if (!caller.agent) return `${move.label ?? 'this move'} is the check, and this space has a second agent check built work: an agent that never held ${item.key} makes it, never a person`;
    if (!caller.agentId || workedBefore(item, agentWorker(caller.agentId), move.from)) return `${move.label ?? 'this move'} is the check, and an agent that held ${item.key} never checks it; a second agent that never held it does`;
    return undefined;
  }
  if (!move.independent || !workedBefore(item, caller.userId, move.from)) return undefined;
  if (caller.agent) return `${move.label ?? 'this move'} is a review by someone other than the worker, and an agent never reviews work its person or their agents did on ${item.key}`;
  if (selfApprovalOff(move, caller.selfApproveOff)) return `${move.label ?? 'this move'} is a review by someone other than the worker, you or an agent acting for you worked ${item.key}, and ${offAt(move)} turns self approval off`;
  return undefined;
}

/**
 * Whether a person may never make this move on this item themselves, for
 * the rules above: their own submission, or their own work under review,
 * where self approval is off. What a waiting notice and the Desk ask of a
 * person follow it, so they never ask for a move the gate refuses.
 */
export function personBarred(move: ShapedMove, item: ItemState, userId: string, workspaceOff: boolean | undefined): boolean {
  // A step a person never makes at its level: the check by proof or by a second agent (VAN-3135).
  if (move.agentsOnly || move.agents || (move.step && (move.who ?? []).includes('proof'))) return true;
  if (!selfApprovalOff(move, workspaceOff)) return false;
  const sub = submitterOf(item);
  if (move.approval && sub.userId === userId && sub.agentId === null) return true;
  return !!move.independent && workedBefore(item, userId, move.from);
}

/** The workspaces among these that turn self approval off (`approvals.self_approve: false`, VAN-2031). */
export async function selfApprovalOffIn(db: Db, workspaceIds: readonly string[]): Promise<Set<string>> {
  if (!workspaceIds.length) return new Set();
  const ids = [...new Set(workspaceIds)];
  const rows = await Promise.all(ids.map((id) => workspaceById(db, id)));
  // As the database reads `settings->'approvals'->>'self_approve'`: false, written as a word or as text.
  return new Set(rows.flatMap((w) => (w && String((w.settings['approvals'] as Record<string, unknown> | undefined)?.['self_approve']) === 'false' ? [w.id] : [])));
}

/** The people and teams each role the kind declares resolves to. */
export type Members = ReadonlyMap<string, { readonly users: ReadonlySet<string>; readonly teams: ReadonlySet<string> }>;

export interface MoveOption {
  readonly to: string;
  readonly toText: string;
  readonly label: string;
  readonly needs: readonly string[];
  readonly approval: boolean;
  readonly people: boolean;
  /** For agents only (VAN-3063): a person never makes it. */
  readonly agents: boolean;
  readonly independent: boolean;
  /** The class of the state it goes to, so a reader finds the move that finishes it or parks it. */
  readonly toClass?: ItemState['class'];
  /** It goes to the state the kind keeps work set aside in (the shelf). */
  readonly aside?: true;
}

export interface Given {
  readonly note?: string | undefined;
  readonly revision?: string | undefined;
  /** The day the mover attests the work was done, YYYY-MM-DD (VAN-3038). */
  readonly on?: string | undefined;
  /** What the item stands on (VAN-0007): its criteria, the unknowns it waits on, and whether it is stale. */
  readonly ground: Ground;
}

/**
 * Whether a move is a report of work done that may carry the day it was
 * done (VAN-3038): an author's move that needs a note, into a state that
 * waits only on proof, where every move out is the hub's (VAN-3057), or the
 * first stage of a delivery path is reached on evidence (VAN-3059). Report
 * done is one; a drop or a restore is not.
 */
export function attests(def: KindDef, move: LifecycleMove): boolean {
  if (!asksNote(move.needs) || !(move.who ?? ['author']).includes('author')) return false;
  const out = def.moves.filter((m) => m.from === move.to);
  return out.length > 0 && out.every((m) => (m.who ?? []).includes('proof'));
}

const DAY_TEXT = /^\d{4}-\d{2}-\d{2}$/;

/** Whether a move asks for a note, alone or as one of the needs any one of which meets it. */
export const asksNote = (needs: readonly string[] | undefined): boolean => (needs ?? []).some((n) => n.split('|').includes('note'));

/** Whether a move is for people only on this item: always, or where one of its labels holds a value the move names ({ by: [talk] }). */
export function peopleOnly(move: LifecycleMove, labels: Readonly<Record<string, unknown>>): boolean {
  if (typeof move.people !== 'object') return !!move.people;
  return Object.entries(move.people).some(([label, values]) => labels[label] !== undefined && values.includes(String(labels[label])));
}

/** One need as a refusal says it, and the line for a person. */
function needWords(n: string, ground: Ground): { readonly why: string; readonly say: string } {
  if (n.startsWith('label:')) return { why: `label ${n.slice(6)} set first`, say: `Set ${n.slice(6)} first.` };
  if (n.startsWith('link:')) return { why: `a ${n.slice(5)} link first`, say: 'Add the link it needs first.' };
  if (n === 'answered') return { why: `everything it waits on approved, answered, done, or dropped first (${ground.unknowns.join(', ')})`, say: 'Answer what it waits on first.' };
  if (n === 'aligned' && ground.alignment) return { why: "its alignment to change first: it was weighed against its program's lines and goes against one (VAN-3151, read <key>#alignment), so its owner rules, then it is weighed again as it then reads", say: 'It goes against a line. Its owner rules first.' };
  const words: Readonly<Record<string, { why: string; say: string }>> = {
    note: { why: 'a note', say: 'Add a note first.' },
    revision: { why: 'the content revision it is about', say: 'Add the version first.' },
    owner: { why: 'an owner named first (owner: me, an email, or team:<slug>)', say: 'Set an owner first.' },
    scope: { why: 'a scope named first (scope: <id> from the scope tree)', say: 'Set an area first.' },
    criteria: { why: 'a Done when list first: the bullets under a "## Done when" heading in its body are its criteria', say: 'Say what done looks like first.' },
    aligned: { why: 'an alignment first (VAN-3148): its asker is outside this space\'s team, so it is weighed against what the program wrote down before this move; guide#alignment says how, and vantage_item {"actions":[{"item":"<key>","align":{"verdict":"fits","brief":"..."}}]} writes it', say: 'Align it first.' },
    work: { why: 'the work it became named first (VAN-3155): file work that links came-from it, or link what exists as its proof (an item, ticket:<connector>#<key>, a commit, or a release)', say: 'Name the work it becomes first.' },
    cited: { why: 'an alignment against a quoted line first (VAN-3149): a decline an agent makes alone quotes the line and names its record, with align and line', say: 'Quote the line it goes against first.' },
    proof: { why: 'its proof linked first: a commit that names it, or a proof link to what shows it done (an item, ticket:<connector>#<key>, a check, or a release)', say: 'Link its proof first.' },
    ticked: { why: `every line of its Done when ticked with its evidence first (VAN-3135); not yet: ${unticked(ground).join('; ')}`, say: 'Tick every line with its evidence first.' },
  };
  return words[n] ?? { why: n, say: `Add ${n} first.` };
}

/** A need's words with the item's key in the calls they name. */
const keyed = (w: { readonly why: string; readonly say: string }, key: string): { readonly why: string; readonly say: string } => ({ why: w.why.replaceAll('<key>', key), say: w.say });

/** Whether one need, never a choice of several, is met by the item and what the mover gives. */
function met(n: string, item: ItemState, given: Given): boolean {
  if (n === 'note') return !!given.note?.trim();
  if (n === 'revision') return !!given.revision?.trim();
  if (n === 'owner') return !!item.owner;
  if (n === 'scope') return !!item.scope;
  if (n.startsWith('label:')) return item.labels[n.slice(6)] !== undefined;
  if (n.startsWith('link:')) return item.links.some((l) => l.rel === n.slice(5));
  if (n === 'criteria') return given.ground.criteria > 0;
  if (n === 'ticked') return unticked(given.ground).length === 0;
  if (n === 'proof') return item.links.some((l) => l.rel === 'proof');
  if (n === 'answered') return given.ground.unknowns.length === 0;
  // Weighed and it fits; unweighed, only an ask from inside the team passes (VAN-3148).
  if (n === 'aligned') return given.ground.alignment ? given.ground.alignment.verdict === 'fits' : !given.ground.outside;
  // The work a request became (VAN-3155): an item that came from it, or what it names as proof.
  if (n === 'work') return given.ground.became > 0 || item.links.some((l) => l.rel === 'proof');
  if (n === 'cited') return given.ground.alignment?.verdict === 'against' && given.ground.alignment.cited;
  return true;
}

/** The open lines of a Done when that hold up a check (VAN-3135): every one not marked as waiting on a person, as `n. words`. */
export const unticked = (ground: Pick<Ground, 'open'>): string[] => [...ground.open];

/** Resolves the roles a kind declares to the people (by email) and teams (by slug) the organization has. */
export async function membersOf(db: Db, orgId: string, def: KindDef): Promise<Members> {
  const out = new Map<string, { users: Set<string>; teams: Set<string> }>();
  const emails = [...new Set(Object.values(def.roles).flat().filter((w) => !w.startsWith('team:')).map((w) => w.toLowerCase()))];
  const slugs = [...new Set(Object.values(def.roles).flat().filter((w) => w.startsWith('team:')).map((w) => w.slice(5)))];
  const people = await peopleByAddress(db, orgId, emails);
  const teams = slugs.length ? await db.query<{ id: string; slug: string }>('select id, slug from teams where org_id = $1 and slug = any($2::text[])', [orgId, slugs]) : [];
  for (const [role, who] of Object.entries(def.roles)) {
    const m = { users: new Set<string>(), teams: new Set<string>() };
    for (const w of who) {
      if (w.startsWith('team:')) teams.filter((t) => t.slug === w.slice(5)).forEach((t) => m.teams.add(t.id));
      else {
        const id = people.get(normalAddress(w) ?? '');
        if (id) m.users.add(id);
      }
    }
    out.set(role, m);
  }
  return out;
}

function holds(who: string, item: ItemState, caller: Caller, members: Members): boolean {
  switch (who) {
    case 'author':
      return caller.role === 'author';
    case 'holder':
      return item.holders.includes(caller.userId) || standsIn(item, caller);
    case 'asker':
      return item.askerId === caller.userId;
    case 'owner':
      return isOwner(item.owner, caller) || caller.forOwner === true;
    case 'job':
      return caller.job === true;
  }
  const m = members.get(who);
  return !!m && (m.users.has(caller.userId) || caller.teamIds.some((t) => m.teams.has(t)));
}

/**
 * Whether the caller worked the item before the review a move leaves
 * (VAN-3071): they held or claimed it in any other state. A checker who
 * takes the item at the review, and holds it while they check, did not
 * work it; one whose first hold came before the item kept where it was
 * taken counts as having worked it.
 */
export function workedBefore(item: Pick<ItemState, 'workedBy' | 'workedIn'>, userId: string, review: string): boolean {
  if (!item.workedBy.includes(userId)) return false;
  const at = item.workedIn[userId];
  return at === undefined || at !== review;
}

/** Whether the caller stands in for a holder nobody is (VAN-3117): the item's owner, while nobody holds or claims it. */
export function standsIn(item: Pick<ItemState, 'holders' | 'owner'>, caller: Pick<Caller, 'userId' | 'teamIds'>): boolean {
  return item.holders.length === 0 && isOwner(item.owner, caller);
}

/** Whether the caller makes this move into done only by standing in for its holder, so it must say why (VAN-3117). */
function closesForHolder(def: KindDef, move: LifecycleMove, item: ItemState, caller: Caller, members: Members): boolean {
  if (classOf(def, move.to) !== 'done' || !standsIn(item, caller)) return false;
  const who = move.who ?? ['author'];
  return who.includes('holder') && !who.some((w) => w !== 'holder' && holds(w, item, caller, members));
}

/** What a move needs from this caller: its own needs, and a note when they close it for its holder. */
function needsOf(def: KindDef, move: LifecycleMove, item: ItemState, caller: Caller, members: Members): readonly string[] {
  const needs = move.needs ?? [];
  return closesForHolder(def, move, item, caller, members) && !asksNote(needs) ? [...needs, 'note'] : needs;
}

/**
 * The needs of a move the item does not meet yet, before anything is
 * given: each as the kind writes it (`label:size`, `owner`, `note|link:decision`).
 */
export function unmetNeeds(def: KindDef, move: LifecycleMove, item: ItemState, caller: Caller, members: Members, ground: Ground): string[] {
  return moveNeeds(def, move, item, caller, members).filter((n) => !n.split('|').some((x) => met(x, item, { ground })));
}

/** Every need of a move for this mover, met or not, with the hub's own: what a card lists beside a move. */
export const moveNeeds = (def: KindDef, move: LifecycleMove, item: ItemState, caller: Caller, members: Members): readonly string[] => weighed(def, move, needsOf(def, move, item, caller, members));

/**
 * Whether the hub weighs a move (VAN-3148, VAN-3151), whatever its kind
 * draws: an ask accepted, which is a request made work (the move that
 * names its work) or an item taken out of its kind's inbox, and a plan
 * approved.
 */
export function weighs(def: KindDef, move: LifecycleMove): boolean {
  if (move.step === 'plan' || (move.approval === true && classOf(def, move.to) === 'not-started')) return true;
  return rootOf(def) === 'request' ? namesWork(move) : isTriageMove(def, move);
}

/** Whether a move is the one that makes a request work: it needs the work named (VAN-3155). */
export const namesWork = (move: Pick<LifecycleMove, 'needs'>): boolean => (move.needs ?? []).some((n) => n.split('|').includes('work'));

/** A move's needs with the hub's own: a move it weighs needs the item aligned. An item asked from inside and never weighed meets it, so only a refusal and what a move still lacks name it. */
export const weighed = (def: KindDef, move: LifecycleMove, needs: readonly string[] = move.needs ?? []): readonly string[] => (weighs(def, move) && !needs.includes('aligned') ? [...needs, 'aligned'] : needs);

/** Whether a move a job must be installed for is open in the item's space: nothing of it shows where none is (VAN-3134). */
export const jobHere = (move: Pick<LifecycleMove, 'job'>, caller: { readonly jobs?: readonly JobAct[] | undefined }): boolean => !move.job || (caller.jobs ?? []).includes(move.job);

/** Whether the caller may make this move on this item, need aside. */
export function mayMake(move: ShapedMove, item: ItemState, caller: Caller, members: Members): boolean {
  if (!jobHere(move, caller)) return false;
  if (approvalBar(move, item, caller)) return false;
  if (peopleOnly(move, item.labels) && caller.agent) return false;
  if (move.agents && !caller.agent) return false;
  if (reviewBar(move, item, caller)) return false;
  return (move.who ?? ['author']).some((w) => holds(w, item, caller, members));
}

/** Whether the caller may work the item though it names them only: its owner, the person whose agent it is delegated to, or a role the kind declares on a move out of its state. */
export function worksBy(def: KindDef, item: ItemState, caller: Caller, members: Members): boolean {
  if (isOwner(item.owner, caller) || (item.delegate?.userId !== null && item.delegate?.userId === caller.userId) || caller.standing !== undefined) return true;
  return def.moves.some((m) => m.from === item.state && (m.who ?? []).some((w) => !BUILT_IN_ROLES.includes(w) && holds(w, item, caller, members)));
}

const option = (def: KindDef, m: LifecycleMove, item: ItemState, needs: readonly string[]): MoveOption => {
  const to = stateOf(def, m.to);
  return { to: m.to, toText: to?.text ?? m.to, label: m.label ?? `to ${m.to}`, needs: [...needs], approval: !!m.approval, people: peopleOnly(m, item.labels), agents: !!m.agents, independent: !!m.independent, ...(to ? { toClass: to.class } : {}), ...(to?.aside ? { aside: true as const } : {}) };
};

/**
 * Work set aside goes back only to the state it left (VAN-3180): a person's
 * move off the shelf skips no gate, so ready work set aside from triage
 * never comes back ready. Proof's own moves, and a shelf with no way back
 * to where the item was, keep every way out.
 */
function offShelf(def: KindDef, move: LifecycleMove, item: ItemState): boolean {
  if (!stateOf(def, move.from)?.aside || (move.who ?? []).includes('proof')) return true;
  const back = item.enteredFrom;
  return !back || back === move.to || !def.moves.some((m) => m.from === move.from && m.to === back);
}

/** The moves open to this caller from where the item stands. */
export function openMoves(def: KindDef, item: ItemState, caller: Caller, members: Members): MoveOption[] {
  return shapedMoves(def, caller).filter((m) => m.from === item.state && mayMake(m, item, caller, members) && offShelf(def, m, item)).map((m) => option(def, m, item, needsOf(def, m, item, caller, members)));
}

/** How a move reads in one line: `finish → done`, with what it needs. */
export function moveText(o: MoveOption): string {
  return `${o.label} → ${o.to}${o.needs.length ? ` (needs ${o.needs.join(', ')})` : ''}`;
}

export type GateAnswer = { readonly ok: true; readonly move: LifecycleMove } | { readonly ok: false; readonly why: string; readonly open: readonly MoveOption[]; /** The refusal in one short line for a person; `why` keeps the detail an agent needs. */ readonly say: string; /** The rule that closed the move, without the moves open instead. */ readonly reason: string };

/** Lets a move through, or refuses it naming the moves this caller may make instead. */
export function checkMove(def: KindDef, item: ItemState, to: string, caller: Caller, members: Members, given: Given): GateAnswer {
  const open = openMoves(def, item, caller, members);
  const refuse = (why: string, say: string): GateAnswer => ({ ok: false, why: `${why}. ${open.length ? `Open to you from ${item.state}: ${open.map(moveText).join('; ')}` : `No move from ${item.state} is open to you`}`, open, say, reason: why });
  const target = stateOf(def, to);
  if (!target) return refuse(`${def.name} has no state ${to}`, `There is no step called ${to}.`);
  const drawn = shapedMoves(def, caller).filter((m) => m.from === item.state && m.to === to);
  // Finished work closes on its proof from any open state, where no drawn move reaches done and proof is the check here (VAN-3212).
  const move = drawn.find((m) => mayMake(m, item, caller, members)) ?? drawn[0] ?? (levelsOf(def.steps, caller.steps).check === 'proof' ? closeOnProof(def, item, to) : undefined);
  if (!move) return refuse(`the lifecycle draws no move from ${item.state} to ${to}`, `It can't go from ${stateOf(def, item.state)?.text ?? item.state} to ${target.text}.`);
  if (!offShelf(def, move, item)) return refuse(`${item.key} was set aside from ${item.enteredFrom}, and work set aside goes back only to the state it left`, `It goes back to ${stateOf(def, item.enteredFrom ?? '')?.text ?? item.enteredFrom}, where it was.`);
  if (!jobHere(move, caller)) return refuse(`the lifecycle draws no move from ${item.state} to ${to} in this space: it is for a ${move.job} agent installed here, and none is (VAN-3134)`, `It can't go from ${stateOf(def, item.state)?.text ?? item.state} to ${target.text}.`);
  if (isProofClose(move) && caller.job) return refuse(`a job never closes ${item.key}; its holder, its owner, or an author closes it on its proof`, "You can't make this move.");
  if (move.step === 'check' && (move.who ?? []).includes('proof')) return refuse(`${move.label ?? 'this move'} is the check, and here proof makes it (VAN-3135): the hub passes ${item.key} once every line of its Done when is ticked with its evidence, the commits that name it landed, and their pipeline is green. Tick each line with its evidence; nobody presses it`, 'Its proof passes it once every line is ticked.');
  const bar = approvalBar(move, item, caller);
  if (bar) return refuse(`${move.label ?? 'this move'} is an approval, and ${bar}`, 'Someone else has to approve this.');
  const review = reviewBar(move, item, caller);
  if (review) return refuse(review, move.agentsOnly ? 'A second agent has to check this.' : caller.agent ? 'A person has to review this.' : 'Someone who did not work on it has to review it.');
  if (peopleOnly(move, item.labels) && caller.agent) return refuse(`${move.label ?? 'this move'} is for people only; an agent never makes it. Stage it for your person to confirm in one press: {"item": "${item.key}", "suggest": {"move": "${to}", "values": {"note": "<what you would say>"}, "why": {"note": "<why>"}}} (guide#the-triage-job)`, 'Only a person can do this.');
  if (move.agents && !caller.agent) return refuse(`${move.label ?? 'this move'} is for agents only; a person never makes it. An agent acting for someone who may make it does (VAN-3063)`, 'Only an agent can do this.');
  if (!mayMake(move, item, caller, members)) return refuse(`${move.label ?? `the move to ${to}`} is for ${(move.who ?? ['author']).join(' or ')}`, "You can't make this move.");
  if (closesForHolder(def, move, item, caller, members) && !given.note?.trim()) return refuse(`nobody holds ${item.key}, so you ${move.label ?? 'close'} it for its holder as its owner, and that needs a note that says why it is done (VAN-3117)`, 'Say why it is done.');
  // Every need it lacks, named at once, so one answer says all that is missing.
  const lacks = weighed(def, move).filter((n) => !n.split('|').some((x) => met(x, item, given))).map((n) => {
    const choices = n.split('|');
    if (choices.length === 1) return keyed(needWords(n, given.ground), item.key);
    // A choice of needs reads as one: a note or a decision link first.
    const any = choices.map((x) => needWords(x, given.ground).why.replace(/ first\b.*$/, '')).join(' or ');
    return { why: `${any} first`, say: `Add ${any} first.` };
  });
  if (lacks.length) return refuse(`${move.label ?? `the move to ${to}`} needs ${lacks.map((w) => w.why).join('; and ')}`, lacks[0]!.say);
  // Work starts only on ground that still holds (VAN-0007): a stale item is judged before anyone builds it.
  if (given.ground.stale && classOf(def, item.state) === 'not-started' && classOf(def, to) === 'in-progress') return refuse(`${item.key} is stale: what its approval rests on moved since (read ${item.key}#footing), so it cannot start until its owner says it still holds (holds) or sends it back to be shaped`, 'What it rests on changed. Check it still holds first.');
  // A decision that waits on its ground rules first (VAN-0025): the work does not start, and its plan is not approved, until it is ruled.
  if (given.ground.held.length && classOf(def, item.state) === 'not-started' && (move.approval || classOf(def, to) === 'in-progress')) {
    const on = given.ground.held.join(' and ');
    return refuse(`${on} waits on a ruling and would change what ${item.key} rests on, so ${move.approval ? 'approving it' : 'starting it'} waits for that ruling: rule ${on} first, or say ${item.key} stands however it is ruled with holds: {change: "${given.ground.held[0]}"} (guide#a-decision-holds-its-ground)`, `Rule ${on} first: it would change this work.`);
  }
  // A pass with a criterion still open says why in its note (VAN-0007).
  const unmet = given.ground.open;
  if (unmet.length && passes(def, move) && !given.note?.trim()) return refuse(`${item.key} has ${unmet.length === 1 ? 'a criterion' : `${unmet.length} criteria`} of its Done when open (${unmet.join('; ')}); ${move.label ?? 'this move'} with one open needs a note that says why, or tick each with its evidence first`, 'Say why it passes with a criterion still open.');
  if (given.on !== undefined) {
    if (!attests(def, move)) return refuse(`${move.label ?? `the move to ${to}`} takes no day (on); only a report-done move says when the work was done`, 'This step takes no date.');
    const today = dayOf();
    const t = Date.parse(`${given.on}T00:00:00Z`);
    if (!DAY_TEXT.test(given.on) || Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== given.on) return refuse(`on ${given.on} is not a day; give it as YYYY-MM-DD`, 'Give the date as YYYY-MM-DD.');
    if (given.on > today) return refuse(`on ${given.on} is after today, ${today}; the work was done on a day that has come`, "The date can't be in the future.");
  }
  return { ok: true, move };
}

/**
 * Whether a move passes the item as done when its criteria say
 * (VAN-0007): a check's pass, made by someone other than the worker, or a
 * person's or agent's move into done. A move only proof makes reads its
 * proof instead.
 */
export function passes(def: KindDef, move: LifecycleMove): boolean {
  return !!move.independent || move.step === 'check' || (classOf(def, move.to) === 'done' && !(move.who ?? []).includes('proof'));
}

/** Who an item names: its asker, its owner, the person whose agent it is delegated to, its holders, the people and teams an open question asks (VAN-3137), and the people and teams a role on a move out of its state resolves to. */
export function namedBy(def: KindDef, item: ItemState, members: Members): Named[] {
  const out: Named[] = [];
  if (item.askerId) out.push({ kind: 'user', id: item.askerId, why: 'asker' });
  if (item.owner) out.push({ kind: item.owner.kind, id: item.owner.id, why: 'owner' });
  if (item.delegate?.userId) out.push({ kind: 'user', id: item.delegate.userId, why: 'delegate' });
  for (const h of item.holders) out.push({ kind: 'user', id: h, why: 'holder' });
  for (const q of item.questions) for (const o of q.to) out.push({ kind: o.kind, id: o.id, why: 'asked' });
  for (const m of def.moves.filter((x) => x.from === item.state)) {
    for (const role of (m.who ?? []).filter((w) => !BUILT_IN_ROLES.includes(w))) {
      const r = members.get(role);
      r?.users.forEach((id) => out.push({ kind: 'user', id, why: `role:${role}` }));
      r?.teams.forEach((id) => out.push({ kind: 'team', id, why: `role:${role}` }));
    }
  }
  return out;
}

/**
 * What an act is to a standing delegation's policy (VAN-2010): an act a
 * policy may list, work the lifecycle and the claim already judge, a
 * change no policy lists (the agent may only propose it), or a move that
 * stays with people.
 */
export type Act = PolicyAct | 'work' | 'edit' | 'people';

const DAY = 86_400_000;

/**
 * The one act every change to an item of this kind is, for a kind whose
 * items are that act's own: a proposal is how an agent asks for the rest,
 * so it is always open (VAN-3028); every change to a risk is tracking it,
 * and every change to a request is triage (VAN-3029).
 */
export function kindAct(def: KindDef): Act | undefined {
  switch (rootOf(def)) {
    case 'proposal':
      return 'work';
    case 'risk':
      return 'risk';
    case 'request':
      return 'triage';
    default:
      return undefined;
  }
}

/**
 * Whether a state is the kind's inbox (VAN-3071): the start state, not
 * started, with a move on to another state that is not started yet, so
 * what arrives there is sorted before anyone plans or builds it.
 */
export function isInbox(def: KindDef, state: string): boolean {
  const start = def.states[0];
  // Setting work aside on the shelf sorts nothing: a move to an aside state never makes a start state an inbox.
  return start?.id === state && start.class === 'not-started' && def.moves.some((m) => m.from === state && classOf(def, m.to) === 'not-started' && !stateOf(def, m.to)?.aside);
}

/**
 * Whether an item waits on triage: it sits in its kind's start state, not
 * started, and moving it on is the triage act (VAN-3029, VAN-3071). A kind
 * that marks its triage `job: triage` says where the agent sits itself
 * (VAN-3134): its start state is a person's to work, and never this.
 */
export function awaitsTriage(def: KindDef, state: string): boolean {
  if (def.moves.some((m) => m.job) || def.states.some((s) => s.job)) return false;
  const start = def.states[0];
  return start?.id === state && start.class === 'not-started' && (kindAct(def) === 'triage' || isInbox(def, state));
}

/** Moves in the order a person meets them: a move on leads, and a move that parks the item (a duplicate, a decline) follows. */
export function movesOnFirst<M extends { readonly to: string }>(def: KindDef, moves: readonly M[]): M[] {
  const parks = (m: M): number => (classOf(def, m.to) === 'parked' ? 1 : 0);
  return [...moves].sort((a, b) => parks(a) - parks(b));
}

/** Whether a move is triage itself: out of the triage state, into work not yet parked or done. */
export function isTriageMove(def: KindDef, move: { readonly from: string; readonly to: string }): boolean {
  const to = classOf(def, move.to);
  return awaitsTriage(def, move.from) && (to === 'not-started' || to === 'in-progress');
}

/**
 * The acts one event is. `splits` says the same write makes the new item a
 * part of another, so filing it is a split. A move the lifecycle keeps for
 * people, or an approval, is always for people.
 */
export function actsOf(def: KindDef, before: ItemState | undefined, d: EventData, caller: { readonly userId: string; readonly splits?: boolean }): Act[] {
  const own = kindAct(def);
  switch (d.type) {
    case 'created':
      // Filing a request is filing; raising a risk is the risk act.
      return [own && own !== 'triage' ? own : caller.splits ? 'split' : 'file'];
    case 'changed': {
      if (own) return [own];
      const out = new Set<Act>();
      if (d.title !== undefined || d.bodyId !== undefined || d.revision !== undefined) out.add('edit');
      // A size is bookkeeping, set like any work on the item: no policy lists it and no person approves it (VAN-3186).
      for (const k of Object.keys(d.labels ?? {})) out.add(k === 'horizon' ? 'horizon' : k === 'size' ? 'work' : def.labels.find((l) => l.name === k)?.type === 'date' ? 'dates' : 'edit');
      return [...out];
    }
    case 'moved': {
      // Closing finished work on its proof is the work itself (VAN-3212).
      if (d.onProof) return ['work'];
      const move = def.moves.find((m) => m.from === d.from && m.to === d.to);
      // A step's move: its level already said who makes it, at the gate (VAN-3135).
      if (move?.step) return ['work'];
      if ((move && peopleOnly(move, before?.labels ?? {})) || move?.approval) return ['people'];
      // Sorting what arrived in an inbox, short of starting it, is triage (VAN-3071).
      if (!own && isInbox(def, d.from) && d.class !== 'in-progress' && d.class !== 'done') return ['triage'];
      // Accepting a request makes it work in a roadmap, which is filing.
      if (own === 'triage' && move && namesWork(move)) return ['file'];
      if (own) return [own];
      return (d.class === 'done' || d.class === 'parked') && !before?.holders.includes(caller.userId) ? ['close'] : ['work'];
    }
    case 'linked':
    case 'unlinked':
      return [d.rel === 'part-of' ? 'split' : (own ?? 'link')];
    case 'noted':
    case 'note-edited':
    case 'note-retracted':
    case 'measured':
    case 'attested':
    case 'confidence':
    case 'checkpoint':
      return [own ?? 'status'];
    case 'asked':
    case 'reworded':
    case 'withdrawn':
    case 'explained':
      return ['ask'];
    case 'explain-asked':
      // A person's press on a card: it reads, and changes nothing an act guards.
      return [];
    case 'answered':
      return ['people'];
    case 'placed':
    case 'planned':
      return ['order'];
    case 'delegated':
      return ['delegate'];
    case 'assigned':
    case 'scoped':
    case 'erased':
      return [own && d.type !== 'erased' ? own : 'edit'];
    case 'masked':
      // The hub's own guard masks what a source brought in (VANW-909): no one's act.
      return [];
    case 'discarded':
    case 'restored':
      return ['edit'];
    default:
      return ['work'];
  }
}

/** How a policy refusal names the delegation: `delegations/3 from ada@example.com`. */
export const underText = (s: Pick<Standing, 'number'>, grantor: string): string => `${DELEGATIONS}/${s.number} from ${grantor}`;

export type PolicyAnswer = { readonly ok: true } | { readonly ok: false; readonly act: Act; readonly why: string };

/**
 * Lets an agent's act under a standing delegation through, or refuses it
 * (VAN-2010): a listed act passes, and a close only on an item with no
 * proof and no change for the delegation's stated time. An act it lists as
 * never is refused with no proposal offered. Anything else the agent may
 * propose, and a move for people never passes.
 */
export function checkPolicy(acts: readonly Act[], s: Pick<Standing, 'number' | 'policy' | 'quietDays'> & { readonly never?: Standing['never'] }, grantor: string, before: ItemState | undefined, now = Date.now()): PolicyAnswer {
  const under = underText(s, grantor);
  for (const act of acts) {
    if (act === 'work') continue;
    if (act === 'people') return { ok: false, act, why: `that move is for people only: under ${under} an agent never approves, accepts a proposal, grants an exception, or accepts a decision; ask a person to make it` };
    if (act === 'edit') return { ok: false, act, why: `no policy lets an agent change an item's title, body, owner, scope, or labels other than its size, its dates, and its horizon alone; under ${under} you may propose it in a proposal (guide#delegations-and-proposals)` };
    if (s.never?.includes(act)) return { ok: false, act, why: `${under} says you never ${ACT_WORDS[act]}, not even in a proposal; leave it, and tell your person` };
    if (!s.policy.includes(act)) return { ok: false, act, why: `the policy of ${under} does not let you ${ACT_WORDS[act]} alone (it lists ${s.policy.join(', ') || 'nothing'}); you may propose it in a proposal (guide#delegations-and-proposals)` };
    if (act === 'close' && before) {
      const quiet = now - Date.parse(before.updatedAt) >= s.quietDays * DAY;
      if (before.links.some((l) => l.rel === 'proof') || !quiet) return { ok: false, act, why: `under ${under} you close only an item with no proof and no change for ${s.quietDays} days, and ${before.key} ${quiet ? 'has proof' : `changed on ${before.updatedAt.slice(0, 10)}`}; you may propose it in a proposal (guide#delegations-and-proposals)` };
    }
  }
  return { ok: true };
}
