/**
 * The news of the person's chief of staff, read while the dock is open: what
 * waits on them, stopped, and shipped. Read again when the conversation
 * moves, and when something of the person's does on any page.
 */
import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ChiefNews } from '../../../hub/src/sprout/chief-news-shape.ts';
import type { ConversationSummary } from '../../../hub/src/sprout/contract.ts';
import { newsPath } from '../../../hub/src/sprout/paths.ts';
import { get } from '../lib/api.ts';
import { hearPerson } from '../lib/person-stream.ts';

const KEY = 'sprout-chief-news';

export function useChiefNews(chief: ConversationSummary | undefined): ChiefNews | undefined {
  const client = useQueryClient();
  const id = chief?.id;
  const { data } = useQuery({
    queryKey: [KEY, id, chief?.stateAt],
    queryFn: ({ signal }) => get<ChiefNews>(newsPath(id!), signal),
    enabled: id !== undefined,
    // The news on screen stays while the newer is read.
    placeholderData: (before, query) => (query?.queryKey[1] === id ? before : undefined),
    staleTime: 30_000,
  });
  useEffect(() => (id === undefined ? undefined : hearPerson('items', () => void client.invalidateQueries({ queryKey: [KEY, id] }))), [client, id]);
  return data;
}
