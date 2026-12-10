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
 * (unless the owner held it back); a state that only proof moves on, the
 * hub, once that proof arrives; a check, by whoever the space's check step
 * names (VAN-3152); work not started that is delegated, the
 * agents it is delegated to; and otherwise its owner. Shipped work with none
 * of these is an orphan, and says so. The card and the Desk read it from
 * here alone, so they never disagree on whose turn it is (VANR-398).
 */
import type { AppContext } from '../context.ts';
import { dayOf } from '../day.ts';
import type { Criterion } from './criteria.ts';
import { hasFact } from './facts.ts';
import { rootOf, type KindDef } from './kinds.ts';
import type { ItemState } from './state.ts';
import { runsWaitedOn, runText } from '../catalog/runs.ts';
import { recordsWaitedOn, recordText } from './record-waits.ts';
import { JOB_WORDS } from '../jobs/triage.ts';
import { levelOf, stepsIn } from './steps.ts';
import { anyCovering } from './standing.ts';
import { ownerKey, ownerLabels } from './owner.ts';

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

/** The open items it waits on, by key. */
async function waitingOn(ctx: AppContext, item: ItemState): Promise<string[]> {
  const ids = item.links.filter((l) => l.rel === 'waits-on' && !l.target.includes(':')).map((l) => l.target);
  if (!ids.length) return [];
  const rows = await ctx.dbRead.query<{ key: string }>("select key from items where id = any($1::text[]) and class not in ('done', 'parked') order by key", [ids]);
  return rows.map((r) => r.key);
}

/** Whom its open questions ask, by name (VAN-3137). */
async function answerer(ctx: AppContext, item: ItemState): Promise<string> {
  const to = item.questions.flatMap((q) => q.to);
  const labels = await ownerLabels(ctx.dbRead, to);
  const names = [...new Set(to.map((o) => labels.get(ownerKey(o)) ?? 'its person'))];
  return names.length ? names.join(' or ') : 'its person';
}

const lineList = (lines: readonly Criterion[]): string => lines.map((c) => `#${c.n}`).join(', ');

/**
 * Whose the turn is, as a kind: its holder; a person, to answer its
 * question or to approve; the items it waits on; the agents
 * acting for its owner; the hub, when only proof moves it on; its owner,
 * to start it, delegate it, or because it is held back from agents; or
 * nobody, for an orphan.
 */
export type Whose = 'holder' | 'person' | 'waits' | 'agents' | 'proof' | 'owner' | 'orphan';

/** The moves out of its state when every one is made by proof alone: nobody but the hub moves it on. */
function proofOnly(t: TurnInput): readonly string[] {
  const out = t.def.moves.filter((m) => m.from === t.item.state);
  return out.length && out.every((m) => (m.who ?? []).includes('proof')) ? out.map((m) => m.label ?? `move it to ${m.to}`) : [];
}

/** Which person a person's turn is: its owner, whoever answers its question, or whoever approves it. A line of its Done when is never a person's (VAN-3138). */
export type TurnPerson = { readonly as: 'owner' | 'answerer' | 'approver' };

/** An item's next turn: whose it is, in one line, the open items it waits on when those hold it, and which person when it is a person's. */
export interface Turn {
  readonly whose: Whose;
  readonly text: string;
  readonly waits?: readonly string[];
  readonly person?: TurnPerson;
  /** The turn is a checker's, never the worker's: a second agent's check (VAN-3152). */
  readonly checker?: true;
}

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

/** Who approves, in the card's words: its owner and asker by name, any other role by its name. */
function approverWords(t: TurnInput, roles: readonly string[]): string {
  const words = roles.map((r) => (r === 'owner' ? (t.owner ?? 'its owner') : r === 'asker' ? (t.asker ?? 'its asker') : r === 'author' ? 'anyone who writes its space' : `its ${r}`));
  return [...new Set(words)].join(' or ');
}

/**
 * Whose turn a plan that waits on its approval is (VAN-3135): a person's
 * where the space has a person approve plans; else the agents acting for
 * its owner under a standing delegation; else its owner or their agent in
 * a session they start, saying that no delegation lets an agent approve it
 * alone, so it never waits in silence.
 */
async function planTurn(ctx: AppContext, t: TurnInput, owner: string): Promise<Turn | undefined> {
  const { item } = t;
  if (!t.def.moves.some((m) => m.from === item.state && m.step === 'plan')) return undefined;
  if (levelOf('plan', t.def.steps, (await stepsIn(ctx.dbRead, [item.workspaceId])).get(item.workspaceId)) === 'person') return { whose: 'owner', text: `${owner}, to approve its plan: this space has a person approve plans`, person: { as: 'owner' } };
  if (await anyCovering(ctx.dbRead, item)) return { whose: 'agents', text: `the agents acting for ${owner}, to approve its plan under a standing delegation` };
  return { whose: 'owner', text: `${owner}, or their agent in a session they start, to approve its plan: no standing delegation lets an agent approve it alone`, person: { as: 'owner' } };
}

/**
 * Whose turn the check is, where its state draws one (VAN-3152): the hub's
 * where the space checks by proof, a second agent's at agent, and at
 * person the people the move names, who did not work it. Never an orphan.
 */
