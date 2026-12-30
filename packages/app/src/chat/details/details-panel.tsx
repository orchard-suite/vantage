// upstream: t3code thread.details@7d506d4d63e9dedb4fa6feee44b38ed2ed41436b
/**
 * The conversation's details, from T3's thread details panel: its lineage
 * and side chats, the items it changed, the agent's tasks, the usage limit,
 * and the context the last answer filled, each in the person's order and
 * each shown only when they turned it on. A right click on the card, or
 * the card's own control when it holds nothing, chooses what shows.
 */
import { useState, type ReactNode } from 'react';
import type { ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { useConversationList } from '../list/use-list.ts';
import type { Conversation } from '../state/conversation.ts';
import { SlidersIcon } from '../ui/icons.tsx';
import { Menu, MenuPopup } from '../ui/menu.tsx';
import { ThreadDetailsBlocks } from './details-blocks.tsx';
import { ThreadDetailsCard, type DetailsCanvas, type DetailsHandle } from './details-card.tsx';
import { resolveThreadDetailsOrder, resolveThreadDetailsVisibility, THREAD_DETAILS_ITEMS, type ThreadDetailsBlockId } from './details-items.ts';
import { ThreadDetailsItemsMenuItems } from './details-items-menu.tsx';
import { DETAILS_ICON_CLASS, ThreadDetailsRow } from './details-parts.tsx';
import { useThreadDetailsSettings } from './details-settings.ts';
import { ThreadDetailsTasks } from './details-tasks.tsx';
import { ThreadDetailsContext, ThreadDetailsUsage } from './details-usage.tsx';
import { ThreadDetailsIssueRows } from './issue-rows.tsx';
import { useBuilders } from './use-builders.ts';
import { ThreadRelationshipsPanel } from './relationships.tsx';

export interface ThreadDetailsPanelProps {
  readonly conversationId: string;
  readonly conversation: Conversation | undefined;
  readonly canvas: DetailsCanvas;
  readonly handle: DetailsHandle;
  /** Opens a conversation in this chat's place. */
  readonly onOpen: (summary: ConversationSummary) => void;
  /** Shows the card of a run this chat started, by its item's page. */
  readonly onShowRun: (href: string) => void;
  readonly now?: () => number;
}

const NO_TASKS: Conversation['tasks'] = [];

export function ThreadDetailsPanel({ conversationId, conversation, canvas, handle, onOpen, onShowRun, now = Date.now }: ThreadDetailsPanelProps) {
  const visible = useThreadDetailsSettings(resolveThreadDetailsVisibility);
  const order = useThreadDetailsSettings(resolveThreadDetailsOrder);
  const list = useConversationList(false).conversations;
  const builders = useBuilders(conversationId, conversation, list);
  const [menuAt, setMenuAt] = useState<{ readonly x: number; readonly y: number } | null>(null);
  const todos = conversation?.todos ?? [];

  return (
    <ThreadDetailsCard
      conversationId={conversationId}
      canvas={canvas}
      handle={handle}
      contentKey={`${order.join()}:${THREAD_DETAILS_ITEMS.filter((item) => visible[item.id]).map((item) => item.id).join()}`}
      onContextMenu={(event) => {
        // Fields, links, and selected text keep their own menus.
        const target = event.target;
        const selection = window.getSelection();
        if (!(target instanceof Element) || !event.currentTarget.contains(target) || target.closest('input, textarea, [contenteditable], a[href]') || (selection && !selection.isCollapsed && (event.currentTarget.contains(selection.anchorNode) || event.currentTarget.contains(selection.focusNode)))) return;
        event.preventDefault();
        setMenuAt({ x: event.clientX, y: event.clientY });
      }}
    >
      {(density) => {
        const blocks: Record<ThreadDetailsBlockId, ReactNode> = {
          relationships: density === 'full' && (visible.lineage || visible.sideChats) ? <ThreadRelationshipsPanel key={conversationId} conversationId={conversationId} list={list} tasks={conversation?.tasks ?? NO_TASKS} builders={builders} showLineage={visible.lineage} showSideChats={visible.sideChats} onOpen={onOpen} onShowRun={onShowRun} /> : null,
          issues: visible.issues ? <ThreadDetailsIssueRows conversation={conversation} compact={density !== 'full'} /> : null,
          tasks: visible.tasks && todos.length > 0 ? <ThreadDetailsTasks todos={todos} compact={density !== 'full'} /> : null,
          usage: visible.usage ? <ThreadDetailsUsage conversation={conversation} now={now()} /> : null,
          context: visible.context ? <ThreadDetailsContext conversation={conversation} /> : null,
        };
        return (
          <>
            <div className="group/details-items">
              <ThreadDetailsBlocks order={order} blocks={blocks} />
              {/* Shown only when no block above has content, so an emptied card can be refilled. */}
              <div className="p-2 group-has-[[data-thread-details-block]:not(:empty)]/details-items:hidden">
                <ThreadDetailsRow
                  onClick={(event) => {
                    const rect = event.currentTarget.getBoundingClientRect();
                    setMenuAt({ x: rect.left, y: rect.bottom });
                  }}
                >
                  <SlidersIcon className={DETAILS_ICON_CLASS} />
                  Choose what to show
                </ThreadDetailsRow>
              </div>
            </div>
            <Menu open={menuAt !== null} onOpenChange={(open) => (open ? undefined : setMenuAt(null))}>
              <MenuPopup anchor={menuAt ? { getBoundingClientRect: () => DOMRect.fromRect({ x: menuAt.x, y: menuAt.y, width: 0, height: 0 }) } : null} align="start" side="bottom">
                <ThreadDetailsItemsMenuItems />
              </MenuPopup>
            </Menu>
          </>
        );
      }}
    </ThreadDetailsCard>
  );
}
