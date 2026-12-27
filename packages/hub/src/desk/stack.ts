/**
 * Questions that say the same thing (VAN-5044): when three or more items
 * ask the reader one question, with one set of choices, the Inbox lists
 * them as one row and answers them on one card, each by its own two
 * buttons or all of them at once. The count stays the items': a stack of
 * five is five asks. Nothing is kept, so a stack is as true as the queue
 * it is folded from. Pure, so the Inbox in the browser folds the same.
 */
import { DONE, LEFT, LET_GO, ORPHAN_HEAD, STARTS_NOW, STOPPED_HEAD, stopsIn, TRY_AGAIN } from '../tracking/hub-questions.ts';
import type { DeskRow } from './queue.ts';
import type { Lane } from './words.ts';

/** How many items ask one question before they stack. */
export const STACK_MIN = 3;

/** Items that ask one question, in their order in the lane. */
export interface Stack {
  /** `stack:<the question>`, its address in the Inbox. */
  readonly id: string;
  readonly lane: Lane;
  /** The question, in the few words it was asked with. */
  readonly head: string;
  /** The choices every one of them offers. */
  readonly labels: readonly string[];
  readonly rows: readonly DeskRow[];
}

/** One line of the Inbox: an ask, or a stack of asks. */
export type Line = { readonly row: DeskRow; readonly stack?: undefined } | { readonly stack: Stack; readonly row?: undefined };

/** What two asks share when they are one question; none for an ask that is no question with choices. */
const sameOf = (r: DeskRow): string | undefined => (r.form === 'question' && r.lane === 'answer' && r.head && (r.labels?.length ?? 0) > 1 ? JSON.stringify([r.head, r.labels]) : undefined);

/** The rows as lines: three or more that ask one question are one line, where the first of them stood. */
export function linesOf(rows: readonly DeskRow[]): Line[] {
  const by = new Map<string, DeskRow[]>();
  for (const r of rows) {
    const same = sameOf(r);
    if (same) (by.get(same) ?? by.set(same, []).get(same)!).push(r);
  }
  return rows.flatMap((r): Line[] => {
    const same = sameOf(r);
    const of = same ? by.get(same)! : [];
    if (of.length < STACK_MIN) return [{ row: r }];
    if (of[0] !== r) return [];
    return [{ stack: { id: `stack:${[r.head, ...r.labels!].join('|')}`, lane: r.lane, head: r.head!, labels: r.labels!, rows: of } }];
  });
}

/** The address a line opens: a row's own, or the stack's. */
export const lineId = (l: Line): string => (l.stack ? l.stack.id : l.row.id);
/** How many asks a line stands for. */
export const lineSize = (l: Line): number => l.stack?.rows.length ?? 1;

/** One choice of a stack: its words on an item's own button, and on the button that answers for every one. */
export interface StackChoice {
  readonly label: string;
  readonly each: string;
  /** The words and the result of answering for all of them; none when each needs words of its own. */
  readonly all?: { readonly label: string; readonly result: string };
  /** Each needs the reader's own words, so its button opens that item's card. */
  readonly words?: true;
}

export interface StackWords {
  /** The question asked of all of them at once. */
  readonly ask: string;
  /** What who asked did, after their name. */
  readonly said: string;
  readonly choices: readonly StackChoice[];
}

/** One question of a stack, as its item holds it. */
export interface StackAsk {
  readonly text: string;
  readonly choices?: readonly { readonly label: string; readonly then?: string }[];
}

type Known = Omit<StackWords, 'choices'> & { readonly choices: Readonly<Record<string, Omit<StackChoice, 'label'>>> };

/** How many times agents tried each: once for all when they match, else from the fewest to the most. */
function triesText(asks: readonly StackAsk[]): string {
  const n = [...new Set(asks.flatMap((a) => stopsIn(a.text)?.tries ?? []))].sort((a, b) => a - b);
  if (!n.length) return 'more than once';
  return n.length === 1 ? `${n[0]} times` : n.length === 2 ? `${n[0]} or ${n[1]} times` : `${n[0]} to ${n.at(-1)} times`;
}

/** The hub's own questions, as it asks them of many items at once. */
const HUB: Readonly<Record<string, (n: number, asks: readonly StackAsk[]) => Known>> = {
  [STOPPED_HEAD]: (n, asks) => ({
    ask: 'Try these again, or let them go?',
    said: `stopped starting them. Agents tried each one ${triesText(asks)} and did not finish.`,
    choices: {
      [TRY_AGAIN]: { each: 'Try again', all: { label: `Try all ${n} again`, result: asks.every((a) => a.choices?.find((c) => c.label === TRY_AGAIN)?.then === STARTS_NOW) ? 'an agent starts each one at once' : 'your agents read the answers and start each one' } },
      [LET_GO]: { each: 'Let it go', all: { label: `Let all ${n} go`, result: 'each stays open, and nobody works on it' } },
    },
  }),
  [ORPHAN_HEAD]: (n) => ({
    ask: 'Are these done?',
    said: 'cannot tell. Everything made for each one went out in a release, and none has a list that says when it is done.',
    choices: {
      [DONE]: { each: 'It is done', all: { label: `All ${n} are done`, result: 'your agents close each one as shipped' } },
      [LEFT]: { each: 'Work is left', words: true },
    },
  }),
};

/** What a stack's row says under its question: what is true of them all where the hub knows it, else the items by name. */
export const stackLine = (s: Pick<Stack, 'head' | 'rows'>): string => (s.head === ORPHAN_HEAD ? 'All shipped, and none has a list that says when it is done' : s.rows.map((r) => r.title).join(', '));

/** How a stack is asked and answered: in the hub's own words for its own questions, else in the words they were asked with. */
export function stackWords(s: Pick<Stack, 'head' | 'labels'>, asks: readonly StackAsk[]): StackWords {
  const n = asks.length;
  const known = HUB[s.head]?.(n, asks);
  if (known && s.labels.every((l) => known.choices[l])) return { ask: known.ask, said: known.said, choices: s.labels.map((label) => ({ label, ...known.choices[label]! })) };
  return { ask: s.head, said: `asks the same of ${n} items.`, choices: s.labels.map((label) => ({ label, each: label, all: { label: `${label}, for all ${n}`, result: 'the same answer on each one' } })) };
}

/** What one item of a stack says under its title: how often it stopped and how, where its question says so. */
export function stackMeta(ask: StackAsk): string | undefined {
  const s = stopsIn(ask.text);
  return s ? `Stopped ${s.tries} times.${s.last ? ` Last: ${s.last}` : ''}` : undefined;
}
