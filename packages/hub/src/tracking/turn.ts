/**
 * Every open item has a next turn (VAN-3129): whose move it is now, worked
 * out from what the item already holds, never stored. In order: the
 * person its state waits on for an answer, and the person an approval out
 * of its state waits on, even while someone holds it; whoever holds or
 * claims it; the job
 * its state waits on (VAN-3134); the items it
 * waits on; the catalog runs it waits on, with who decides each (ORC-1019); the person an open `(person)` line names; a plan
 * that waits on its approval, by whoever the space's plan step names
 * (VAN-3135), saying so when no agent may approve it alone; for work under way
 * with a line a commit or a check meets, the agents acting for its owner
 * (unless the owner held it back); work not started that is delegated, the
 * agents it is delegated to; and otherwise its owner. Shipped work with none
 * of these is an orphan, and says so. The card and the Desk read it from
 * here alone, so they never disagree on whose turn it is (VANR-398).
 */
import type { AppContext } from '../context.ts';
import { lineHow, type Criterion } from './criteria.ts';
import { hasFact } from './facts.ts';
import type { KindDef } from './kinds.ts';
import type { ItemState } from './state.ts';
import { runsWaitedOn, runText } from '../catalog/runs.ts';
import { JOB_WORDS } from '../jobs/triage.ts';
import { levelOf, stepsIn } from './steps.ts';
import { anyCovering } from './standing.ts';

/** What the turn is read from: the item, its kind, and what its card already says of it. */
export interface TurnInput {
  readonly item: ItemState;
  readonly def: Pick<KindDef, 'moves' | 'states' | 'steps'>;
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

/** Who answers the question its state waits on: the roles that move it on, as people where the card names them. */
function answerer(t: TurnInput): string {
  const roles = new Set(t.def.moves.filter((m) => m.from === t.item.state).flatMap((m) => m.who ?? []));
  const named = [...(roles.has('asker') && t.asker ? [t.asker] : []), ...(roles.has('owner') && t.owner ? [t.owner] : [])];
  return named.length ? [...new Set(named)].join(' or ') : `whoever may move it on from ${t.item.state}`;
}

const lineList = (lines: readonly Criterion[]): string => lines.map((c) => `#${c.n}`).join(', ');

/** The person a `(person)` line names, when it names one. */
const namedIn = (c: Criterion): string | undefined => {
  const how = lineHow(c.text);
  return how.how === 'person' ? how.who : undefined;
};

/**
 * Whose the turn is, as a kind: its holder; a person, to answer its
 * question or tick a `(person)` line; the items it waits on; the agents
 * acting for its owner; its owner, to start it, delegate it, or because
 * it is held back from agents; or nobody, for an orphan.
 */
export type Whose = 'holder' | 'person' | 'waits' | 'agents' | 'owner' | 'orphan';

/** Which person a person's turn is: its owner, whoever answers its question, whoever approves it, or those its `(person)` lines name (null for a line that names nobody, which is its owner's). */
export type TurnPerson = { readonly as: 'owner' | 'answerer' | 'approver' } | { readonly as: 'lines'; readonly named: readonly (string | null)[] };

/** An item's next turn: whose it is, in one line, the open items it waits on when those hold it, and which person when it is a person's. */
export interface Turn {
  readonly whose: Whose;
  readonly text: string;
  readonly waits?: readonly string[];
  readonly person?: TurnPerson;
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
  if (person.as === 'lines') return person.named.some((n) => (n === null ? reader.owns : n === reader.email?.toLowerCase()));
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

/** The item's next turn; none for an item done, or parked other than on a question. */
export async function turnOf(ctx: AppContext, t: TurnInput): Promise<Turn | undefined> {
  const { item } = t;
  // A question parks an item and waits on a person, even while its worker still holds it.
  if (item.class !== 'done' && t.def.states.find((st) => st.id === item.state)?.waits) return { whose: 'person', text: `${answerer(t)}, to answer its question`, person: { as: 'answerer' } };
  if (item.class === 'done' || item.class === 'parked') return undefined;
  // Work handed in for approval waits on the approver the same way.
  const approvals = approvalsOut(t);
  if (approvals.length) return { whose: 'person', text: `${approverWords(t, [...new Set(approvals.flatMap((a) => a.who))].filter((r) => r !== 'holder'))}, to ${[...new Set(approvals.map((a) => a.label))].join(' or ')}`, person: { as: 'approver' } };
  if (t.claim) return { whose: 'holder', text: `its holder: ${t.claim}` };
  if (t.holders.length) return { whose: 'holder', text: `its holder: ${t.holders.join(', ')}` };
  const job = t.def.states.find((st) => st.id === item.state)?.job;
  if (job) return { whose: 'agents', text: `${JOB_WORDS[job]} installed in its space, which works it out and moves it on (VAN-3134)` };
  const waits = await waitingOn(ctx, item);
  if (waits.length) return { whose: 'waits', text: `the items it waits on: ${waits.join(', ')}`, waits };
  const runs = await runsWaitedOn(ctx.dbRead, item.orgId, item.links);
  if (runs.length) return { whose: 'waits', text: `the catalog runs it waits on: ${runs.map(runText).join('; ')}`, waits: runs.map((r) => r.target) };
  const open = (t.criteria ?? []).filter((c) => !c.tick);
  const person = open.filter((c) => lineHow(c.text).how === 'person');
  const work = open.filter((c) => lineHow(c.text).how !== 'person');
  if (person.length) {
    const who = [...new Set(person.map((c) => namedIn(c) ?? t.owner ?? 'its owner'))];
    return { whose: 'person', text: `${who.join(', ')}, to tick ${lineList(person)}`, person: { as: 'lines', named: person.map((c) => namedIn(c) ?? null) } };
  }
  const owner = t.owner ?? 'nobody: it has no owner';
  const plan = await planTurn(ctx, t, owner);
  if (plan) return plan;
  // Started work keeps its turn when nobody is on it and it went back to where it starts (VAN-3136).
  const started = item.class === 'in-progress' || (item.class === 'not-started' && item.began !== null);
  if (started && work.length) return item.heldBack ? { whose: 'owner', text: `${owner}: held back from agents, with ${lineList(work)} open`, person: { as: 'owner' } } : { whose: 'agents', text: `the agents acting for ${owner}, to meet ${lineList(work)}` };
  if (started && (await hasFact(ctx.dbRead, item.id, 'orphan'))) return { whose: 'orphan', text: `nobody: an orphan; a release carries every commit, and no line says what is left (${item.key}#criteria)` };
  if (item.class === 'not-started' && item.delegate && !item.heldBack) return { whose: 'agents', text: `the agents it is delegated to, to start it` };
  const theirs = t.owner ? { person: { as: 'owner' as const } } : {};
  return { whose: 'owner', text: item.class === 'not-started' ? `${owner}, to start it or hand it to agents: nobody holds it and it is not delegated` : owner, ...theirs };
}
