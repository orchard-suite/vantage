// upstream: t3code thread.keys@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
/**
 * The chat's keyboard commands, from T3's chat view: stop the turn, send or
 * open the queued message, copy the conversation's link, start a new chat,
 * and the box's chords. The host adds the page's own (the list, the panel).
 * The state each binding's condition reads comes from here, so the box's
 * Enter and the window's keys read a press alike.
 */
import type { RefObject } from 'react';
import type { QueuedRunsControlHandle } from '../composer/queued-runs-control.tsx';
import { isEditableFocused } from '../keys/editable.ts';
import type { ShortcutContext } from '../keys/shortcut.ts';
import { isSideChatShortcutTarget, useChatShortcuts, type ChatShortcutCommands } from '../keys/use-chat-shortcuts.ts';
import { toastManager } from '../ui/toast.tsx';
import type { ChatComposerHandle } from '../composer/chat-composer.tsx';

export interface ThreadCommandsInput {
  readonly enabled: boolean;
  /** A side chat in its pane. */
  readonly embedded?: boolean;
  readonly composerElement?: HTMLElement | null;
  readonly box: RefObject<ChatComposerHandle | null>;
  readonly queue: RefObject<QueuedRunsControlHandle | null>;
  /** The conversation shown; none on the new chat. */
  readonly shown: string | null;
  readonly turnRunning: boolean;
  /** Whether the box holds nothing to send, and nothing else owns it. */
  readonly composerEmpty: () => boolean;
  readonly canStop: boolean;
  readonly onStop: () => void;
  readonly onNew: () => void;
  /** Starts a new chat in no space. */
  readonly onNewWithoutSpace: () => void;
  /** The conversation's address, for the link a copy puts on the clipboard. */
  readonly addressOf?: (id: string) => string;
  readonly find: { readonly active: boolean; readonly open: () => boolean; readonly close: () => void };
  /** The page's own commands, which win over the chat's. */
  readonly extra?: ChatShortcutCommands;
}

/** The state a binding's condition reads, the same for the window's keys and the box's Enter. */
export function threadShortcutContext(input: Pick<ThreadCommandsInput, 'embedded' | 'shown' | 'turnRunning' | 'composerEmpty'>, target: EventTarget | null): ShortcutContext {
  const active = typeof document === 'undefined' ? null : document.activeElement;
  return {
    editableFocus: isEditableFocused(target),
    modelPickerOpen: typeof document !== 'undefined' && document.querySelector('[data-model-picker-content]') !== null,
    composerFocus: active?.getAttribute('data-testid') === 'composer-editor' && isSideChatShortcutTarget(active) === (input.embedded === true),
    draftThreadRoute: input.shown === null,
    turnRunning: input.turnRunning,
    composerEmpty: input.composerEmpty(),
  };
}

async function copyLink(link: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(link);
  } catch {
    toastManager.add({ type: 'error', title: 'The link was not copied', description: 'The browser kept the clipboard closed.' });
  }
}

export function useThreadCommands(input: ThreadCommandsInput): void {
  const commands: ChatShortcutCommands = {
    'thread.copyReference': ({ event }) => {
      if (input.shown === null || !input.addressOf) return false;
      if (!event.repeat) void copyLink(new URL(input.addressOf(input.shown), window.location.href).href);
    },
    'chat.find': () => input.find.open(),
    'chat.new': ({ event }) => {
      if (input.embedded) return false;
      if (!event.repeat) input.onNew();
    },
    'chat.newWithoutSpace': ({ event }) => {
      if (input.embedded) return false;
      if (!event.repeat) input.onNewWithoutSpace();
    },
    'thread.steerQueuedMessage': ({ event }) => {
      if (event.isComposing || event.keyCode === 229) return false;
      return input.queue.current?.steerNext(event.repeat) ?? false;
    },
    'thread.editQueuedMessage': ({ event }) => input.shown !== null && input.box.current?.isCaretAtStart() === true && input.queue.current?.editLatest(event.repeat) === true,
    'thread.stop': ({ event }) => {
      if (!input.canStop) return false;
      if (!event.repeat) input.onStop();
    },
    ...input.extra,
  };
  useChatShortcuts({
    enabled: input.enabled,
    ...(input.embedded ? { embedded: true, composerElement: input.composerElement ?? null } : {}),
    getContext: (target) => threadShortcutContext(input, target),
    findActive: input.find.active,
    closeFind: () => {
      input.find.close();
      input.box.current?.focusAtEnd();
    },
    composerRef: input.box,
    commands,
  });
}
