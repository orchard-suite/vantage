/**
 * Sprout's page (VAN-5026): the chat, at the new chat's address and at each
 * conversation's under it. The view reads which conversation is shown from
 * the address, so it moves at once and stays mounted between them; the
 * page's model says only what the hub knew of that conversation when asked.
 * `?today` is the chat that stands for today before its first message: it
 * gives way to the day's conversation once there is one, as `?about` does to
 * the person's conversation on the thing it names.
 * The person's conversations list beside it on a wide screen, and the
 * conversation's panel of side chats on the other side. An address that
 * names a side chat shows its conversation with the side chat's tab open.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, type MouseEvent } from 'react';
import { panelCommands, PanelToggle, RightPanel } from '../chat/panel/right-panel.tsx';
import { rightPanelStore, useRightPanel } from '../chat/panel/panel-store.ts';
import { useSideChat } from '../chat/panel/side-chat.ts';
import { LIST_WIDTH, useEdgeWidth, usePanelWidth } from '../chat/panel/use-panel-width.ts';
import { dayOf } from '../../../hub/src/day.ts';
import { SPROUT_PAGE, type ConversationSummary } from '../../../hub/src/sprout/contract.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { addressOf, ConversationList } from '../chat/list/conversation-list.tsx';
import { todayOf } from '../chat/list/sections.ts';
import { useConversationList } from '../chat/list/use-list.ts';
import { useConversation } from '../chat/state/store.ts';
import { usePageShell } from '../chat/keys/use-page-shell.ts';
import { BackgroundThreadAnnouncer, useConversationNotices } from '../chat/notify/use-conversation-notices.tsx';
import { workspaceAreaProps } from '../chat/keys/workspace-focus.ts';
import { ChatView } from '../chat/thread/chat-view.tsx';
import { cn } from '../chat/ui/cn.ts';
import { ToastProvider } from '../chat/ui/toast.tsx';
import { reloadPage } from '../lib/page-reload.ts';
import { navigate, pageClicked, useHere } from '../lib/router.ts';
import { TuneButton } from '../frame/tune-button.tsx';
import { atSprout } from '../frame/rail.tsx';
import { DockButton, openDocked, useFullConversation } from '../frame/dock.tsx';
import { useThingChat } from '../frame/thing-chat.ts';
import { aboutAt, atTodayPage, conversationAt, TODAY_PAGE } from '../frame/sprout-address.ts';
import { OpenThingCtx } from '../chat/timeline/made-row.tsx';

export function SproutView({ view }: { readonly view: ViewOf<'sprout'> }) {
  const here = useHere();
  const client = useQueryClient();
  const id = conversationAt(here);
  const forToday = atTodayPage(here);
  const { conversations } = useConversationList();
  const today = useMemo(() => (forToday ? todayOf(conversations, dayOf())?.id : undefined), [forToday, conversations]);
  useEffect(() => {
    if (today) navigate(addressOf(today), { replace: true });
  }, [today]);
  const thing = useThingChat(aboutAt(here));
  const on = thing?.conversation?.id;
  useEffect(() => {
    if (on) navigate(addressOf(on), { replace: true });
    else if (thing?.none) navigate(SPROUT_PAGE, { replace: true });
  }, [on, thing?.none]);
  const docked = useFullConversation();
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
  const listSize = useEdgeWidth(LIST_WIDTH);
  const openForked = (made: ConversationSummary) => navigate(addressOf(made.id));

  // A side chat shows as a tab of its conversation, never on its own.
  const parent = summary?.side === true ? (summary.forkedFrom ?? null) : null;
  useEffect(() => {
    if (id === null || parent === null) return;
    rightPanelStore.openThread(parent, id);
    navigate(addressOf(parent), { replace: true });
  }, [id, parent]);
  // Another chat shows here; any other page opens with this chat in the dock beside it, whatever part of the view the link is in.
  const openThing = (href: string): void => {
    if (atSprout(new URL(href, location.href).pathname)) navigate(href);
    else openDocked(docked, href);
  };
  const openLink = (e: MouseEvent): void => {
    const to = pageClicked(e.nativeEvent);
    if (!to || e.defaultPrevented) return;
    e.preventDefault();
    openThing(to.href);
  };
  const known = summary?.title;
  useEffect(() => {
    if (title && known !== undefined && title !== known) void reloadPage(client);
  }, [title, known, here, client]);

  return (
    <OpenThingCtx value={openThing}>
    <div className="fills" onClick={openLink}>
      <ToastProvider active={id}>
        <div ref={size.rowRef} className="flex min-h-0 flex-1">
          {/* Hidden, never unmounted: the list's keys work while it is out of sight. */}
          <aside {...workspaceAreaProps('sidebar', 0, 'Conversations')} hidden={!shell.listOpen} className={cn('relative hidden shrink-0 outline-none', shell.listOpen && 'md:flex')} style={{ width: listSize.width }}>
            <ConversationList openId={id} onOpen={(open) => navigate(open ? addressOf(open) : SPROUT_PAGE)} onNew={() => navigate(SPROUT_PAGE)} onToday={() => navigate(TODAY_PAGE)} atToday={forToday} />
            <div
              role="separator"
              tabIndex={0}
              aria-orientation="vertical"
              aria-label="Resize the list"
              aria-valuenow={listSize.width}
              aria-valuemin={LIST_WIDTH.min}
              aria-valuemax={listSize.max}
              title="Drag to resize. Double-click for the usual width."
              className="absolute inset-y-0 -right-1.25 z-3 w-2.25 cursor-col-resize touch-none outline-none after:absolute after:inset-y-0 after:inset-x-0.75 hover:after:bg-accent focus-visible:after:bg-accent active:after:bg-accent"
              onDoubleClick={() => listSize.set()}
              onKeyDown={(e) => {
                const step = e.key === 'ArrowRight' ? 16 : e.key === 'ArrowLeft' ? -16 : 0;
                if (!step) return;
                e.preventDefault();
                listSize.set(listSize.width + step);
              }}
              {...listSize.handle}
            />
          </aside>
          {/* Hidden, never unmounted, while the panel fills the page. */}
          <div ref={listSize.rowRef} className={cn('flex min-h-0 min-w-0 flex-1 flex-col', panel.open && panel.maximized && 'min-[981px]:hidden')}>
            <ChatView conversationId={id} summary={summary} configured={view.configured} today={forToday} about={thing} onOpen={(made: ConversationSummary) => navigate(addressOf(made.id), { replace: true })} onNew={() => navigate(SPROUT_PAGE)} onFork={openForked} commands={{ ...panelCommands(id), ...shell.commands }} addressOf={addressOf} sideChat={sideChat} headerControls={<><TuneButton /><PanelToggle conversationId={id} /><DockButton /></>} />
          </div>
          <RightPanel conversationId={id} sideChat={sideChat} configured={view.configured} size={size} onFork={openForked} />
        </div>
        <BackgroundThreadAnnouncer />
      </ToastProvider>
    </div>
    </OpenThingCtx>
  );
}
