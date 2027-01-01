/**
 * The turn a limit cut short, which waits for its person (VAN-5094): one
 * fold over the conversation's events, which the hub resumes by and the
 * chat pins its card by, so the two never name different turns. It waits
 * through every message and turn that comes after it, until its person
 * goes on with it, puts it away, begins again, or goes back to before it.
 */
import type { ConversationEvent, TurnLimit } from './contract.ts';

export interface CutTurn {
  readonly turn: string;
  readonly limit: TurnLimit;
  /** The place of its end in the conversation. */
  readonly seq: number;
  /** When its person's allowance resets, for a turn that reached it. */
  readonly resetsAt?: string;
  /** Its person may ask the admins for more. */
  readonly mayAsk?: true;
  /** When the hub resumes it by itself, once its person asked it to. */
  readonly resumesAt?: string;
}

/** The kinds of event `foldCut` reads. */
export const CUT_KINDS = ['turn.ended', 'sent', 'rewound', 'forked', 'resume.set', 'resume.dropped'] as const;

const OPENERS = String.raw`(?:(?:yes|yeah|yep|ok|okay|sure|please|and|now|sprout)[\s,.!]+)*`;
const GO_ON = new RegExp(String.raw`^\s*${OPENERS}(?:keep (?:going|working|at it)|continue|go on|go ahead|carry on|proceed|pick (?:this|it|that) back up|finish (?:this|it|that|up|the rest)|resume(?=[\s.!]*$| (?:this|it|that|the|where|from|work)\b))(?![\w-])`, 'i');

/** Whether a message tells Sprout to go on with what it left, in its first words. */
export const saysGoOn = (text: string): boolean => GO_ON.test(text);

/** The cut turn that waits after one more event. `placeOf` is where a message of the conversation stands, which a person went back to before. */
export function foldCut(cut: CutTurn | undefined, e: ConversationEvent, placeOf: (message: string) => number | undefined): CutTurn | undefined {
  switch (e.kind) {
    case 'turn.ended':
      return e.limit && e.resumable ? { turn: e.turn, limit: e.limit, seq: e.seq, ...(e.resetsAt ? { resetsAt: e.resetsAt } : {}), ...(e.mayAsk ? { mayAsk: true } : {}) } : cut;
    case 'sent':
      // The hub sent a run on with the budget its person gave it again.
      if (cut?.limit === 'budget' && e.hub) return undefined;
      return cut && !e.hub && (e.fresh || e.resumes === cut.turn || saysGoOn(e.text)) ? undefined : cut;
    case 'rewound':
      return cut && (placeOf(e.message) ?? 0) < cut.seq ? undefined : cut;
    case 'forked':
      // The copy holds none of its source's messages to send again.
      return undefined;
    case 'resume.dropped':
      return cut?.turn === e.turn ? undefined : cut;
    case 'resume.set': {
      if (cut?.turn !== e.turn) return cut;
      const { resumesAt: _was, ...rest } = cut;
      return e.until === null ? rest : { ...rest, resetsAt: e.until, resumesAt: e.until };
    }
    default:
      return cut;
  }
}
