/**
 * A session works all it was handed (VAN-3131). When an agent ends its
 * turn, the Stop hook reads what is left of its run's hand-out from the
 * hub. While any open piece is the run's own turn, the turn does not end:
 * the hook sends the session back with the next pieces. It ends when what
 * is left waits on a person (a question, an approval, a run they decide)
 * or on another run, and the session names those to its person.
 */
import type { Rest } from './hub-http.ts';
import { REPLY_SHOWN } from './shown.ts';

/** At most this many pieces are named in one stop. */
export const LEFT_SHOWN = 8;

export interface LeftPiece {
  readonly key: string;
  readonly title: string;
  readonly url: string;
  readonly why: string;
}

/** What the hub answers for a run: GET /runs/<run>/left. */
export interface LeftAnswer {
  readonly handout?: string;
  readonly next: readonly LeftPiece[];
  readonly after: readonly LeftPiece[];
  readonly person: readonly LeftPiece[];
  readonly more: number;
}

const lines = (pieces: readonly LeftPiece[]): string[] => pieces.slice(0, LEFT_SHOWN).map((x) => `- [${x.key} (${x.title})](${x.url}): ${x.why}`);

/** The reason the turn goes on, or nothing when no open piece is the run's. */
export function leftReason(left: LeftAnswer): string | undefined {
  if (!left.next.length) return undefined;
  const rest = left.next.length - Math.min(left.next.length, LEFT_SHOWN);
  return [
    `Your person handed this session work that is not done: ${left.handout ?? 'its hand-out'}. These pieces are yours now:`,
    ...lines(left.next),
    ...(rest ? [`- and ${rest} more`] : []),
    ...(left.after.length ? ['Then these, which wait on the pieces above:', ...lines(left.after)] : []),
    ...(left.more ? [`The hand-out reaches ${left.more} more items past what was read.`] : []),
    'Keep going: claim the next piece, build it, land it, finish it, and go on to the next, until nothing left is yours. Do not stop to report one piece. Stop only where a person must act (an answer, an approval, a sign-in): ask on the item (vantage_item ask) for words, file their task under the item (vantage_item task) for an act only they can do, or link it waits-on the run they decide; then name it in your reply. An approval or a review the lifecycle draws is never a task: the item already waits on that person, so name it in your reply as waiting on them, with its link.',
    REPLY_SHOWN,
  ].join('\n');
}

/** Reads what is left of the run's hand-out and says why the turn goes on, if it does. */
export async function leftCheck(rest: Rest, run: string): Promise<string | undefined> {
  const res = await rest('GET', `/runs/${encodeURIComponent(run)}/left`);
  return leftReason((await res.json()) as LeftAnswer);
}
