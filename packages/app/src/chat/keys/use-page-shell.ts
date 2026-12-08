// upstream: t3code thread.keys@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
/**
 * The page's own keys, from T3's app shell: show or hide the list, and move
 * focus between the page's areas with F6. The list's state outlives a
 * reload. The page reads the keyboard's layout once here, so a binding
 * matches the key a person's layout puts under it.
 */
import { useEffect, useState } from 'react';
import type { ChatShortcutCommands, ChatShortcutHandler } from './use-chat-shortcuts.ts';
import { isRichTextBoldShortcut } from './keys.ts';
import { trackKeyboardLayout } from './layout.ts';
import { moveWorkspaceFocus, requestWorkspaceContentFocus, startWorkspaceFocus } from './workspace-focus.ts';

export const LIST_OPEN_STORAGE_KEY = 'sprout.list-open';

const readListOpen = (): boolean => {
  try {
    return localStorage.getItem(LIST_OPEN_STORAGE_KEY) !== 'false';
  } catch {
    return true;
  }
};

export interface PageShell {
  readonly listOpen: boolean;
  readonly commands: ChatShortcutCommands;
}

export function usePageShell(): PageShell {
  const [listOpen, setListOpen] = useState(readListOpen);
  useEffect(() => trackKeyboardLayout(), []);
  useEffect(() => startWorkspaceFocus(), []);
  useEffect(() => {
    try {
      localStorage.setItem(LIST_OPEN_STORAGE_KEY, String(listOpen));
    } catch {
      // A browser that keeps no storage keeps the list's state for this visit only.
    }
  }, [listOpen]);

  const move = (direction: 1 | -1): ChatShortcutHandler => ({ event }) => {
    if (event.isComposing) return false;
    // Inside a dialog the move is refused, but the key is still consumed.
    moveWorkspaceFocus(direction);
  };
  const commands: ChatShortcutCommands = {
    'sidebar.toggle': ({ event }) => {
      // Over selected words in the box the chord is bold.
      if (isRichTextBoldShortcut(event, window.getSelection())) return false;
      if (event.repeat) return;
      // Hiding the list with focus in it hands focus to the chat.
      if (listOpen && document.activeElement?.closest('[data-workspace-area="sidebar"]')) requestWorkspaceContentFocus();
      setListOpen(!listOpen);
    },
    'workspace.focusNext': move(1),
    'workspace.focusPrevious': move(-1),
  };
  return { listOpen, commands };
}
