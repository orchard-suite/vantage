/**
 * Every open item has a next turn (VAN-3129): whose move it is now, worked
 * out from what the item already holds, never stored. In order: the
 * person an open question on it asks (VAN-3137), and the person an approval out
 * of its state waits on, even while someone holds it; whoever holds or
 * claims it; the job
 * its state waits on (VAN-3134); a task's owner, who does it (VAN-3139); the items it
 * waits on; the catalog runs it waits on, with who decides each (ORC-1019); a plan
 * that waits on its approval, by whoever the space's plan step names
 * (VAN-3135), saying so when no agent may approve it alone; for work under way
 * with a line a commit or a check meets, the agents acting for its owner
 * (unless the owner held it back), and so while a commit made for it waits to
 * be merged; a state that only proof moves on, the
 * hub, once that proof arrives; a check, by whoever the space's check step
 * names (VAN-3152); for started work, its open parts; work not started that is delegated, the
 * agents it is delegated to; and otherwise its owner. Shipped work with none
 * of these is an orphan, and says so. The card and the Desk read it from
 * here alone, so they never disagree on whose turn it is (VANR-398).
 */
import type { AppContext } from '../context.ts';
import { oneByOne, type TurnReads } from './turn-reads.ts';
import { dayOf } from '../day.ts';
import type { Criterion } from './criteria.ts';
import { rootOf, type KindDef } from './kinds.ts';
import type { ItemState } from './state.ts';
import { runText } from '../catalog/runs.ts';
import { recordText } from './record-waits.ts';
import { JOB_WORDS } from '../jobs/triage.ts';
import { levelOf } from './steps.ts';
import { ownerKey } from './owner.ts';
import type { Owner } from './state.ts';
import type { GoMove } from './go.ts';
import { moverOf, type Mover } from './mover.ts';
import { questionMoving } from './question-shape.ts';
import { selfStartDay } from './plan-auto.ts';
import { reviewOpen } from './review-shape.ts';
import { bodyNeeded, ruled, type Guess } from './ask-rules.ts';

/** What the turn is read from: the item, its kind, and what its card already says of it. */
export interface TurnInput {
  readonly item: ItemState;
  readonly def: Pick<KindDef, 'moves' | 'states' | 'steps' | 'base' | 'root'>;
  readonly owner: string | null;
  readonly asker: string | null;
  readonly holders: readonly string[];
  readonly claim?: string | undefined;
  readonly criteria?: readonly Criterion[] | undefined;
}

/** Whom its open questions ask, by name (VAN-3137). */
async function answerer(r: TurnReads, item: ItemState): Promise<string> {
  const open = item.questions.filter((q) => !q.gate && !q.helped);
  const all = open.length ? open : item.questions;
  const to = all.flatMap((q) => q.to);
  const labels = await r.labels(to);
  const names = [...new Set(to.map((o) => labels.get(ownerKey(o)) ?? 'its person'))];
  // Every approver answers for themselves, so each is waited for (VAN-3155 point 8).
  return names.length ? names.join(all.every((q) => q.approval) ? ' and ' : ' or ') : 'its person';
}

const lineList = (lines: readonly Criterion[]): string => lines.map((c) => `#${c.n}`).join(', ');

const commitList = (shas: readonly string[]): string => `commit${shas.length === 1 ? '' : 's'} ${shas.map((s) => s.slice(0, 9)).join(', ')}`;

/**
 * Whose the turn is, as a kind: its holder; a person, to answer its
 * question or to approve; the items it waits on; the agents
 * acting for its owner; the hub, when only proof moves it on; its owner,
 * to start it, delegate it, or because it is held back from agents; or
 * nobody, for an orphan. A request nobody has on a service desk is its
 * desk's, to take (VAN-5108).
 */
export type Whose = 'holder' | 'person' | 'waits' | 'agents' | 'proof' | 'owner' | 'orphan' | 'desk';

/** The moves out of its state when every one is made by proof alone: nobody but the hub moves it on. */
function proofOnly(t: TurnInput): readonly string[] {
  const out = t.def.moves.filter((m) => m.from === t.item.state);
  return out.length && out.every((m) => (m.who ?? []).includes('proof')) ? out.map((m) => m.label ?? `move it to ${m.to}`) : [];
}

