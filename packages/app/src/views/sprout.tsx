/**
 * Sprout's page (VAN-5026): the chat, at the new chat's address and at each
 * conversation's under it. The view reads which conversation is shown from
 * the address, so it moves at once and stays mounted between them; the
 * page's model says only what the hub knew of that conversation when asked.
 * The person's conversations list beside it on a wide screen, and the
 * conversation's panel of side chats on the other side. An address that
 * names a side chat shows its conversation with the side chat's tab open.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { panelCommands, PanelToggle, RightPanel } from '../chat/panel/right-panel.tsx';
import { rightPanelStore, useRightPanel } from '../chat/panel/panel-store.ts';
import { useSideChat } from '../chat/panel/side-chat.ts';
import { usePanelWidth } from '../chat/panel/use-panel-width.ts';
import { SPROUT_PAGE, type ConversationSummary } from '../../../hub/src/sprout/contract.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { addressOf, ConversationList } from '../chat/list/conversation-list.tsx';
import { useConversation } from '../chat/state/store.ts';
import { usePageShell } from '../chat/keys/use-page-shell.ts';
import { BackgroundThreadAnnouncer, useConversationNotices } from '../chat/notify/use-conversation-notices.tsx';
import { workspaceAreaProps } from '../chat/keys/workspace-focus.ts';
import { ChatView } from '../chat/thread/chat-view.tsx';
import { cn } from '../chat/ui/cn.ts';
import { ToastProvider } from '../chat/ui/toast.tsx';
import { pageKey } from '../lib/api.ts';
import { navigate, useHere } from '../lib/router.ts';
import { DockButton, openDocked } from '../frame/dock.tsx';
import { OpenThingCtx } from '../chat/timeline/made-row.tsx';

/** The conversation an address names; the new chat's address names none. */
export function conversationAt(href: string): string | null {
  const path = href.split(/[?#]/, 1)[0] ?? '';
  if (!path.startsWith(`${SPROUT_PAGE}/`)) return null;
  const id = path.slice(SPROUT_PAGE.length + 1);
  return id ? decodeURIComponent(id) : null;
}

export function SproutView({ view }: { readonly view: ViewOf<'sprout'> }) {
  const here = useHere();
  const client = useQueryClient();
  const id = conversationAt(here);
  const shell = usePageShell();
  useConversationNotices(id, (open) => navigate(addressOf(open)));
  // While the next page's model is on its way, the one held is the last conversation's.
  const summary = view.conversation?.id === id ? view.conversation : undefined;

  // A title that changed on the stream is the page's title too.
  const held = useConversation(id, summary);
  const title = held?.conversation.title;
  const sideChat = useSideChat({ conversationId: id, side: summary?.side === true, conversation: held?.conversation });
  const panel = useRightPanel(id);
  const size = usePanelWidth();
  const openForked = (made: ConversationSummary) => navigate(addressOf(made.id));

  // A side chat shows as a tab of its conversation, never on its own.
  const parent = summary?.side === true ? (summary.forkedFrom ?? null) : null;
  useEffect(() => {
    if (id === null || parent === null) return;
    rightPanelStore.openThread(parent, id);
    navigate(addressOf(parent), { replace: true });
  }, [id, parent]);
  const known = summary?.title;
  useEffect(() => {
    if (title && known !== undefined && title !== known) void client.invalidateQueries({ queryKey: pageKey(here) });
  }, [title, known, here, client]);

  return (
    <div className="fills">
      <ToastProvider active={id}>
        <div ref={size.rowRef} className="flex min-h-0 flex-1">
          {/* Hidden, never unmounted: the list's keys work while it is out of sight. */}
          <aside {...workspaceAreaProps('sidebar', 0, 'Conversations')} hidden={!shell.listOpen} className={cn('hidden w-64 shrink-0 outline-none', shell.listOpen && 'md:flex')}>
            <ConversationList openId={id} onOpen={(open) => navigate(open ? addressOf(open) : SPROUT_PAGE)} onNew={() => navigate(SPROUT_PAGE)} />
          </aside>
          {/* Hidden, never unmounted, while the panel fills the page. */}
          <div className={cn('flex min-h-0 min-w-0 flex-1 flex-col', panel.open && panel.maximized && 'min-[981px]:hidden')}>
            <OpenThingCtx value={(href: string) => openDocked(id, href)}>
            <ChatView conversationId={id} summary={summary} configured={view.configured} onOpen={(made: ConversationSummary) => navigate(addressOf(made.id), { replace: true })} onNew={() => navigate(SPROUT_PAGE)} onFork={openForked} commands={{ ...panelCommands(id), ...shell.commands }} addressOf={addressOf} sideChat={sideChat} headerControls={<><PanelToggle conversationId={id} /><DockButton conversation={id} /></>} />
            </OpenThingCtx>
          </div>
          <RightPanel conversationId={id} sideChat={sideChat} configured={view.configured} size={size} onFork={openForked} />
        </div>
        <BackgroundThreadAnnouncer />
      </ToastProvider>
    </div>
  );
}
