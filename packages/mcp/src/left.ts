/**
 * A session works all it was handed (VAN-3131). When an agent ends its
 * turn, the Stop hook asks the hub what is left of the work its run was handed.
 * While any open piece is the run's own turn, the turn does not end: the
 * hook sends the session back with the next pieces, once for each place
 * they stand. It ends when what
 * is left waits on a person (a question, an approval, a run they decide)
 * or on another run, and the session names those to its person.
 *
 * A screen the run changed and has not shown goes back the same way
 * (VAN-3135), handed out or not: only the session that built it can take
 * its picture while the change is still in front of it.
 */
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
  /** What the run built and has not shown; absent from a hub that does not look. */
  readonly show?: readonly LeftPiece[];
  readonly more: number;
}

const lines = (pieces: readonly LeftPiece[]): string[] => pieces.slice(0, LEFT_SHOWN).map((x) => `- [${x.key} (${x.title})](${x.url}): ${x.why}`);

/** How a session shows what it built: said wherever a piece is owed a picture. */
export const SHOW_HOW =
  'Show each now, in this session, while the change is in front of you. Run it on test or demo data and take the picture with no screen (guide#pictures-as-proof). Attach it with its shot, and tick the line it proves in the same call: {"actions": [{"item": "SW-12", "attach": {"file": "/abs/path/board.png", "shot": {"screen": "Price board", "when": "after", "data": "Demo shop"}}}]}. When nothing on the screen looks different, note why on the item instead, starting "No picture: ". A live line takes a tick with the check you ran. A showcase a person asked for is one HTML page, attached and named in one call (guide#a-showcase-on-request); an update that changes nothing it shows needs none.';

/** The reason the turn goes on, or nothing when no open piece is the run's and all it built is shown. */
export function leftReason(left: LeftAnswer): string | undefined {
  const show = left.show?.length ? ['You built this and have not shown it:', ...lines(left.show), SHOW_HOW] : [];
  if (!left.next.length) return show.length ? [...show, REPLY_SHOWN].join('\n') : undefined;
  const rest = left.next.length - Math.min(left.next.length, LEFT_SHOWN);
  return [
    `Your person handed this session work that is not done: ${left.handout ?? 'its handout'}. These pieces are yours now:`,
    ...lines(left.next),
    ...(rest ? [`- and ${rest} more`] : []),
    ...(left.after.length ? ['Then these, which wait on the pieces above:', ...lines(left.after)] : []),
    ...(left.more ? [`Its handout reaches ${left.more} more items past what was read.`] : []),
    'Keep going: claim the next piece, build it, land it, finish it, and go on to the next, until nothing left is yours. Do not stop to report one piece. Stop only where a person must act: a ruling against a record, a choice between two top answers, or a step only they can do (an approval, a sign-in). Never ask leave to go on, or where a thing is filed: pick, note it, and go on. A piece you cannot build from where you run, because its fix belongs to another team or another system, is never a question to a person: link it waits-on the ticket of that team when its space reads their tracker, else note why on the piece, name it in your reply, and stop. Ask in your reply and on the item (vantage_item ask, with asks) for words, hand them every step on the item at once (vantage_item task, steps) for acts only they can do, which is one card on that item with a button for each and no item of its own, or link it waits-on the run they decide; then name it in your reply. A yes or a no, such as leave to delete or to send, is words: ask it with choices, never a step. Send one card for one wish, never a question and a step for the same thing. A step says where to do the act and how, in steps a person can follow; its person ends it with I did it, so never write that an agent closes it. In your reply say where they act and what they press: answer on the item, or do the steps and press I did it on the item. Never end with Keep this conversation open: every ask has its card first. Never tell them to answer in the conversation what the item asks. An approval or a review the lifecycle draws is never a step: the item already waits on that person, so name it in your reply as waiting on them, with its link.',
    ...show,
    REPLY_SHOWN,
  ].join('\n');
}