/** Which person a person's turn is: its owner, whoever answers its question, or whoever approves it, and who that is; none when nobody is. A line of its Done when is never a person's (VAN-3138). */
export type TurnPerson = { readonly as: 'owner' | 'answerer' | 'approver'; readonly who: Owner | null };

/** An item's next turn: whose it is, in one line, the open items it waits on when those hold it, and which person when it is a person's. */
export interface Turn {
  readonly whose: Whose;
  readonly text: string;
  readonly waits?: readonly string[];
  readonly person?: TurnPerson;
  /** The turn is a checker's, never the worker's: a second agent's check (VAN-3152). */
  readonly checker?: true;
  /** The turn is a job's that the hub runs by itself, whether or not anybody owns the item (VAN-3134). */
  readonly job?: true;
  /** The turn is its plan's approval, never the worker's (VAN-3135). */
  readonly plan?: true;
  /** Who moves next and since when, by the one fold (ORC-4026). */
  readonly mover: Mover;
  /** Why the hub named the owner when nothing else moves it, before the rules read it. */
  readonly guess?: Guess;
  /** The standing rule of what may wait on a person that made this the turn, by id (ask-rules.ts); absent when none refused it. */
  readonly ruled?: string;
  /** The turn as it stood before the rule, in its words. */
  readonly asked?: string;
}

/**
 * Whether the turn is carried on, by design, by something other than the
 * run that worked the item: proof or a wait the hub watches, a person who
 * answers, approves, or checks it, a second agent's check, or its plan's
 * approval. A run that let go of an item at such a turn finished its part;
 * at any other it left work behind (VANW-1410).
 */
export const handedOn = (t: Pick<Turn, 'whose' | 'person' | 'checker' | 'plan'>): boolean =>
  t.whose === 'proof' || t.whose === 'waits' || !!t.checker || !!t.plan || (t.whose === 'person' && t.person?.as !== 'owner');

/** A turn before the fold names its mover. */
type Whose_ = Omit<Turn, 'mover'>;

/** What the reader is to an item: whether they own it, answer its question, or make an approval out of its state, and their address. */
export interface TurnReader {
  readonly owns: boolean;
  readonly answers: boolean;
  readonly approves: boolean;
  readonly email: string | null;
}

/** Whether the turn is the reader's to take: what puts an item on their Desk (VANR-398). */
export function turnIsReaders(turn: Turn | undefined, reader: TurnReader): boolean {
  const person = turn?.person;
  if (!person) return false;
  return { owner: reader.owns, answerer: reader.answers, approver: reader.approves }[person.as];
}

/** The moves out of its state that approve or refuse it, made by a person in a role other than its holder's; a plan or a check step is the space's to give (VAN-3135). */
function approvalsOut(t: TurnInput): { readonly label: string; readonly who: readonly string[] }[] {
  return t.def.moves.filter((m) => m.from === t.item.state && m.approval && !m.step && (m.who ?? []).some((r) => r !== 'holder' && r !== 'proof' && r !== 'job')).map((m) => ({ label: m.label ?? `move it to ${m.to}`, who: m.who ?? [] }));
}

/** Who approves, as one person or team: its owner where a role names it, else its asker, else its owner. */
function approverOf(t: TurnInput, roles: readonly string[]): Owner | null {
  if (!roles.includes('owner') && roles.includes('asker') && t.item.askerId) return { kind: 'user', id: t.item.askerId };
  return t.item.owner;
}

/** Who approves, in the card's words: its owner and asker by name, any other role by its name. */
function approverWords(t: TurnInput, roles: readonly string[]): string {
  const words = roles.map((r) => (r === 'owner' ? (t.owner ?? 'its owner') : r === 'asker' ? (t.asker ?? 'its asker') : r === 'author' ? 'anyone who writes its space' : r === 'lead' ? 'a lead of its space' : `its ${r}`));
  return [...new Set(words)].join(' or ');
}

/**
 * Whose turn a plan that waits on its approval is (VAN-3135): a person's
 * where the space has a person approve designs; else the agents acting for
 * its owner under a standing delegation; else its owner or their agent in
 * a session they start, saying that no delegation lets an agent approve it
 * alone, so it never waits in silence.
 */
