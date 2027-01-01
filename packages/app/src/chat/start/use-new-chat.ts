// upstream: t3code thread.new@9133a6ed9d5a6e6481f7f9ede2f1505c2a3272b6
/**
 * How a new conversation begins, whichever door asks: at once, in the space
 * the person is in, or in none where they are in no space. The space goes on
 * the new chat's draft, where the page and the dock both read it, and then
 * the door shows the new chat, whose heading names the space and changes it.
 */
import type { ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { NEW_CHAT } from '../../frame/dock-store.ts';
import { composerDrafts, NEW_CHAT_DRAFT_KEY, type DraftStore } from '../composer/draft-store.ts';
import { useStableCallback } from '../lib/use-stable-callback.ts';

/** Starts one in this space, by its slug; none starts it in no space. */
export type NewChat = (space: string | null | undefined) => void;

/** The space of the chat on screen, as the dock names it, for a door with no space's page beside it. The chief of staff is in none. */
export function spaceOfChat(shown: string | null, conversations: readonly ConversationSummary[], drafts: DraftStore = composerDrafts): string | undefined {
  if (shown === NEW_CHAT) return drafts.read(NEW_CHAT_DRAFT_KEY).space;
  const at = conversations.find((c) => c.id === shown);
  return at?.day ? undefined : at?.space?.slug;
}

/** A keyboard goes to the box once the new chat is drawn; a finger opens it itself. */
function toBox(): void {
  if (!(window.matchMedia?.('(pointer: fine)').matches ?? true)) return;
  requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-new-chat] [data-testid=composer-editor]')?.focus()));
}

/** `show` puts the new chat on screen: the page goes to it, the dock turns to it. */
export function useNewChat(show: () => void, drafts: DraftStore = composerDrafts): NewChat {
  return useStableCallback((space) => {
    drafts.setSpace(NEW_CHAT_DRAFT_KEY, space ?? null);
    show();
    toBox();
  });
}
