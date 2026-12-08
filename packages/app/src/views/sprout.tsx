/**
 * Sprout's page (VAN-5026): the chat, at the new chat's address and at each
 * conversation's under it. The view reads which conversation is shown from
 * the address, so it moves at once and stays mounted between them; the
 * page's model says only what the hub knew of that conversation when asked.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { SPROUT_PAGE, type ConversationSummary } from '../../../hub/src/sprout/contract.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { useConversation } from '../chat/state/store.ts';
import { ChatView } from '../chat/thread/chat-view.tsx';
import { ToastProvider } from '../chat/ui/toast.tsx';
import { pageKey } from '../lib/api.ts';
import { navigate, useHere } from '../lib/router.ts';

/** The conversation an address names; the new chat's address names none. */
export function conversationAt(href: string): string | null {
  const path = href.split(/[?#]/, 1)[0] ?? '';
  if (!path.startsWith(`${SPROUT_PAGE}/`)) return null;
  const id = path.slice(SPROUT_PAGE.length + 1);
  return id ? decodeURIComponent(id) : null;
}

const addressOf = (id: string): string => `${SPROUT_PAGE}/${encodeURIComponent(id)}`;

export function SproutView({ view }: { readonly view: ViewOf<'sprout'> }) {
  const here = useHere();
  const client = useQueryClient();
  const id = conversationAt(here);
  // While the next page's model is on its way, the one held is the last conversation's.
  const summary = view.conversation?.id === id ? view.conversation : undefined;

  // A title that changed on the stream is the page's title too.
  const title = useConversation(id, summary)?.conversation.title;
  const known = summary?.title;
  useEffect(() => {
    if (title && known !== undefined && title !== known) void client.invalidateQueries({ queryKey: pageKey(here) });
  }, [title, known, here, client]);

  return (
    <div className="fills">
      <ToastProvider>
        <ChatView conversationId={id} summary={summary} configured={view.configured} onOpen={(made: ConversationSummary) => navigate(addressOf(made.id), { replace: true })} onNew={() => navigate(SPROUT_PAGE)} onFork={(made: ConversationSummary) => navigate(addressOf(made.id))} />
      </ToastProvider>
    </div>
  );
}