async function planTurn(r: TurnReads, t: TurnInput, owner: string): Promise<Whose_ | undefined> {
  const { item } = t;
  if (!t.def.moves.some((m) => m.from === item.state && m.step === 'plan')) return undefined;
  if (levelOf('plan', t.def.steps, await r.steps(item)) === 'person') return { whose: 'owner', text: `${owner}, to approve its design: this space has a person approve designs`, person: { as: 'owner', who: item.owner }, plan: true };
  if (await r.covered(item)) return { whose: 'agents', text: `the agents acting for ${owner}, to approve its design under a standing delegation`, plan: true };
  return { whose: 'owner', text: `${owner}, or their agent in a session they start, to approve its design: no standing delegation lets an agent approve it alone`, person: { as: 'owner', who: item.owner }, plan: true, guess: 'plan' };
}

/**
 * Whose turn the check is, where its state draws one (VAN-3152): the hub's
 * where the space checks by proof, a second agent's at agent, and at
 * person the people the move names, who did not work it. Never an orphan.
 */
async function checkTurn(r: TurnReads, t: TurnInput): Promise<Whose_ | undefined> {
  const { item } = t;
  const move = t.def.moves.find((m) => m.from === item.state && m.step === 'check');
  if (!move) return undefined;
  const label = move.label ?? `move it to ${move.to}`;
  const level = levelOf('check', t.def.steps, await r.steps(item));
  if (level === 'proof') return { whose: 'proof', text: `the hub, to ${label} once every line is ticked and its commits are released: this space checks by proof` };
  if (level === 'agent') return { whose: 'agents', text: `a second agent that never held it, to ${label}: this space has an agent check`, checker: true };
  const roles = (move.who ?? []).filter((r) => r !== 'holder' && r !== 'proof');
  return { whose: 'person', text: `${approverWords(t, roles)}, to ${label}: this space has a person check`, person: { as: 'approver', who: approverOf(t, roles) } };
}

/** The day a not-started item starts, when that day has not come in the estate's zone (VAN-3140). */
export function startsLater(item: Pick<ItemState, 'class' | 'began' | 'labels'>, today = dayOf()): string | undefined {
  const start = item.labels['start'];
  return item.class === 'not-started' && item.began === null && typeof start === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(start) && start > today ? start : undefined;
}

/** The move the check keeps on a started item that nobody works now (VAN-3211, VAN-5049); none for one a claim holds, which its worker moves. */
const goMoveOf = (t: Pick<TurnInput, 'item' | 'claim'>): GoMove | undefined => (t.claim || (t.item.class !== 'not-started' && t.item.class !== 'in-progress') ? undefined : t.item.go?.move);

/** A started item's turn, from the move its check keeps: the person who started it, a run, their machine, or the hub while only proof moves it or a limit holds its start (VAN-3200). */
function goTurn(t: TurnInput): Whose_ | undefined {
  const move = goMoveOf(t);
  const go = t.item.go;
  if (!move || !go) return undefined;
  const mine = t.item.owner?.kind === 'user' && t.item.owner.id === go.by;
  const by = mine && t.owner ? t.owner : 'the person who started it';
  if (move === 'person') return { whose: 'owner', text: `${by}, to do the steps it waits on`, person: { as: 'owner', who: { kind: 'user', id: go.by } }, guess: 'go' };
  if (move === 'machine') return { whose: 'agents', text: `the machine of ${by}, which starts it` };
  if (move === 'run') return { whose: 'agents', text: 'the run the hub starts on it' };
  if (move === 'proof') return { whose: 'proof', text: 'the hub, as the proof it waits on arrives: no person or agent moves it on' };
  if (go.held === 'right') return { whose: 'waits', text: 'whoever may start builders in its space, who is asked for a yes to start it' };
  if (go.held === 'review') return { whose: 'waits', text: `the answer of ${by} to what its plan's check would change` };
  return { whose: 'waits', text: 'the hub, which starts it once the limit that holds it lets go' };
}

