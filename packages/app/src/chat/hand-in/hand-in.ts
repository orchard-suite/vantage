/**
 * What a door outside the hub hands to a conversation (VAN-5076): an email,
 * a page, or an item, with the person's own words when the door sent any.
 * The conversation asks about it as a question card, and only the person's
 * yes sends it. What it points at goes with the message as points, never as
 * words in the box: the person sees the thing, and Sprout alone reads how
 * to reach it.
 */
import type { GoPoints } from '../../../../hub/src/go/acts.ts';
import type { Answer, Question } from '../../../../hub/src/sprout/contract.ts';

export interface HandIn {
  /** Tells one hand-in from the next, so a card answered once is never asked again. */
  readonly id: string;
  /** Who it goes to: the person's chief of staff, or a new conversation. */
  readonly to: 'today' | 'new';
  readonly say?: string | undefined;
  readonly points?: GoPoints | undefined;
  /** The person already said yes: they pressed a button of the hub's own that sends. It goes at once, with no card. */
  readonly agreed?: true;
}

export const SEND = 'Send';
export const NOT_NOW = 'Not now';

/** The question card's ask id, apart from any Sprout asks. */
export const handInAsk = (h: HandIn): string => `handin:${h.id}`;

const quoted = (v: string): string => `"${v.replace(/["\r\n]+/g, ' ').trim()}"`;

/** The thing a hand-in points at, in words a person reads. */
export function handInThing(h: HandIn): string {
  const p = h.points;
  if (p?.mail) return `the email ${p.subject ? quoted(p.subject) : 'you picked'}${p.from ? ` from ${p.from}` : ''}`;
  if (p?.url) return `the page ${p.url}`;
  if (p?.item) return `the item ${p.item}`;
  return h.say ? quoted(h.say) : 'this';
}

/** The card: one question, Send or Not now. */
export function handInQuestion(h: HandIn, agent: string): { readonly ask: string; readonly questions: readonly Question[] } {
  const who = h.to === 'today' ? 'your chief of staff' : agent;
  const header = h.points?.mail ? 'Email' : h.points?.url ? 'Page' : h.points?.item ? 'Item' : 'Message';
  const note = h.say && h.points ? `, with your note ${quoted(h.say)}` : '';
  return {
    ask: handInAsk(h),
    questions: [
      {
        header,
        question: `Send ${handInThing(h)} to ${who}${note}?`,
        options: [
          { label: SEND, description: h.points?.mail ? `${h.to === 'today' ? 'Your chief of staff' : agent} reads it in your mailbox and takes it from there.` : `${h.to === 'today' ? 'Your chief of staff' : agent} takes it from there.` },
          { label: NOT_NOW, description: 'Nothing is sent.' },
        ],
        multiSelect: false,
      },
    ],
  };
}

/** What the person's answer does: sends, with their words when they typed some in place of a choice, or sends nothing. */
export function handInAnswer(h: HandIn, answer: Answer): { readonly send: false } | { readonly send: true; readonly say: string } {
  const given = Object.values(answer.answers ?? {})[0]?.trim() ?? '';
  if (given === NOT_NOW || !given) return { send: false };
  const own = given === SEND ? '' : given;
  return { send: true, say: [h.say ?? '', own].filter((x) => x).join('\n\n') };
}
