/**
 * What a person says about shipped work (VAN-3135 point 7), in words the
 * Desk and the hub share: the kinds of problem, the plan the hub reads
 * before a send, and which way a send goes. Nothing here reads the hub.
 */

/** The kinds of problem a person picks from, each with its words. */
export const PROBLEMS = {
  broken: 'It does not work',
  asked: 'It is not what I asked for',
  looks: 'It looks wrong',
  other: 'Something else',
} as const;
export type Problem = keyof typeof PROBLEMS;
export const PROBLEM_IDS = ['broken', 'asked', 'looks', 'other'] as const satisfies readonly Problem[];

/** What sending feedback on one shipped item will do, read before the send. */
export interface FeedbackPlan {
  readonly key: string;
  readonly title: string;
  readonly href: string;
  /** One problem reopens the item with this move, when the reader may make one. */
  readonly reopen: { readonly to: string; readonly toText: string; readonly line: string } | null;
  /** Several problems, or one on an item the reader may not reopen: each becomes a new item that came from it. */
  readonly parts: { readonly line: string };
}

/** How a send goes: one problem reopens the item where it may; otherwise each problem is a new item that came from it. */
export type FeedbackWay = 'reopen' | 'parts';

export function wayOf(canReopen: boolean, rows: number): FeedbackWay {
  return rows === 1 && canReopen ? 'reopen' : 'parts';
}

/** What the send did: the way it went, the items that carry the problems now, and one line. */
export interface FeedbackSent {
  readonly way: FeedbackWay;
  readonly items: readonly { readonly key: string; readonly href: string }[];
  readonly line: string;
}
