/**
 * The question cards of what waits on the person: a proposed record they
 * rule, an item's question put to them. The same card the item page draws
 * (VAN-3142 point 4), read live from the hub, so the answer never asks in
 * typed words what a card asks, and a card answered anywhere is gone here
 * too. The first few show; a line under them counts the rest and opens
 * them, so an answer that names many waiting things never hides that more
 * wait.
 */
import { useState } from 'react';
import { ItemQuestion } from '../../views/item-question.tsx';
import { SnoozeAsk } from './snooze-ask.tsx';
import { useAskedAgain } from './use-asked.ts';
import type { TimelineRowOf } from './rows.ts';
import { didIt } from '../../lib/did.ts';

/** How many cards show before the rest fold behind their count. */
const ASKS_SHOWN = 3;

export function TurnAsksRow({ row }: { readonly row: TimelineRowOf<'turn-asks'> }) {
  const again = useAskedAgain();
  const [all, setAll] = useState(false);
  const cards = row.questions.flatMap((q) => (q.card ? [{ q, card: q.card }] : []));
  const more = all ? 0 : Math.max(0, cards.length - ASKS_SHOWN);
  return (
    <div className="flex flex-col gap-2 [&>.iq]:mt-1.5 [&>.iq]:mb-1" data-row="turn-asks">
      {cards.slice(0, all ? cards.length : ASKS_SHOWN).map(({ q, card }) => (
        <ItemQuestion key={card.api} card={card} onDone={() => (didIt('one-stop'), again())} act={q.snooze ? <SnoozeAsk question={q} /> : undefined} />
      ))}
      {more > 0 ? (
        <button type="button" className="self-start text-muted text-xs hover:underline" onClick={() => setAll(true)}>
          {`and ${more} more that ${more === 1 ? 'waits' : 'wait'} on you`}
        </button>
      ) : null}
    </div>
  );
}
