// upstream: t3code thread.right-panel@7d506d4d63e9dedb4fa6feee44b38ed2ed41436b
/**
 * The conversation's panel, from T3's right panel: inline beside the chat,
 * as wide as a drag on its edge leaves it, or a sheet over the chat on a
 * narrow screen. It can fill the page. Its tabs are side chats, and the
 * source of an answer; with none
 * open it offers what it can show. Closing a side chat nobody wrote in
 * deletes it. The panel's keys and its toggle in the header live here.
 */
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { composerDrafts } from '../composer/draft-store.ts';
import { requestWorkspaceContentFocus, requestWorkspaceFocus, workspaceAreaProps } from '../keys/workspace-focus.ts';
import type { ChatShortcutCommands } from '../keys/use-chat-shortcuts.ts';
import { useMediaQuery } from '../lib/use-media-query.ts';
import { LIST_KEY, useConversationList } from '../list/use-list.ts';
import { deleteConversation } from '../state/api.ts';
import { conversations } from '../state/store.ts';
import { Button } from '../ui/button.tsx';
import { cn } from '../ui/cn.ts';
import { CloseIcon, ExpandIcon, PanelIcon, ShrinkIcon } from '../ui/icons.tsx';
import { LAYER } from '../ui/layers.ts';
import { SharedTooltipTrigger } from '../ui/shared-tooltip.tsx';
import { PanelLauncher, surfaceActions } from './panel-launcher.tsx';
import { rightPanelStore, useRightPanel, type RightPanelSurface } from './panel-store.ts';
import { PanelTabs } from './panel-tabs.tsx';
import type { SideChat } from './side-chat.ts';
import { SideThreadPane } from './side-thread-pane.tsx';
import { SourcePane } from './source-pane.tsx';
import type { PanelWidth } from './use-panel-width.ts';

export const RIGHT_PANEL_INLINE_LAYOUT_MEDIA_QUERY = '(max-width: 980px)';

/** Whether a side chat may go with its tab: nobody wrote in it, as far as this page can tell for sure. */
export function isUnusedSideChat(summary: Pick<ConversationSummary, 'side' | 'sentAt'> | undefined, held: { readonly stream: string; readonly loading: boolean; readonly conversation: { readonly entries: ReadonlyArray<{ readonly kind: string }> } } | undefined): boolean {
  if (summary?.side !== true || summary.sentAt !== undefined) return false;
  if (held === undefined || held.stream !== 'live' || held.loading) return false;
  return !held.conversation.entries.some((e) => e.kind === 'message');
}

/** The panel's keys: show or hide it, and fill the page with it or give the chat its room back. */
export function panelCommands(ref: string | null): ChatShortcutCommands {
  return {
    'rightPanel.toggle': ({ event }) => {
      if (ref === null) return false;
      if (event.repeat) return;
      const open = rightPanelStore.getState()[ref]?.open === true;
      if (open && document.activeElement?.closest('[data-workspace-area="panel"]')) requestWorkspaceContentFocus();
      rightPanelStore.toggleVisibility(ref);
    },
    'rightPanel.toggleMaximized': ({ event }) => {
      if (ref === null) return false;
      if (event.repeat) return;
      const panel = rightPanelStore.getState()[ref];
      // A closed panel opens straight into maximized.
      if (!panel?.maximized) requestWorkspaceFocus({ area: 'panel' });
      rightPanelStore.setMaximized(ref, !panel?.maximized);
    },
  };
}

/** The header's toggle for the panel. */
export function PanelToggle({ conversationId }: { readonly conversationId: string | null }) {
  const open = useRightPanel(conversationId).open;
  if (conversationId === null) return null;
  return (
    <SharedTooltipTrigger
      label="Toggle right panel"
      render={
        <Button variant="ghost" size="icon-xs" aria-label="Toggle right panel" aria-pressed={open} onClick={() => rightPanelStore.toggleVisibility(conversationId)}>
          <PanelIcon />
        </Button>
      }
    />
  );
}

export interface RightPanelProps {
  readonly conversationId: string | null;
  readonly sideChat: SideChat;
  readonly configured: boolean;
  readonly size: PanelWidth;
  readonly onFork: (made: ConversationSummary) => void;
}

