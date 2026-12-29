/**
 * The conversations with Sprout on an item, as its page says them
 * (VAN-5085): who is on it and where that stands, and the reader's own one,
 * which one button opens.
 */
import type { ConversationState } from '../sprout/contract.ts';
import type { Card } from '../tracking/read.ts';
import type { ItemModel } from './item-model.ts';

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** Who works the item in a conversation now (VAN-5085), in a sentence: on its step with Sprout, or Sprout working it to done. */
export function talkingSays(talking: NonNullable<Card['talking']>, me?: string): string {
  const t = talking[0]!;
  const who = t.by === me ? 'you' : t.by;
  // A Start run between turns is still the item's one run, and it rests: it says who started it and that nobody is on it, never that nobody started it and never that it works.
  if (t.works === 'start' && t.line) return `${cap(who)} started it with Sprout. It waits for a free place.`;
  if (t.works === 'start') return t.state === 'working' ? `Sprout works it for ${who} now.` : t.state === 'waiting' ? `Sprout works it for ${who}, and waits on ${who === 'you' ? 'your' : 'their'} reply.` : `${cap(who)} started it with Sprout. It is paused: nobody is on it now.`;
  const others = talking.length > 1 ? ` with ${talking.length - 1} more` : '';
  // Where the conversation stands is said only to its person: its words are theirs (VAN-5029).
  const stands = t.by === me ? ` ${TALK_STANDS[t.state]}` : '';
  return `${cap(who)}${others} ${who === 'you' || others ? 'are' : 'is'} on this step with Sprout.${stands}`;
}

/** Where the reader's own conversation on the step stands, in a sentence. */
const TALK_STANDS: Readonly<Record<ConversationState, string>> = { working: 'Sprout is at work now.', waiting: 'Sprout waits on your reply.', done: 'Sprout answered: your turn.', failed: 'Its last turn failed.' };

/** The reader's own conversation on the item now (VAN-5085): the one on its step, else the one working it. One button opens it, whatever opened it. */
export function openOf(c: Card, reader: string | undefined): Pick<NonNullable<ItemModel['sprout']>, 'open'> {
  const mine = c.talking?.filter((x) => x.userId === reader) ?? [];
  const t = mine.find((x) => x.works === 'step') ?? mine[0];
  return t ? { open: { id: t.id, state: t.state, works: t.works, ...(t.ended ? { ended: t.ended } : {}), ...(t.answered ? { answered: { heard: t.answered.heard, ...(t.answered.pick && t.answered.by === reader ? { pick: t.answered.pick } : {}) } } : {}), ...(t.line ? { line: true as const } : {}) } } : {};
}
