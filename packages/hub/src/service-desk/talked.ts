/** What was said on a ticket, oldest first, and who reads each word of it: the page that shows the talk and the draft written from it read the same. */
import { isAsker } from '../tracking/asker-shape.ts';
import type { Audience } from '../tracking/audience.ts';
import type { ItemState } from '../tracking/state.ts';
import type { ItemTalk } from '../web/item-notes.ts';
import type { Timeline } from '../web/item-timeline.ts';
import type { Talked, Word } from '../web/notes-model.ts';

export interface SaidWord {
  readonly word: Word;
  /** Its note, and its place in it. */
  readonly thread: Talked;
  readonly n: number;
  /** Whoever asked said it, or someone the desk wrote to outside. */
  readonly theirs: boolean;
  /** Who reads what the team wrote. */
  readonly to: Audience;
}

export function talkedOn(item: Pick<ItemState, 'askerId' | 'askers'>, talk: ItemTalk, tl: Timeline): readonly SaidWord[] {
  const events = new Map(tl.rows.map((r) => [String(r.position), r]));
  return talk.threads
    .filter((t) => !t.work)
    .flatMap((thread) =>
      thread.said.map((word, n): SaidWord => {
        const e = events.get(word.id);
        return {
          word,
          thread,
          n,
          theirs: word.outside === true || (!!e && !e.agent_id && isAsker(item, e.actor_id)),
          // A question to whoever asked is theirs to read, as a reply is.
          to: word.audience ?? (e?.data.type === 'asked' && e.data.to.some((o) => o.kind === 'user' && isAsker(item, o.id)) ? 'public' : 'team'),
        };
      }),
    )
    .sort((a, b) => a.word.at.localeCompare(b.word.at) || Number(a.word.id) - Number(b.word.id));
}

/** Its words as they were written, with the choice of an answer first. */
export const wordsOf = (w: Word): string => [w.answer?.chose, w.text].filter(Boolean).join('\n\n');
