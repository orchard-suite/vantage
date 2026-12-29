/**
 * A thumb on an answer (VAN-5021 point 19): up or down beside its copy
 * button, and pressing the same one takes it away. A thumb down asks for one
 * reason and, if the person likes, a note to the people who run Sprout, who
 * see the note and never the chat. The chat's own: T3 Code asks nothing.
 */
import { useState } from 'react';
import { RATED_NOTE_MAX, RATED_WHY, RATED_WORDS, type Rated, type RatedWhy } from '../../../../hub/src/sprout/watch/ratings-shape.ts';
import { Button } from '../ui/button.tsx';
import { cn } from '../ui/cn.ts';
import { ThumbsDownIcon, ThumbsUpIcon } from '../ui/icons.tsx';
import { SharedTooltipTrigger } from '../ui/shared-tooltip.tsx';
import { toastManager } from '../ui/toast.tsx';
import { rate, useRated } from './ratings.ts';

interface On {
  readonly conversation: string;
  readonly turn: string;
}

const say = (on: On, said: Rated | null): Promise<boolean> =>
  rate(on.conversation, on.turn, said).then(
    () => true,
    (e: unknown) => {
      toastManager.add({ type: 'error', title: 'That was not kept', description: e instanceof Error ? e.message : 'Try again.' });
      return false;
    },
  );

export function RateButtons(on: On) {
  const rated = useRated(on.conversation, on.turn);
  return (
    <>
      {([true, false] as const).map((up) => {
        const pressed = rated?.up === up;
        const label = up ? 'Good answer' : 'Not a good answer';
        const Mark = up ? ThumbsUpIcon : ThumbsDownIcon;
        return (
          <SharedTooltipTrigger key={label} label={label} render={<Button type="button" size="xs" variant="ghost-muted" aria-label={label} aria-pressed={pressed} onClick={() => void say(on, pressed ? null : { up })} />}>
            <Mark className={cn('size-3', pressed && 'text-accent-ink')} />
          </SharedTooltipTrigger>
        );
      })}
    </>
  );
}

/** What a thumb down asks, under the answer. It asks once: a reason, and a note if they like. */
export function RateWhy(on: On) {
  const rated = useRated(on.conversation, on.turn);
  return rated && !rated.up && !rated.note ? <Why on={on} why={rated.why} /> : null;
}

function Why({ on, why: said }: { readonly on: On; readonly why: RatedWhy | undefined }) {
  // A reason that was there when the page opened was given before: nothing is asked again.
  const [asks, setAsks] = useState(said === undefined);
  const [note, setNote] = useState('');
  if (!asks) return null;
  const words = note.trim();
  return (
    <form
      className="mt-2 grid gap-2 rounded-l border border-line bg-raise px-3.5 py-3 text-m"
      aria-label="What was wrong with it?"
      onSubmit={(e) => {
        e.preventDefault();
        void say(on, { up: false, why: said ?? 'other', ...(words ? { note: words } : {}) }).then((kept) => kept && setAsks(false));
      }}
    >
      <span className="text-ink2">What was wrong with it?</span>
      <span className="flex flex-wrap gap-1.5">
        {RATED_WHY.map((why) => (
          <Button
            key={why}
            type="button"
            size="sm-pill"
            variant={said === why ? 'secondary' : 'outline'}
            aria-pressed={said === why}
            onClick={() => void say(on, { up: false, why })}
          >
            {RATED_WORDS[why]}
          </Button>
        ))}
      </span>
      <textarea className="field" rows={2} maxLength={RATED_NOTE_MAX} aria-label="A note to the people who run Sprout" placeholder="Anything to add? The people who run Sprout read this note. They never see this chat." value={note} onChange={(e) => setNote(e.target.value)} />
      <span className="flex gap-2">
        <Button type="submit" size="sm">
          {words ? 'Send the note' : 'Done'}
        </Button>
      </span>
    </form>
  );
}
