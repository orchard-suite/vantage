/**
 * The builders a chat started, for its Lineage: read from the hub once a
 * card in it was started, and again when another is, when the list says its
 * work or one of its builders moved, and when anything of the person's does.
 */
import { useEffect, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import type { ChatBuilder } from '../../../../hub/src/sprout/mark-shape.ts';
import { buildersPath } from '../../../../hub/src/sprout/paths.ts';
import { get } from '../../lib/api.ts';
import { hearPerson } from '../../lib/person-stream.ts';
import type { Conversation } from '../state/conversation.ts';

const KEY = 'sprout-builders';
const NONE: readonly ChatBuilder[] = [];

/** The work this chat started, as one word that changes when it starts more. */
const startedIn = (c: Conversation | undefined): string => (c?.entries ?? []).flatMap((e) => (e.kind === 'offer' && e.settled?.href ? [e.id] : [])).join(' ');

export function useBuilders(conversationId: string, conversation: Conversation | undefined, list: readonly ConversationSummary[]): readonly ChatBuilder[] {
  const client = useQueryClient();
  const started = useMemo(() => startedIn(conversation), [conversation]);
  const enabled = started !== '';
  const { data } = useQuery({
    queryKey: [KEY, conversationId, started],
    queryFn: ({ signal }) => get<{ builders: ChatBuilder[] }>(buildersPath(conversationId), signal).then((r) => r.builders),
    enabled,
    // A new one keeps those before it on the card while it is read.
    placeholderData: (before, query) => (query?.queryKey[1] === conversationId ? before : undefined),
    staleTime: 30_000,
  });
  const moved = useMemo(() => {
    const chats = new Set((data ?? []).map((b) => b.chat));
    return JSON.stringify([list.find((c) => c.id === conversationId)?.work, list.filter((c) => chats.has(c.id)).map((c) => [c.id, c.state, c.stateAt])]);
  }, [data, list, conversationId]);
  useEffect(() => {
    if (enabled) void client.invalidateQueries({ queryKey: [KEY, conversationId] });
  }, [client, conversationId, enabled, moved]);
  useEffect(() => (enabled ? hearPerson('items', () => void client.invalidateQueries({ queryKey: [KEY, conversationId] })) : undefined), [client, conversationId, enabled]);
  return data ?? NONE;
}
