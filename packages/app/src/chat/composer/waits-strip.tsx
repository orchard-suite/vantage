/**
 * What still waits on the person after the talk moved on (VAN-5041 point
 * 15): one line over the message box, with the same card behind Answer. The
 * oldest comes first, and the next takes its place once it is answered or
 * snoozed, so a question is never buried and never asked twice. The chat's own part.
 */
import { useState } from 'react';
import type { AskedQuestion } from '../../../../hub/src/sprout/contract.ts';
import { ItemQuestion } from '../../views/item-question.tsx';
import { SnoozeAsk } from '../timeline/snooze-ask.tsx';
import { UpdateMark } from '../timeline/update-rows.tsx';
import { useAskedAgain } from '../timeline/use-asked.ts';
import { Button } from '../ui/button.tsx';
import { didIt } from '../../lib/did.ts';

/** The card without what the line over it says already: its question, when the card opens with it. */
function restOf(q: AskedQuestion, card: NonNullable<AskedQuestion['card']>): typeof card {
  const text = card.text.trim();
  const said = /^\*\*.+?\*\*/s.exec(text)?.[0] ?? (text === q.text ? text : '');
  return card.steps?.length || !said ? card : { ...card, text: text.slice(said.length).trim() };
}

export function WaitsStrip({ questions }: { readonly questions: readonly AskedQuestion[] }) {
  const again = useAskedAgain();
  const [open, setOpen] = useState(false);
  const first = questions[0];
  if (!first?.card) return null;
  const many = questions.length > 1;
  // A step's own name is in its card, so the open line says what the card is.
  const line = !open && many ? `${questions.length} questions wait on you` : open && first.step ? first.card.header : first.text;
  return (
    <section aria-label="Waits on you" data-waits-strip="true" className="mx-3 -mb-3 rounded-t-xl border border-line2 border-b-0 bg-raise pb-3 text-ink text-m">
      <div className="flex items-start gap-2.5 py-2 ps-3 pe-2">
        <span className="pt-1">
          <UpdateMark tone="ask" />
        </span>
        <span className="min-w-0 flex-1 pt-[3.5px] leading-[1.45] wrap-anywhere">
          {line}
          {many && open ? <span className="block text-muted text-s">{`1 of ${questions.length}`}</span> : null}
        </span>
        {/* A line that counts several names none, so it offers no Snooze until one is open. */}
        {open || !many ? <SnoozeAsk key={first.id} question={first} /> : null}
        <Button type="button" size="sm" variant="outline" className="rounded-pill" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Close' : 'Answer'}
        </Button>
      </div>
      {open ? (
        // The line above says the question's title, so the card leaves its own out, and its question too.
        <div className="max-h-[42vh] overflow-auto border-line border-t px-3 pt-1 sm:max-h-[min(60vh,540px)] [&_.iq]:mt-1.5 [&_.iq]:mb-2.5 [&_.iq-h]:hidden">
          <ItemQuestion key={first.card.api} card={restOf(first, first.card)} onDone={() => (didIt('one-stop'), again())} />
        </div>
      ) : null}
    </section>
  );
}
