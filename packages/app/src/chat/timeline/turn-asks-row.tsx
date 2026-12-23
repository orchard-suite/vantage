/**
 * The question cards of the things a turn's answer names that wait on the
 * person: a proposed record they rule, an item's question put to them.
 * The same card the item page draws (VAN-3142 point 4), read live from the
 * hub, so the answer never asks in typed words what a card asks, and a
 * card answered anywhere is gone here too. A thing a later answer names
 * again shows its card there alone. The first few show; a line
 * under them counts the rest and opens them, so an answer that names many
 * waiting things never hides that more wait.
 */
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { AskCard } from '../../../../hub/src/tracking/questions.ts';
import { cardsPath } from '../../../../hub/src/sprout/paths.ts';
import { get } from '../../lib/api.ts';
import { ItemQuestion } from '../../views/item-question.tsx';
import type { TimelineRowOf } from './rows.ts';

const cardsKey = (conversationId: string, turn: string, keys: readonly string[]) => ['sprout-turn-cards', conversationId, turn, keys.join(' ')] as const;

/** How many cards show before the rest fold behind their count. */
const ASKS_SHOWN = 3;

export function TurnAsksRow({ row, conversationId }: { readonly row: TimelineRowOf<'turn-asks'>; readonly conversationId: string | null }) {
  const client = useQueryClient();
  const key = cardsKey(conversationId ?? '', row.turn, row.keys);
  const cards = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => get<{ cards: AskCard[] }>(cardsPath(conversationId ?? '', row.turn), signal).then((r) => r.cards),
    enabled: conversationId !== null,
    staleTime: 30_000,
  }).data;
  const [all, setAll] = useState(false);
  if (!cards?.length) return null;
  const more = all ? 0 : Math.max(0, cards.length - ASKS_SHOWN);
  return (
    <div className="flex flex-col gap-2" data-row="turn-asks">
      {cards.slice(0, all ? cards.length : ASKS_SHOWN).map((card) => (
        <ItemQuestion key={card.api} card={card} onDone={() => void client.invalidateQueries({ queryKey: key })} />
      ))}
      {more > 0 ? (
        <button type="button" className="self-start text-muted text-xs hover:underline" onClick={() => setAll(true)}>
          {`and ${more} more that ${more === 1 ? 'waits' : 'wait'} on you`}
        </button>
      ) : null}
    </div>
  );
}