export function RightPanel({ conversationId, sideChat, configured, size, onFork }: RightPanelProps) {
  const panel = useRightPanel(conversationId);
  const sheet = useMediaQuery(RIGHT_PANEL_INLINE_LAYOUT_MEDIA_QUERY);
  const client = useQueryClient();
  const list = useConversationList(false).conversations;
  const summaries = useMemo(() => new Map(list.map((c) => [c.id, c])), [list]);
  const actions = surfaceActions(sideChat);
  if (conversationId === null) return null;
  const ref = conversationId;
  const active = panel.surfaces.find((s) => s.id === panel.activeSurfaceId) ?? null;

  const close = (surfaces: readonly RightPanelSurface[]) => {
    rightPanelStore.closeSurfaces(ref, surfaces.map((s) => s.id));
    for (const surface of surfaces) {
      if (surface.kind !== 'thread') continue;
      if (!isUnusedSideChat(summaries.get(surface.threadId), conversations.of(surface.threadId).read())) continue;
      void deleteConversation(surface.threadId).then(
        () => {
          composerDrafts.clear(surface.threadId);
          conversations.forget(surface.threadId);
          void client.invalidateQueries({ queryKey: LIST_KEY });
        },
        () => undefined,
      );
    }
  };
  const closePanel = (byPointer: boolean) => {
    // Closing from inside the panel hands focus to the chat.
    if (byPointer || document.activeElement?.closest('[data-workspace-area="panel"]')) requestWorkspaceContentFocus();
    rightPanelStore.close(ref);
  };

  const layoutControls = (
    <div className="flex shrink-0 items-center gap-0.5">
      {sheet ? null : (
        <SharedTooltipTrigger
          label={panel.maximized ? 'Restore panel size' : 'Maximize panel'}
          render={
            <Button variant="ghost" size="icon-xs" aria-label={panel.maximized ? 'Restore panel size' : 'Maximize panel'} onClick={() => rightPanelStore.setMaximized(ref, !panel.maximized)}>
              {panel.maximized ? <ShrinkIcon /> : <ExpandIcon />}
            </Button>
          }
        />
      )}
      <SharedTooltipTrigger
        label="Close panel"
        render={
          <Button variant="ghost" size="icon-xs" aria-label="Close panel" onClick={() => closePanel(true)}>
            <CloseIcon />
          </Button>
        }
      />
    </div>
  );

  const body = (
    <div {...workspaceAreaProps('panel', 3, 'Space panel')} className="flex min-h-0 flex-1 flex-col bg-panel outline-none" data-right-panel>
      <PanelTabs surfaces={panel.surfaces} activeSurfaceId={panel.activeSurfaceId} summaries={summaries} actions={actions} onActivate={(s) => rightPanelStore.activateSurface(ref, s.id)} onClose={close} layoutControls={layoutControls} />
      <div className="flex min-h-0 flex-1 flex-col" data-right-panel-surface-content>
        {active === null ? <PanelLauncher open={panel.open} actions={actions} /> : active.kind === 'source' ? <SourcePane conversationId={ref} at={active} /> : <SideThreadPane key={active.id} parentId={ref} surface={active} configured={configured} onClose={() => close([active])} onFork={onFork} />}
      </div>
    </div>
  );

  if (sheet) {
    return (
      <DialogPrimitive.Root open={panel.open} onOpenChange={(open) => (open ? undefined : closePanel(false))}>
        <DialogPrimitive.Portal keepMounted>
          <DialogPrimitive.Backdrop className={cn(LAYER.dialog, 'fixed inset-0 bg-scrim transition-opacity duration-(--d-2) ease-out data-starting-style:opacity-0 data-ending-style:opacity-0')} />
          <DialogPrimitive.Popup data-slot="sheet-popup" aria-label="Space panel" className={cn(LAYER.dialog, 'fixed inset-y-0 right-0 flex w-[min(42vw,28rem)] min-w-80 max-w-[28rem] flex-col border-line border-l bg-panel shadow-3 outline-none transition-[translate] duration-(--d-2) ease-out data-starting-style:translate-x-full data-ending-style:translate-x-full max-[760px]:w-[min(88vw,24rem)] max-[760px]:min-w-0')}>
            {body}
          </DialogPrimitive.Popup>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    );
  }
  if (!panel.open) return null;
  return (
    <aside aria-label="Space panel" className={cn('relative flex min-h-0 shrink-0 flex-col border-line border-l', panel.maximized && 'flex-1')} style={panel.maximized ? undefined : { width: size.width }}>
      {panel.maximized ? null : <div role="separator" aria-orientation="vertical" aria-label="Resize panel" className="absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize touch-none" {...size.handle} />}
      {body}
    </aside>
  );
}