/** An item a waiting decision holds waits on its ruling. */
const heldTurn = (held: readonly string[]): Whose_ => ({ whose: 'waits', text: `the ruling of ${held.join(', ')}: ${held.length === 1 ? 'it would change' : 'each would change'} what it is built on (guide#a-decision-holds-its-ground)`, waits: [...held] });

/** Whose turn it is, before the fold names its mover. */
async function whoseTurn(r: TurnReads, t: TurnInput): Promise<Whose_ | undefined> {
  const { item } = t;
  // An open question waits on the person it asks, in any state, even while its worker still holds it (VAN-3137).
  const q = questionMoving(item);
  if (item.class !== 'done' && q) return { whose: 'person', text: `${await answerer(r, item)}, ${q.step ? 'to do its step' : q.gate ? 'to say yes to its start, or not now' : item.questions.every((x) => x.approval) ? (item.questions.every((x) => x.approval!.draft !== undefined) ? 'to approve a reply' : 'to approve or decline it') : 'to answer its question'}`, person: { as: 'answerer', who: q.to[0] ?? item.owner } };
  // A finished plan waits on its owner to look at what shipped, and holds nothing while it waits (VAN-3211).
  if (item.class === 'done' && reviewOpen(item.review)) return { whose: 'person', text: `${t.owner ?? 'its owner'}, to review it`, person: { as: 'owner', who: item.owner }, guess: 'review' };
  if (item.class === 'done' || item.class === 'parked') return undefined;
  const go = goTurn(t);
  if (go) return go;
  // A waiting decision that holds work not started comes before its approval: the approval would approve what the ruling may change (VAN-0025).
  const held = await r.heldBy(item);
  if (held.length && item.class === 'not-started') return heldTurn(held);
  // Work handed in for approval waits on the approver the same way.
  const approvals = approvalsOut(t);
  // A person's check waits on them the same way, even while its worker still holds it (VAN-3152).
  const check = await checkTurn(r, t);
  if (check?.whose === 'person') return check;
  if (approvals.length) {
    const roles = [...new Set(approvals.flatMap((a) => a.who))].filter((r) => r !== 'holder');
    return { whose: 'person', text: `${approverWords(t, roles)}, to ${[...new Set(approvals.map((a) => a.label))].join(' or ')}`, person: { as: 'approver', who: approverOf(t, roles) } };
  }
  // An open wait holds it the same way, even while a session holds it: that session is its waiter, and resumes it when the wait ends (ORC-1021).
  const waits = await r.waitingOn(item);
  if (waits.length) return { whose: 'waits', text: `the items it waits on: ${waits.join(', ')}`, waits };
  const runs = await r.runsWaitedOn(item);
  if (runs.length) return { whose: 'waits', text: `the catalog runs it waits on: ${runs.map(runText).join('; ')}`, waits: runs.map((r) => r.target) };
  const ships = await r.shipsWaitedOn(item);
  if (ships.length) return { whose: 'waits', text: `${ships.map((s) => s.text).join('; ')}`, waits: ships.map((s) => s.target) };
  const records = await r.recordsWaitedOn(item);
  if (records.length) return { whose: 'waits', text: `the ${records.length === 1 ? 'record' : 'records'} it waits on: ${records.map(recordText).join('; ')}`, waits: records.map((r) => r.ref) };
  if (held.length) return heldTurn(held);
  if (t.claim) return { whose: 'holder', text: `its holder: ${t.claim}` };
  if (t.holders.length) return { whose: 'holder', text: `its holder: ${t.holders.join(', ')}` };
  // A plan that starts by itself waits for its day, and so does what it holds: nobody is asked to start either (VAN-3211).
  const day = item.class === 'not-started' ? (selfStartDay(item) ?? (await r.planDay(item))) : undefined;
  if (day) return { whose: 'waits', text: day > dayOf() ? `the day it starts by itself, ${day}, once the hub has checked it that morning; ${t.owner ?? 'its owner'} may start it early` : 'the hub, which checks it today and then starts it' };
  // Before the day it starts, it waits on the date; its owner may start it early (VAN-3140).
  const starts = startsLater(item);
  if (starts) return { whose: 'waits', text: `the day it starts, ${starts}; ${t.owner ?? 'its owner'} may start it early` };
  const mine = { as: 'owner' as const, who: item.owner };
  // A task is a thing a person does (VAN-3135, VAN-3139): its owner's to do and mark done, unless they handed it to agents.
  if (rootOf(t.def) === 'task' && !(item.delegate && !item.heldBack)) return { whose: 'person', text: `${t.owner ?? 'its owner'}, to do it and mark it done`, person: mine };
  const job = t.def.states.find((st) => st.id === item.state)?.job;
  if (job) return { whose: 'agents', job: true, text: `${JOB_WORDS[job]} installed in its space, which works it out and moves it on (VAN-3134)` };
  if (!item.owner && rootOf(t.def) === 'request' && (await r.desk(item))) return { whose: 'desk', text: 'the people on its service desk: nobody has taken it yet' };
  const work = (t.criteria ?? []).filter((c) => !c.tick);
  const owner = t.owner ?? 'nobody: it has no owner';
  const plan = await planTurn(r, t, owner);
  if (plan) return plan;
  // Started work keeps its turn when nobody is on it and it went back to where it starts (VAN-3136).
  const started = item.class === 'in-progress' || (item.class === 'not-started' && item.began !== null);
  if (started && work.length) return item.heldBack ? { whose: 'owner', text: `${owner}: held back from agents, with ${lineList(work)} open`, person: mine } : { whose: 'agents', text: `the agents acting for ${owner}, to meet ${lineList(work)}` };
  // Every line met, and a commit made for it not merged: what is left is to merge it (VANW-1456).
  const unmerged = started && t.criteria?.length ? await r.unmerged(item) : [];
  if (unmerged.length) return item.heldBack ? { whose: 'owner', text: `${owner}: held back from agents, with ${commitList(unmerged)} not merged`, person: mine } : { whose: 'agents', text: `the agents acting for ${owner}, to merge ${commitList(unmerged)}, or finish it if that work was dropped` };
  if (check) return check;
  const proof = proofOnly(t);
  if (proof.length) return { whose: 'proof', text: `the hub, to ${[...new Set(proof)].join(' or ')} once its proof arrives: no person or agent moves it on` };
  // What is left of started work with open parts is in them: each has a turn of its own, and nobody is asked about the whole.
  const parts = started ? await r.openParts(item) : [];
  if (parts.length) return { whose: 'waits', text: `its open parts: ${parts.join(', ')}`, waits: parts };
  if (started && (await r.orphan(item))) return { whose: 'orphan', text: `nobody: an orphan; a release carries every commit, and no line says what is left (${item.key}#criteria)` };
  if (item.class === 'not-started' && item.delegate && !item.heldBack) return { whose: 'agents', text: `the agents it is delegated to, to start it` };
  const theirs = t.owner ? { person: mine } : {};
  return { whose: 'owner', text: item.class === 'not-started' ? `${owner}, to start it or hand it to agents: nobody holds it and it is not delegated` : owner, ...theirs, guess: 'rest' };
}

/** The item's next turn and who moves next by the one fold; none for an item done, or parked with no question open. */
export async function turnOf(ctx: AppContext, t: TurnInput, r: TurnReads = oneByOne(ctx)): Promise<Turn | undefined> {
  const raw = await whoseTurn(r, t);
  if (!raw) return undefined;
  const { item } = t;
  // What may wait on a person is the rules' to say (ask-rules.ts): a turn one refuses is never a person's.
  const body = bodyNeeded(item, t.def) ? await r.body(item) : undefined;
  const by = ruled(raw, { item, def: t.def, owner: t.owner ?? 'its owner', ...(body !== undefined ? { body } : {}) });
  const turn: Whose_ = by.rule ? { ...by.turn, ruled: by.rule.id, asked: raw.text } : raw;
  const claimedAt = t.claim ? ((await r.newest(item, 'claim')) ?? item.updatedAt) : undefined;
  const move = goMoveOf(t);
  const go = move ? { move, at: (await r.newest(item, 'move')) ?? item.go?.at ?? item.stateSince } : undefined;
  return { ...turn, mover: moverOf({ item, turn, claimedAt, go }) };
}
