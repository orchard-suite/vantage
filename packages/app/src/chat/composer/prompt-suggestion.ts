// upstream: t3code composer.suggestion@7c6d78336c9655ac43953bbe0d82c0fa165269a2
/**
 * Claude Code's guess at the person's next message, offered as ghost text
 * in an empty box while the turn it follows is the conversation's last and
 * ended well. Tab or Arrow Right takes it; Escape sets it aside for that
 * turn, in every box that shows the conversation.
 */
import { useSyncExternalStore } from 'react';
import { offeredSuggestion, type Conversation } from '../state/conversation.ts';

// Set aside, by conversation and turn, shared by every mounted box and kept across remounts.
let dismissedKeys: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();
const subscribeDismissed = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const readDismissed = () => dismissedKeys;
const dismissKey = (conversationId: string, turn: string) => `${conversationId}\u0000${turn}`;

/**
 * The suggestion to insert when Tab or the hint accepts it. The hint unmounts a render after
 * typing starts, so a late accept must not prepend the suggestion to a draft that has text.
 */
export function promptSuggestionToAccept(suggestion: string | null, draft: string): string | null {
  return draft.length === 0 ? suggestion : null;
}

/** The suggestion the box offers, and the way to set it aside. */
export function usePromptSuggestion(conversationId: string, conversation: Conversation | undefined): { readonly suggestion: string | null; readonly dismiss: () => void } {
  const dismissed = useSyncExternalStore(subscribeDismissed, readDismissed);
  const offered = conversation ? offeredSuggestion(conversation) : undefined;
  return {
    suggestion: offered && !dismissed.has(dismissKey(conversationId, offered.turn)) ? offered.text : null,
    dismiss: () => {
      if (!offered) return;
      dismissedKeys = new Set(dismissedKeys).add(dismissKey(conversationId, offered.turn));
      for (const listener of listeners) listener();
    },
  };
}
