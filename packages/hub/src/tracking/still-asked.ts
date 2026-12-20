/**
 * A question is a fact the side that asked keeps until it is answered or
 * withdrawn (VAN-3137). An agent that changes an item while its own side's
 * question on it is still open hears so in the write's answer, with the
 * call that withdraws it, so a question its own act settled never waits on
 * a person's Desk for an answer that no longer matters.
 */
import { isAgent, type Principal } from '../auth/principal.ts';
import type { EventData, ItemState, Question } from './state.ts';

/** Whether the caller is the side that asked: the one who asked, an agent acting for that person, or, for a question the hub asked, the item's owner and their agents, for whom the hub asked it. */
export function askingSide(q: Question, s: Pick<ItemState, 'owner'>, p: Pick<Principal, 'userId' | 'teamIds'>): boolean {
  if (q.by) return q.by === p.userId;
  return s.owner ? (s.owner.kind === 'user' ? s.owner.id === p.userId : p.teamIds.includes(s.owner.id)) : false;
}

/** The changes that can settle what a question asked: where the item sits, what it says, who holds it, and its state. Talk, claims, and the question's own events never do. */
const SETTLING: ReadonlySet<EventData['type']> = new Set<EventData['type']>(['changed', 'moved', 'linked', 'unlinked', 'assigned', 'scoped', 'placed', 'planned', 'rekinded', 'delegated', 'ticked', 'split', 'merged']);

/** How much of the question the reminder quotes. */
const QUOTE_MAX = 80;

/**
 * What an agent's write adds to its answer when it changed an item that
 * still holds a question its side asked: the newest such question and how
 * to withdraw it. Empty for a person, a module, a write that settles
 * nothing, or an item with no open question of the caller's side.
 */
export function stillAsked(p: Principal, s: ItemState | undefined, events: readonly { readonly id: string; readonly data: EventData }[]): string {
  if (!s || !isAgent(p) || p.module) return '';
  if (!events.some((e) => e.id === s.id && SETTLING.has(e.data.type))) return '';
  const q = [...s.questions].reverse().find((x) => askingSide(x, s, p));
  if (!q) return '';
  const words = (q.header ?? q.text).replace(/\s+/g, ' ').trim();
  const quote = words.length > QUOTE_MAX ? `${words.slice(0, QUOTE_MAX - 1)}…` : words;
  return `; your side's question on ${s.key} is still open ("${quote}"): if this settled it, withdraw it (withdraw: {note: the fact that settled it}), or it waits on a person`;
}
