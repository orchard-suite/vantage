/**
 * How a service desk works (VAN-3223), read from the answers in its
 * Playbook: what its manager decided, and the usual answer where nobody
 * did. Every length of time a ticket's next step is worked out from stands
 * here, in the desk's own working time, and a ticket of a high priority
 * takes the shorter one. Pure, so an answer nobody gave yet can be tried.
 */

import { HOUR_MS } from '../time/working.ts';
import type { FollowUp } from '../tracking/request-types.ts';
import { QUESTIONS, wholeAnswer, type Answer, daysOf } from './playbook/questions.ts';
import { lengthMs } from './playbook/words.ts';

/** A length of working time, and the one a ticket of a high priority takes. */
export interface Span {
  readonly usual: number;
  readonly high: number;
}

export interface DeskRules {
  /** How long the desk takes to answer, when its lane promises no time and each time the customer writes back. */
  readonly reply: Span;
  /** How long after the desk's own word the customer hears from it again, when nobody said when. */
  readonly word: Span;
  /** The same while the ticket waits on work someone else does. */
  readonly underWay: Span;
  /** How long the desk waits for a customer before it asks again. */
  readonly chase: Span;
  /** How many times the desk asks again in writing before it calls, or closes the ticket. */
  readonly tries: number;
  /** What ends a ticket whose customer stays quiet: the last question alone, a call nobody answered, nothing, or its owner's word, as its type says. */
  readonly closes: 'asked' | 'called' | 'never' | 'owner';
  /** Sprout has the words ready when the desk asks a customer again. */
  readonly drafts: boolean;
  /** How many days a word from the customer opens a closed ticket again. */
  readonly opens: number;
  /** How long a missed caller waits at most. */
  readonly call: number;
  /** A High ticket stands above everything else. */
  readonly highFirst: boolean;
  /** Only the manager puts a name on a ticket nobody has. */
  readonly given: boolean;
  /** When the time to solve stands still: whenever the customer has the next word, only while a question waits on them, or never. */
  readonly clock: 'with-them' | 'question' | 'never';
  /** What makes a ticket High, by the Playbook's ids. */
  readonly high: readonly string[];
  /** When the desk's managers hear of a promised time: as it nearly runs out, once it passed, or never. */
  readonly tells: 'soon' | 'late' | 'never';
  /** What the people who asked are asked once their ticket is solved. */
  readonly asks: 'solved' | 'rating' | 'nothing';
  /** How many days pass before the same person is asked that again; 0 asks each time. */
  readonly askEvery: number;
  /** Where the tickets of someone who is away go: the manager gives them out, or they go back to the desk. */
  readonly cover: 'manager' | 'desk';
  /** The people a stuck ticket goes to first, by id. */
  readonly help: readonly string[];
}

/** The answers of a desk by question, as far as they were given. */
export type Answers = ReadonlyMap<string, Answer>;

const NONE: Answers = new Map();

const ASK_EVERY: Readonly<Record<string, number>> = { each: 0, week: 7, month: 30 };

/** The rules these answers make, for a working day of this many hours. */
export function rulesFrom(answers: Answers, dayHours: number): DeskRules {
  const of = (id: string): Answer => wholeAnswer(QUESTIONS.find((q) => q.id === id)!, answers.get(id));
  const ms = (v: string): number => lengthMs(v, dayHours);
  const [answer, hears, chase, asked] = [of('answer'), of('hears'), of('chase'), of('asked')];
  const way = chase.pick[0];
  const work = ms(hears.with['work']!);
  return {
    reply: { usual: ms(answer.pick[0]!), high: ms(answer.with['high']!) },
    word: { usual: ms(hears.pick[0]!), high: ms(hears.with['high']!) },
    underWay: { usual: work, high: work },
    chase: { usual: ms(chase.with['after']!), high: ms(chase.with['high']!) },
    tries: way === 'once' ? 1 : way === 'twice' ? 2 : Infinity,
    closes: way === 'once' ? 'asked' : way === 'twice' ? 'called' : 'never',
    drafts: chase.with['sprout'] === 'on',
    opens: Number(chase.with['opens'] ?? 0),
    call: ms(of('call-back').pick[0]!),
    highFirst: of('order').pick[0] === 'high',
    given: of('take').pick[0] === 'manager',
    clock: of('clock').pick[0] as DeskRules['clock'],
    high: of('high').pick,
    tells: of('late').pick[0] as DeskRules['tells'],
    asks: asked.pick[0] as DeskRules['asks'],
    askEvery: ASK_EVERY[asked.with['often'] ?? 'each'] ?? 0,
    cover: of('cover').pick[0] as DeskRules['cover'],
    help: daysOf(of('help').with['people']),
  };
}

/** The rules for a request whose type says how it follows up (VAN-3163 point 5): that stands in place of the Playbook's answer to the same question, whatever the priority, and its owner says how it ends. */
export function followed(rules: DeskRules, f: FollowUp | undefined, dayHours: number): DeskRules {
  if (!f) return rules;
  const wait = f.days * dayHours * HOUR_MS;
  return { ...rules, chase: { usual: wait, high: wait }, tries: f.tries, closes: 'owner', drafts: false };
}

/** The rules of a desk that decided nothing yet. */
export const usualRules = (dayHours: number): DeskRules => rulesFrom(NONE, dayHours);

/** A priority worth saying, and worth the shorter time: the top of its kind's list. */
export const isHigh = (priority: unknown): boolean => typeof priority === 'string' && /^(highest|high|urgent|critical)$/i.test(priority);

export const spanOf = (s: Span, high: boolean): number => (high ? s.high : s.usual);

