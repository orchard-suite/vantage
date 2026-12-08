// upstream: t3code apps/web/src/components/chat/composerCommandKey.ts@5860bfcc94085d5f1496f85ad251960f8606aa6e
/**
 * The menu over the box, run from the box's own edits and keys. A `/` or `@`
 * word at the caret opens it; moving the caret off the word closes it, and
 * Escape closes it until the word changes. Picking an item writes it into
 * the draft in the word's place, or runs the command it names.
 */
import { useId, useState } from 'react';
import type { ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { useStableCallback } from '../lib/use-stable-callback.ts';
import { composerSuggestionOptionId } from './command-menu.tsx';
import { collapseExpandedComposerCursor, detectComposerTrigger, extendReplacementRangeForTrailingSpace, replaceTextRange, type ComposerTrigger } from './composer-logic.ts';
import { resolveComposerMenuActiveItemId } from './menu-highlight.ts';
import { mentionSource, useComposerMenuItems, type ComposerCommandItem } from './menu-items.ts';
import type { PromptCommandKey, PromptEditorChange } from './prompt-editor.tsx';
import { useComposerTriggerState } from './use-trigger-state.ts';

export interface ComposerMenuInput {
  readonly prompt: string;
  /** Writes the draft with the caret at this place in it, counted as the box counts it. */
  readonly setPrompt: (prompt: string, cursor: number) => void;
  /** The box answers a question, where no menu opens. */
  readonly disabled: boolean;
  readonly modelAvailable: boolean;
  readonly freshSessionAvailable: boolean;
  readonly sideChatDisabledReason: string | null;
  readonly onModel: () => void;
  readonly onFreshSession: () => void;
  /** The conversation the box is in, which the menu never offers as context. */
  readonly conversationId: string | null;
  /** Adds a picked conversation to the message as context. */
  readonly onConversation: (conversation: ConversationSummary) => void;
}

const searchKeyOf = (trigger: ComposerTrigger | null): string | null => (trigger ? `${trigger.kind}:${trigger.query}` : null);

export function useComposerMenu(input: ComposerMenuInput) {
  const listId = useId();
  const triggers = useComposerTriggerState(() => null);
  const trigger = input.disabled ? null : triggers.trigger;
  const { items, isLoading } = useComposerMenuItems({ trigger, modelAvailable: input.modelAvailable, freshSessionAvailable: input.freshSessionAvailable, sideChatDisabledReason: input.sideChatDisabledReason, conversationId: input.conversationId });
  const [highlighted, setHighlighted] = useState<{ readonly id: string | null; readonly searchKey: string | null }>({ id: null, searchKey: null });
  const searchKey = searchKeyOf(trigger);
  const activeItemId = resolveComposerMenuActiveItemId({ items, highlightedItemId: highlighted.id, currentSearchKey: searchKey, highlightedSearchKey: highlighted.searchKey });
  const activeItem = items.find((item) => item.id === activeItemId) ?? null;

  const onChange = useStableCallback((change: PromptEditorChange): void => {
    const candidate = change.suppressTrigger ? null : detectComposerTrigger(change.value, change.expandedCursor);
    if (change.textChanged) triggers.setTrigger(candidate);
    else triggers.followCaret(candidate);
  });

  const replace = (at: ComposerTrigger, replacement: string, keepTrailingSpace = true): void => {
    const end = keepTrailingSpace ? extendReplacementRangeForTrailingSpace(input.prompt, at.rangeEnd, replacement) : at.rangeEnd;
    const next = replaceTextRange(input.prompt, at.rangeStart, end, replacement);
    triggers.resetTrigger(null);
    setHighlighted({ id: null, searchKey: null });
    input.setPrompt(next.text, collapseExpandedComposerCursor(next.text, next.cursor));
  };

  const select = useStableCallback((item: ComposerCommandItem): void => {
    if (!trigger) return;
    if (item.type === 'mention') return replace(trigger, `${mentionSource(item.address)} `);
    if (item.type === 'conversation') {
      replace(trigger, '', false);
      input.onConversation(item.conversation);
      return;
    }
    if (item.command === 'model') {
      replace(trigger, '', false);
      input.onModel();
      return;
    }
    if (item.command === 'clear') {
      replace(trigger, '', false);
      input.onFreshSession();
      return;
    }
    if (input.sideChatDisabledReason !== null) return;
    replace(trigger, `/${item.command} `);
  });

  const nudge = (key: 'arrow-up' | 'arrow-down'): void => {
    if (items.length === 0) return;
    const index = items.findIndex((item) => item.id === activeItemId);
    const step = key === 'arrow-down' ? 1 : -1;
    const next = items[(Math.max(0, index) + step + items.length) % items.length];
    setHighlighted({ id: next?.id ?? null, searchKey });
  };

  /** A key the open menu takes: true when it did. */
  const onKey = useStableCallback((key: PromptCommandKey, event: KeyboardEvent): boolean => {
    if (!trigger || event.isComposing) return false;
    if (key === 'escape') {
      triggers.dismissTrigger(trigger);
      return true;
    }
    if (event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) return false;
    if (key === 'arrow-up' || key === 'arrow-down') {
      if (items.length === 0) return false;
      nudge(key);
      return true;
    }
    if ((key === 'enter' || key === 'tab') && activeItem) {
      select(activeItem);
      return true;
    }
    return false;
  });

  const open = trigger !== null;
  return {
    open,
    trigger,
    items,
    isLoading,
    listId,
    activeItemId,
    listbox: open ? { id: listId, activeOptionId: activeItemId ? composerSuggestionOptionId(listId, activeItemId) : null } : null,
    onChange,
    onKey,
    select,
    highlight: (id: string | null) => setHighlighted({ id, searchKey }),
  };
}