async function checkTurn(ctx: AppContext, t: TurnInput): Promise<Turn | undefined> {
  const { item } = t;
  const move = t.def.moves.find((m) => m.from === item.state && m.step === 'check');
  if (!move) return undefined;
  const label = move.label ?? `move it to ${move.to}`;
  const level = levelOf('check', t.def.steps, (await stepsIn(ctx.dbRead, [item.workspaceId])).get(item.workspaceId));
  if (level === 'proof') return { whose: 'proof', text: `the hub, to ${label} once every line is ticked and its commits are released: this space checks by proof` };
  if (level === 'agent') return { whose: 'agents', text: `a second agent that never held it, to ${label}: this space has an agent check`, checker: true };
  return { whose: 'person', text: `${approverWords(t, (move.who ?? []).filter((r) => r !== 'holder' && r !== 'proof'))}, to ${label}: this space has a person check`, person: { as: 'approver' } };
}

/** The day a not-started item starts, when that day has not come in the estate's zone (VAN-3140). */
export function startsLater(item: Pick<ItemState, 'class' | 'began' | 'labels'>, today = dayOf()): string | undefined {
  const start = item.labels['start'];
  return item.class === 'not-started' && item.began === null && typeof start === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(start) && start > today ? start : undefined;
}

/** The item's next turn; none for an item done, or parked with no question open. */
export async function turnOf(ctx: AppContext, t: TurnInput): Promise<Turn | undefined> {
  const { item } = t;
  // An open question waits on the person it asks, in any state, even while its worker still holds it (VAN-3137).
  if (item.class !== 'done' && item.questions.length) return { whose: 'person', text: `${await answerer(ctx, item)}, to answer its question`, person: { as: 'answerer' } };
  if (item.class === 'done' || item.class === 'parked') return undefined;
  // Work handed in for approval waits on the approver the same way.
  const approvals = approvalsOut(t);
  // A person's check waits on them the same way, even while its worker still holds it (VAN-3152).
  const check = await checkTurn(ctx, t);
  if (check?.whose === 'person') return check;
  if (approvals.length) return { whose: 'person', text: `${approverWords(t, [...new Set(approvals.flatMap((a) => a.who))].filter((r) => r !== 'holder'))}, to ${[...new Set(approvals.map((a) => a.label))].join(' or ')}`, person: { as: 'approver' } };
  if (t.claim) return { whose: 'holder', text: `its holder: ${t.claim}` };
  if (t.holders.length) return { whose: 'holder', text: `its holder: ${t.holders.join(', ')}` };
  // Before the day it starts, it waits on the date; its owner may start it early (VAN-3140).
  const starts = startsLater(item);
  if (starts) return { whose: 'waits', text: `the day it starts, ${starts}; ${t.owner ?? 'its owner'} may start it early` };
  // A task is a thing a person does (VAN-3135, VAN-3139): its owner's to do and mark done, unless they handed it to agents.
  if (rootOf(t.def) === 'task' && !(item.delegate && !item.heldBack)) return { whose: 'person', text: `${t.owner ?? 'its owner'}, to do it and mark it done`, person: { as: 'owner' } };
  const job = t.def.states.find((st) => st.id === item.state)?.job;
  if (job) return { whose: 'agents', text: `${JOB_WORDS[job]} installed in its space, which works it out and moves it on (VAN-3134)` };
  const waits = await waitingOn(ctx, item);
  if (waits.length) return { whose: 'waits', text: `the items it waits on: ${waits.join(', ')}`, waits };
  const runs = await runsWaitedOn(ctx.dbRead, item.orgId, item.links);
  if (runs.length) return { whose: 'waits', text: `the catalog runs it waits on: ${runs.map(runText).join('; ')}`, waits: runs.map((r) => r.target) };
  const records = await recordsWaitedOn(ctx.dbRead, item.orgId, item.links);
  if (records.length) return { whose: 'waits', text: `the ${records.length === 1 ? 'record' : 'records'} it waits on: ${records.map(recordText).join('; ')}`, waits: records.map((r) => r.ref) };
  const work = (t.criteria ?? []).filter((c) => !c.tick);
  const owner = t.owner ?? 'nobody: it has no owner';
  const plan = await planTurn(ctx, t, owner);
  if (plan) return plan;
  // Started work keeps its turn when nobody is on it and it went back to where it starts (VAN-3136).
  const started = item.class === 'in-progress' || (item.class === 'not-started' && item.began !== null);
  if (started && work.length) return item.heldBack ? { whose: 'owner', text: `${owner}: held back from agents, with ${lineList(work)} open`, person: { as: 'owner' } } : { whose: 'agents', text: `the agents acting for ${owner}, to meet ${lineList(work)}` };
  if (check) return check;
  const proof = proofOnly(t);
  if (proof.length) return { whose: 'proof', text: `the hub, to ${[...new Set(proof)].join(' or ')} once its proof arrives: no person or agent moves it on` };
  if (started && (await hasFact(ctx.dbRead, item.id, 'orphan'))) return { whose: 'orphan', text: `nobody: an orphan; a release carries every commit, and no line says what is left (${item.key}#criteria)` };
  if (item.class === 'not-started' && item.delegate && !item.heldBack) return { whose: 'agents', text: `the agents it is delegated to, to start it` };
  const theirs = t.owner ? { person: { as: 'owner' as const } } : {};
  return { whose: 'owner', text: item.class === 'not-started' ? `${owner}, to start it or hand it to agents: nobody holds it and it is not delegated` : owner, ...theirs };
}
