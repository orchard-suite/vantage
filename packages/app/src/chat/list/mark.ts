/**
 * What a conversation is called in the list, and what its mark says in words
 * (VAN-5087): in its row, on its card, and as the last line of the chat. A step is named by its own name,
 * so a team that renames one reads its own word.
 */
import type { ChatMark, ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { atText, dayOf, minuteText, nearDay } from '../../../../hub/src/day.ts';
import { SETTLED_WHY_LABEL } from './put-away.tsx';

export const CHIEF = 'Chief of staff';
/** The item's key in front of a conversation opened on it. Its card and a search still say it. */
const ITEM_KEY = /^[A-Z][A-Z0-9]*-\d+: (?=\S)/;

/** What a row calls its conversation: a search shows the whole title, since it may have found the key. */
export const rowTitle = (c: Pick<ConversationSummary, 'title'>, searching: boolean): string => (!c.title ? 'New conversation' : searching ? c.title : c.title.replace(ITEM_KEY, ''));

const JUST_NOW_MS = 60_000;

/** When it was put away: just now, its minute today, else its day and minute. */
const settledTime = (at: string, now: string): string => (Date.parse(now) - Date.parse(at) < JUST_NOW_MS ? 'just now' : dayOf(at) === dayOf(now) ? minuteText(at) : atText(at, dayOf(now)));

/** A step as the thing a person finishes: "shaping", or "this step" for one whose name is no act. */
const act = (mark: ChatMark): string => (mark.tag && /ing$/i.test(mark.tag) ? mark.tag.toLowerCase() : 'this step');

/** When the conversation settles itself, as the card at its top says it; nothing for one that only asks, or once it stays after its work ended. */
export function settlesWhen(c: Pick<ConversationSummary, 'mark' | 'settledAt'>): string | null {
  const m = c.mark;
  if (!m?.works || (m.finished && !c.settledAt)) return null;
  if (m.works === 'start') return 'This chat settles itself when its builder is done or has to wait.';
  if (m.works === 'refresh') return 'This chat settles itself when the plan is read and its changes are ready.';
  return `This chat settles itself when ${m.approves ? `the ${m.approves} is approved` : `${m.tag ?? 'this step'} ends`}.`;
}

/** The chat's last line while nothing runs: what it waits for and the one act that goes on with it, or that it is settled. */
export type ChatEnd =
  | { readonly kind: 'open'; readonly head: string; readonly line: string; readonly act: { readonly does: 'answer' } | { readonly does: 'continue'; readonly says: string } | { readonly does: 'open' } }
  | { readonly kind: 'settled'; readonly head: string; readonly line: string | null };

export function chatEnd(c: ConversationSummary, now: string, agent: string): ChatEnd | null {
  const m = c.mark;
  if (c.settledAt) {
    const goes = m?.goesAt ? ` This chat goes away ${nearDay(dayOf(m.goesAt), dayOf(now))}.` : '';
    const line = m?.finished ? `${m.tag ?? 'The work'} is finished.${goes}` : c.settledWhy ? `${SETTLED_WHY_LABEL[c.settledWhy]}.` : null;
    return { kind: 'settled', head: `Settled ${settledTime(c.settledAt, now)}`, line };
  }
  if (!m?.stand) return null;
  const unfinished = `${m.tag ?? 'This step'} is not finished`;
  switch (m.stand.kind) {
    case 'answer':
      return { kind: 'open', head: unfinished, line: `${agent} needs your answer to go on.`, act: { does: 'answer' } };
    case 'approval':
      return m.approves
        ? { kind: 'open', head: `The ${m.approves} is ready for you`, line: `Approve it on the item to finish ${act(m)}.`, act: { does: 'open' } }
        : { kind: 'open', head: `${m.tag ?? 'This step'} is ready for you`, line: `Decide on the item to finish ${act(m)}.`, act: { does: 'open' } };
    case 'paused': {
      const line = m.stand.needs ? `The item still needs ${m.stand.needs}.` : `The item is still in ${m.tag ?? 'this step'}.`;
      return { kind: 'open', head: unfinished, line, act: m.stand.theirs ? { does: 'open' } : { does: 'continue', says: `Go on with ${act(m) === 'this step' ? 'this step' : `the ${act(m)}`}. ${line}` } };
    }
  }
}
