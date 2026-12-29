/**
 * The words a wake says to the chief of staff, and the lines the chat
 * shows its person for the same wake (VAN-5041 point 15). The agent reads
 * all of it; the person sees one line for each thing that is new, and the
 * agent's own words only when they open the line.
 */
import type { GoNews } from './go.ts';

/** One thing a wake is about, as the chat shows it to the person: what happened, and to which item. */
export interface NewsLine {
  /** An item shipped, its work stopped for good, it asks the person a question, or it needs a step or a move from them; `chat`: another of the person's chats sent a message (sprout/chat-send.ts). */
  readonly what: 'shipped' | 'stopped' | 'asks' | 'needs' | 'chat';
  /** The item, or for a message the chat that sent it, by its id. */
  readonly key: string;
  readonly title: string;
  /** The question on the item, by its id: its card shows under the line. */
  readonly question?: string;
  /** A few more words: why the work stopped, or what a part is a part of; for a message, what it says. */
  readonly says?: string;
  /** For a message: which one of its exchange it is, from 1. */
  readonly step?: number;
}

/** Whether a message to a chat came from another of its person's chats. */
export const isChatNews = (news: readonly NewsLine[] | null | undefined): boolean => news?.some((l) => l.what === 'chat') ?? false;
/** Which message of an exchange between chats the news is; 0 for any other news, and for none. */
export const chatHop = (news: readonly NewsLine[] | undefined): number => news?.find((l) => l.what === 'chat')?.step ?? 0;

const WHATS: ReadonlySet<unknown> = new Set<NewsLine['what']>(['shipped', 'stopped', 'asks', 'needs', 'chat']);
/** Whether a value is the lines of a wake, whole. */
export const isNews = (v: unknown): v is readonly NewsLine[] =>
  Array.isArray(v) && v.every((l: unknown) => {
    if (typeof l !== 'object' || l === null) return false;
    const o = l as Record<string, unknown>;
    return WHATS.has(o['what']) && typeof o['key'] === 'string' && typeof o['title'] === 'string' && (o['question'] === undefined || typeof o['question'] === 'string') && (o['says'] === undefined || typeof o['says'] === 'string') && (o['step'] === undefined || typeof o['step'] === 'number');
  });

/** How a hub wake's words open: a turn that opens so was not typed by its person (VAN-3196). */
export const WAKE_OPENING = 'Vantage: the work you started ';

const ACT = 'Read each item it names on the hub, and act on what is yours.';
/** A session on a person's machine is where they read the news, so its turn says it. */
const TELL = `${ACT} Then tell your person in a few lines what shipped and what waits on them. The Next line is for you alone, to act on: say nothing to them about what runs next or what else is open, because they steer that on the hub. When nothing shipped and nothing waits on them, tell them nothing.`;
/** The chat shows the news itself, so the turn never says it again. */
const SHOWN = `${ACT} Your person already sees this in the chat: one line for each thing that is new, and the full card of each question, which takes their answer. Your words stay folded behind the line. So never say again what shipped, its checks, the question, its choices, or the pick, and never say that nothing waits. In at most three short lines, say only what the line and the card lack: what works now that did not before, a risk, or what you did. With nothing to add, answer only: Nothing to add. The Next line is for you alone, to act on: say nothing about what runs next or what else is open.`;

/** The words a woken conversation hears: each part on its own line, an empty one said as empty, then what to say of it. `shown`: its chat draws the news as lines. */
export function wakeWords(about: string, news: GoNews, shown = false): string {
  const part = (label: string, lines: readonly string[], none: string) => `${label}: ${lines.length ? lines.join(' ') : none}`;
  return [`${WAKE_OPENING}(${about}) moved.`, part('Shipped', news.shipped, 'nothing new.'), part('Next', news.next, 'nothing starts now.'), part('Waits on you', news.waits, 'nothing.'), shown ? SHOWN : TELL].join('\n');
}

/** What a line says of an item with no question on it whose next move is its person's. */
export const YOURS = 'The next move is yours.';
/** What a line says of an item no builder opened for, and of one that stopped with nothing gained. */
export const couldNotStart = (why: string): string => `It could not start: ${why}.`;
export const stoppedTimes = (n: number | string): string => `It stopped ${n} times with nothing gained.`;
/** What a line says of an item whose runs spent all its person gave them. */
export const spentAll = (usd: number): string => `It spent the $${usd} you gave it, and is not done.`;

/** How a wake from before the go opened. */
const ORDER_OPENING = 'Vantage: your order ';
/** An item as the hub names it; its title never runs on into the next item. */
const KEYED = String.raw`([A-Z][A-Z0-9]*-\d+) \(((?:(?!\b[A-Z][A-Z0-9]*-\d+ \().)+?)\)`;
const PART = String.raw`(?:, a part of [A-Z][A-Z0-9]*-\d+,)?`;
/** What each line of a wake says of an item, as the hub wrote it. */
const SAID: readonly { readonly what: NewsLine['what']; readonly in: 'Shipped' | 'Waits on you'; readonly words: RegExp; readonly says?: (more: string) => string }[] = [
  { what: 'shipped', in: 'Shipped', words: new RegExp(`${KEYED}${PART} is done\\.`, 'g') },
  { what: 'asks', in: 'Waits on you', words: new RegExp(`${KEYED}${PART} (?:asks you: |waits on you: its page has the card)`, 'g') },
  { what: 'needs', in: 'Waits on you', words: new RegExp(`${KEYED} waits on you\\.`, 'g'), says: () => YOURS },
  { what: 'stopped', in: 'Waits on you', words: new RegExp(`${KEYED} could not start: (.+?)\\. Press Start`, 'g'), says: couldNotStart },
  { what: 'stopped', in: 'Waits on you', words: new RegExp(`${KEYED} stopped (\\d+) times`, 'g'), says: stoppedTimes },
];

/** The lines of a wake a conversation holds from before its message carried them, read back from its words; none for a message that is no wake. */
export function newsOfWords(text: string): NewsLine[] | undefined {
  if (!text.startsWith(WAKE_OPENING) && !text.startsWith(ORDER_OPENING)) return undefined;
  const lines = new Map<string, NewsLine>();
  for (const s of SAID) {
    // The question's own words may run over several lines; the part ends where the next one, or what to do with it, begins.
    const at = text.indexOf(`\n${s.in}: `);
    if (at < 0) continue;
    const rest = text.slice(at + 1);
    const end = rest.search(/\n(?:Next: |Waits on you: |Read each item it names |Read the order)/);
    for (const m of (end < 0 ? rest : rest.slice(0, end)).matchAll(s.words)) {
      const [, key, title, more] = m;
      if (key && title && !lines.has(`${s.what}:${key}`)) lines.set(`${s.what}:${key}`, { what: s.what, key, title, ...(s.says ? { says: s.says(more ?? '') } : {}) });
    }
  }
  return [...lines.values()];
}
