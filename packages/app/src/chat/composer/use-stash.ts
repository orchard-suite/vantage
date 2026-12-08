// upstream: t3code apps/web/src/components/chat/useComposerStash.ts@5860bfcc94085d5f1496f85ad251960f8606aa6e
/**
 * The stash in the box: Mod+S sets the draft aside and empties the box, and
 * with an empty box brings back the one draft the stash holds, or opens the
 * drawer when it holds more. A draft goes into the stash before the box is
 * cleared, so nothing is lost if the tab closes between. While a queued
 * message is open for editing, a stash takes it out of the queue.
 */
import { useEffect, useRef, useState } from 'react';
import { useStableCallback } from '../lib/use-stable-callback.ts';
import { toastManager } from '../ui/toast.tsx';
import { isMac } from './dispatch.ts';
import { restoreTrailingTokenSpace } from './mentions.ts';
import { MAX_STASH_ENTRIES, promptStash, usePromptStash, type PromptStashEntry, type PromptStashStore } from './stash-store.ts';

const OPEN_MODAL_DIALOG_SELECTOR = ':is([data-slot="dialog-popup"], [data-slot="alert-dialog-popup"], [data-slot="command-dialog-popup"]):is([data-open],[data-ending-style])';

/** Mod+S: Command on a Mac, Control elsewhere, and nothing else held. */
export function isStashShortcut(event: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>, mac: boolean = isMac()): boolean {
  const mod = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  return mod && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 's';
}

export const stashShortcutLabel = (mac: boolean = isMac()): string => (mac ? '⌘S' : 'Ctrl+S');

const isEditable = (target: Element): boolean => target.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]') !== null;

export interface ComposerStashInput {
  /** The words in the box now. */
  readonly prompt: string;
  /** Empties the box after a stash. */
  readonly clearPrompt: () => void;
  /** Puts restored words in the box, caret at their end. */
  readonly setPrompt: (prompt: string) => void;
  /** The box's card, which holds its text box. */
  readonly composerRef: { readonly current: HTMLElement | null };
  /** The agent's question waits on an answer: a restore would land in the answer. */
  readonly answering: boolean;
  /** The / or @ menu is open: the drawer stays shut under it. */
  readonly composerMenuOpen: boolean;
  readonly collapsed: boolean;
  readonly expand: () => void;
  /** Present while a queued message is open in the box: takes it out of the queue, false when it stays. */
  readonly moveQueuedToStash: (() => Promise<boolean>) | undefined;
  readonly store?: PromptStashStore;
}

export function useComposerStash(input: ComposerStashInput) {
  const { prompt, composerMenuOpen, store = promptStash } = input;
  const entries = usePromptStash(store);
  // The drawer closes once the words in the box change, or the / menu opens over it.
  const [anchor, setAnchor] = useState<{ readonly prompt: string; readonly composerMenuOpen: boolean } | null>(null);
  if (anchor !== null) {
    if (anchor.prompt !== prompt) setAnchor(null);
    else if (anchor.composerMenuOpen !== composerMenuOpen) setAnchor(composerMenuOpen ? null : { prompt, composerMenuOpen });
  }
  const close = () => setAnchor(null);
  const toggleOpen = () => setAnchor((current) => (current === null ? { prompt, composerMenuOpen } : null));
  // Each stash bumps the key; the badge plays its rise once per key.
  const [pulseKey, setPulseKey] = useState(0);
  const inFlight = useRef(new Set<string>());

  const restore = useStableCallback((entry: PromptStashEntry) => {
    if (input.answering) {
      toastManager.add({ type: 'error', title: "Restore this prompt after the agent's question is answered." });
      return;
    }
    close();
    const taken = store.takeEntry(entry.id);
    if (!taken.entry) return;
    if (!taken.durable) toastManager.add({ type: 'warning', title: 'Restored prompt may reappear in the stash', description: 'Browser storage rejected the update, so this entry could still be there after a reload.' });
    const current = input.prompt;
    const restored = taken.entry.prompt;
    const next = restored.length === 0 ? current : current.trim().length > 0 ? `${current.replace(/\s+$/, '')}\n\n${restored}` : restored;
    if (next !== current) input.setPrompt(next);
  });

  const remove = useStableCallback((entry: PromptStashEntry) => {
    const { durable } = store.takeEntry(entry.id);
    if (!entries.some((candidate) => candidate.id !== entry.id)) close();
    if (!durable) toastManager.add({ type: 'warning', title: 'Stash entry may come back', description: 'Browser storage rejected the delete, so this prompt could reappear after a reload.' });
  });

  const stash = useStableCallback(async () => {
    // Leading whitespace can be code indentation, so only the end is trimmed, keeping a last mention's space.
    const words = restoreTrailingTokenSpace(input.prompt.trimEnd());
    if (words.length === 0) {
      const all = store.entries();
      const only = all.length === 1 ? all[0] : undefined;
      if (only) restore(only);
      else toggleOpen();
      return;
    }
    if (inFlight.current.has(words)) return;
    inFlight.current.add(words);
    try {
      const id = crypto.randomUUID();
      const { full, written, durable } = store.stashEntry({ id, createdAt: new Date().toISOString(), prompt: words });
      // A full or rejected write kept nothing, so the box stays as it is.
      if (full) {
        toastManager.add({ type: 'warning', title: 'Stash is full', description: `The stash holds ${MAX_STASH_ENTRIES} prompts. Restore or delete one to make room; the box was left as it is.` });
        return;
      }
      if (!written) {
        toastManager.add({ type: 'error', title: 'Could not stash this prompt', description: 'Browser storage rejected the write, so the box was left as it is. Free up site data and try again.' });
        return;
      }
      if (!durable) toastManager.add({ type: 'warning', title: 'Stashed prompt will not survive a reload', description: 'Browser storage is unavailable, so this stash is kept in memory only for this session.' });
      if (input.moveQueuedToStash) {
        // Written before the queue drops it, so a refused drop leaves the message queued and takes the entry back.
        if (!(await input.moveQueuedToStash())) {
          store.takeEntry(id);
          return;
        }
      } else {
        input.clearPrompt();
      }
      setPulseKey((key) => key + 1);
    } finally {
      inFlight.current.delete(words);
    }
  });

  const toggleMenu = useStableCallback(() => {
    if (input.collapsed) {
      input.expand();
      setAnchor({ prompt, composerMenuOpen });
      return;
    }
    toggleOpen();
  });

  const onShortcut = useStableCallback((event: KeyboardEvent) => {
    if (!isStashShortcut(event)) return;
    // Always claim the key, so the browser's save dialog never opens.
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    if (document.querySelector(OPEN_MODAL_DIALOG_SELECTOR) !== null) return;
    const target = event.target;
    if (target instanceof Element && isEditable(target) && !input.composerRef.current?.contains(target)) return;
    if (input.answering) {
      toggleOpen();
      return;
    }
    void stash();
  });
  // Capture, so Mod+S never reaches the save dialog even when a focused widget stops the key.
  useEffect(() => {
    window.addEventListener('keydown', onShortcut, true);
    return () => window.removeEventListener('keydown', onShortcut, true);
  }, [onShortcut]);

  return { entries, open: anchor !== null, close, pulseKey, restore, remove, stash, toggleMenu };
}
