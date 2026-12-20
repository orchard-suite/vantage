/**
 * The question cards of the things a turn's answer names that wait on the
 * person: a proposed record they rule, an item's question put to them.
 * The same card the item page draws (VAN-3142 point 4), read live from the
 * hub, so the answer never asks in typed words what a card asks, and a
 * card answered anywhere is gone here too.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { AskCard } from '../../../../hub/src/tracking/questions.ts';
import { cardsPath } from '../../../../hub/src/sprout/paths.ts';
import { get } from '../../lib/api.ts';
import { ItemQuestion } from '../../views/item-question.tsx';
import type { TimelineRowOf } from './rows.ts';

const cardsKey = (conversationId: string, turn: string) => ['sprout-turn-cards', conversationId, turn] as const;

export function TurnAsksRow({ row, conversationId }: { readonly row: TimelineRowOf<'turn-asks'>; readonly conversationId: string | null }) {
  const client = useQueryClient();
  const key = cardsKey(conversationId ?? '', row.turn);
  const cards = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => get<{ cards: AskCard[] }>(cardsPath(conversationId ?? '', row.turn), signal).then((r) => r.cards),
    enabled: conversationId !== null,
    staleTime: 30_000,
  }).data;
  if (!cards?.length) return null;
  return (
    <div className="flex flex-col gap-2" data-row="turn-asks">
      {cards.map((card) => (
        <ItemQuestion key={card.api} card={card} onDone={() => void client.invalidateQueries({ queryKey: key })} />
      ))}
    </div>
  );
}
