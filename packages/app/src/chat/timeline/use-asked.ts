/**
 * The questions a conversation put before its person, read from the hub as
 * they stand now: read again when the conversation asks another, when one
 * is answered here, when something of the person's moves on any page, and
 * when one they snoozed comes back.
 */
import { useEffect, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { AskedAnswer } from '../../../../hub/src/sprout/asked-shape.ts';
import type { AskedQuestion } from '../../../../hub/src/sprout/contract.ts';
import { questionsPath } from '../../../../hub/src/sprout/paths.ts';
import { get } from '../../lib/api.ts';
import { hearPerson } from '../../lib/person-stream.ts';
import type { Conversation } from '../state/conversation.ts';
import { isWoken, standingOf, type Asked } from './news-rows.ts';

const KEY = 'sprout-questions';

/** Every place the conversation asked something or said what shipped, as one word that changes when it does again. */
export function askedPlaces(conversation: Conversation | undefined): string {
  if (!conversation) return '';
  const wakes = conversation.entries.flatMap((e) => ((e.kind === 'message' || e.kind === 'news') && e.news?.some((n) => n.what === 'shipped' || n.question || n.what === 'asks' || n.what === 'needs') ? [e.id] : []));
  const answers = conversation.turns.flatMap((t) => (t.things?.asks.length ? [`${t.id}:${t.things.asks.join(',')}`] : []));
  return [...wakes, ...answers].join(' ');
}

const DAY_MS = 86_400_000;

/** How long until the next snoozed question comes back, looked at once a day at least; nothing when none is snoozed. */
export function nextBack(list: readonly AskedQuestion[] | undefined, now = Date.now()): number | false {
  const ends = (list ?? []).flatMap((q) => (q.snoozed ? [Date.parse(q.snoozed) - now] : []));
  return ends.length ? Math.min(DAY_MS, Math.max(1_000, Math.min(...ends) + 1_000)) : false;
}

const NOTHING: Asked = { list: [], current: true };

/** The questions of a conversation; none until they are read. */
export function useAsked(conversationId: string | null, conversation: Conversation | undefined): Asked | undefined {
  const client = useQueryClient();
  const places = useMemo(() => askedPlaces(conversation), [conversation]);
  const enabled = conversationId !== null && places !== '';
  const { data, isPlaceholderData } = useQuery({
    queryKey: [KEY, conversationId, places],
    queryFn: ({ signal }) => get<AskedAnswer>(questionsPath(conversationId ?? ''), signal),
    enabled,
    // A new question keeps the ones before it on the page while it is read.
    placeholderData: (before, query) => (query?.queryKey[1] === conversationId ? before : undefined),
    staleTime: 30_000,
    refetchInterval: (query) => nextBack(query.state.data?.questions),
  });
  useEffect(() => (enabled ? hearPerson('items', () => void client.invalidateQueries({ queryKey: [KEY, conversationId] })) : undefined), [client, conversationId, enabled]);
  return useMemo(() => (places === '' ? NOTHING : data ? { list: data.questions, shipped: data.shipped, current: !isPlaceholderData } : undefined), [places, data, isPlaceholderData]);
}

/** The questions of a conversation, whether it is a chief of staff's, and the questions that still wait after its talk moved on. `saying`: a message of the person's is on its way. */
export function useStanding(conversationId: string | null, conversation: Conversation | undefined, day: boolean, saying: boolean): { readonly asked: Asked | undefined; readonly chief: boolean; readonly past: readonly AskedQuestion[] } {
  const asked = useAsked(conversationId, conversation);
  const chief = day || isWoken(conversation);
  const past = useMemo(() => (conversation ? standingOf(conversation, asked, chief, saying).past : []), [conversation, asked, chief, saying]);
  return { asked, chief, past };
}

/** Reads the questions again, after one was answered here. */
export function useAskedAgain(): () => void {
  const client = useQueryClient();
  return () => void client.invalidateQueries({ queryKey: [KEY] });
}
