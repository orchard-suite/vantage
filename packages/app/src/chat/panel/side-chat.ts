// upstream: t3code apps/web/src/components/chat/useSideChat.ts@7d506d4d63e9dedb4fa6feee44b38ed2ed41436b
/**
 * Starts side chats from a conversation, as T3's side chat does: the hub
 * forks the conversation as it stands after its last turn into a side chat
 * beside it, `open` sends the side question there, and `openDraft` leaves
 * words unsent in the side chat's box instead; it refuses at once while
 * another side chat is still starting, so its caller keeps what it had. The side chat shows as a tab
 * in the conversation's panel. A side chat that never got its message is
 * dropped again, so a failed start leaves nothing behind.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { trimMessageText, type ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { composerDrafts, type DraftStore } from '../composer/draft-store.ts';
import { useStableCallback } from '../lib/use-stable-callback.ts';
import { LIST_KEY } from '../list/use-list.ts';
import { deleteConversation, forkConversation, sendOn } from '../state/api.ts';
import type { Conversation } from '../state/conversation.ts';
import { toastManager } from '../ui/toast.tsx';
import { rightPanelStore } from './panel-store.ts';

export interface SideChatApi {
  readonly fork: (id: string, turn: string, side: boolean) => Promise<ConversationSummary>;
  readonly send: typeof sendOn;
  readonly remove: (id: string) => Promise<unknown>;
}

const hubApi: SideChatApi = { fork: forkConversation, send: sendOn, remove: deleteConversation };

export const SIDE_CHAT_REASONS = {
  side: 'Side chats cannot start side chats.',
  first: 'Side chats start after the first message.',
} as const;

/** The last turn the side chat goes on from: the last one that ended with a place to go on from. */
export function sideChatTurn(conversation: Pick<Conversation, 'turns'> | undefined): string | null {
  const turns = conversation?.turns ?? [];
  for (let i = turns.length - 1; i >= 0; i--) if (turns[i]!.ended?.point !== undefined) return turns[i]!.id;
  return null;
}

/** Why the conversation offers no side chat, or null when it does. */
export function sideChatDisabledReason(input: { readonly conversationId: string | null; readonly side: boolean; readonly conversation: Pick<Conversation, 'turns'> | undefined }): string | null {
  if (input.side) return SIDE_CHAT_REASONS.side;
  if (input.conversationId === null || sideChatTurn(input.conversation) === null) return SIDE_CHAT_REASONS.first;
  return null;
}

export interface SideChat {
  readonly available: boolean;
  readonly disabledReason: string | null;
  /** Forks the conversation, sends the side question, and shows the tab. */
  readonly open: (message?: { readonly text: string }) => Promise<boolean>;
  /** Forks the conversation and leaves `draft` unsent in the side chat's box; false when it cannot start now. */
  readonly openDraft: (draft: string) => boolean;
}

/** `/side [prompt]`, or its alias `/btw [prompt]`, as the whole message. */
export function parseSideChatCommand(text: string): { readonly prompt: string } | null {
  const match = /^\/(?:side|btw)(?=\s|$)[^\S\n]*([\s\S]*)$/i.exec(text.trim());
  return match ? { prompt: trimMessageText(match[1] ?? '') } : null;
}

/** What a conversation that offers no side chat says, as a side chat itself does. */
export const NO_SIDE_CHAT: SideChat = { available: false, disabledReason: SIDE_CHAT_REASONS.side, open: () => Promise.resolve(false), openDraft: () => false };

const words = (error: unknown): string => (error instanceof Error && error.message ? error.message : 'Try again in a moment.');

export function useSideChat(input: { readonly conversationId: string | null; readonly side: boolean; readonly conversation: Pick<Conversation, 'turns'> | undefined; readonly api?: SideChatApi; readonly drafts?: DraftStore }): SideChat {
  const { api = hubApi, drafts = composerDrafts } = input;
  const client = useQueryClient();
  const pending = useRef(false);
  const disabledReason = sideChatDisabledReason(input);

  const start = async (content: { readonly message?: { readonly text: string }; readonly draft?: string }): Promise<boolean> => {
    const parent = input.conversationId;
    const turn = sideChatTurn(input.conversation);
    if (parent === null || turn === null || disabledReason !== null || pending.current) return false;
    pending.current = true;
    try {
      let made: ConversationSummary;
      try {
        made = await api.fork(parent, turn, true);
      } catch (error) {
        toastManager.add({ type: 'error', title: 'Could not start a side chat.', description: words(error) });
        return false;
      }
      // Send before showing the tab: closing a tab whose side chat has no message deletes it.
      if (content.message) {
        try {
          await api.send(made.id, { type: 'send', text: content.message.text, zone: Intl.DateTimeFormat().resolvedOptions().timeZone });
        } catch (error) {
          toastManager.add({ type: 'error', title: 'Could not send the side chat message.', description: words(error) });
          void api.remove(made.id).catch(() => undefined);
          return false;
        }
      } else if (content.draft !== undefined) drafts.setPrompt(made.id, content.draft);
      void client.invalidateQueries({ queryKey: LIST_KEY });
      rightPanelStore.openThread(parent, made.id);
      return true;
    } finally {
      pending.current = false;
    }
  };

  return {
    available: disabledReason === null,
    disabledReason,
    open: useStableCallback((message?: { readonly text: string }) => start(message ? { message } : {})),
    openDraft: useStableCallback((draft: string) => {
      if (disabledReason !== null || pending.current) return false;
      void start({ draft });
      return true;
    }),
  };
}
