/**
 * A question is a fact the side that asked keeps until it is answered or
 * withdrawn (VAN-3137). An agent that changes an item while its own side's
 * question on it is still open hears so in the write's answer, with the
 * call that withdraws it, so a question its own act settled never waits on
 * a person's Desk for an answer that no longer matters.
 */
import { isAgent, type Principal } from '../auth/principal.ts';
import type { EventData, ItemState, Question } from './state.ts';
import { headOf } from './question-shape.ts';

/** Whether the caller is the side that asked, so they reword it or take it back; nobody is of the question for the yes a start waits on, which goes with the start (start-asks.ts), nor of one to a request's approver, which goes with the request (approvals.ts): the one who asked, an agent acting for that person, or, for a question the hub asked, the item's owner and their agents, for whom the hub asked it. */
export function askingSide(q: Question, s: Pick<ItemState, 'owner'>, p: Pick<Principal, 'userId' | 'teamIds'>): boolean {
  if (q.gate || q.approval) return false;
  if (q.by) return q.by === p.userId;
  return s.owner ? (s.owner.kind === 'user' ? s.owner.id === p.userId : p.teamIds.includes(s.owner.id)) : false;
}

/** A person's question in their own words alone, as the note box sends it: it needs no header, no reason, and no choices. An agent's always has a shape. */
export const isPlain = (p: Pick<Principal, 'agent' | 'surface' | 'module'>, shape: object | undefined): boolean => !isAgent(p) && !p.module && Object.values(shape ?? {}).every((v) => v === undefined);

/** The changes that can settle what a question asked: where the item sits, what it says, who holds it, and its state. Talk, claims, and the question's own events never do. */
const SETTLING: ReadonlySet<EventData['type']> = new Set<EventData['type']>(['changed', 'moved', 'linked', 'unlinked', 'assigned', 'scoped', 'placed', 'planned', 'rekinded', 'delegated', 'ticked', 'split', 'merged']);

/** How much of the question the reminder quotes. */
const QUOTE_MAX = 80;

/**
 * What an agent's write adds to its answer when it changed an item that
 * still holds a question its side asked: the newest such question and how
 * to withdraw it, or each open step by its title. Empty for a person, a module, a write that settles
 * nothing, or an item with no open question of the caller's side.
 */
export function stillAsked(p: Principal, s: ItemState | undefined, events: readonly { readonly id: string; readonly data: EventData }[]): string {
  if (!s || !isAgent(p) || p.module) return '';
  if (!events.some((e) => e.id === s.id && SETTLING.has(e.data.type))) return '';
  const mine = [...s.questions].reverse().filter((x) => askingSide(x, s, p));
  const q = mine[0];
  if (!q) return '';
  // Each open step is its own fact: a change may have settled one and not the rest, so each is named by its title.
  const steps = mine.filter((x) => x.step);
  if (steps.length > 1) return `; your side's ${steps.length} steps on ${s.key} are still open (${steps.map((x) => `"${headOf(x.text)}"`).join('; ')}): if this settled one, withdraw it by its title (withdraw: {question: its title, note: the fact that settled it}), or it waits on a person`;
  const words = (q.header ?? q.text).replace(/\s+/g, ' ').trim();
  const quote = words.length > QUOTE_MAX ? `${words.slice(0, QUOTE_MAX - 1)}…` : words;
  return `; your side's question on ${s.key} is still open ("${quote}"): if this settled it, withdraw it (withdraw: {note: the fact that settled it}), or it waits on a person`;
}
