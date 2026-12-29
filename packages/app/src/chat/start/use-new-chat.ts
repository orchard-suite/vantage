// upstream: t3code thread.new@9133a6ed9d5a6e6481f7f9ede2f1505c2a3272b6
/**
 * The two ways a new conversation begins, whichever door asks: straight in a
 * space, or after the person picks one. The space goes on the new chat's
 * draft, where the page and the dock both read it, and then the door shows
 * the new chat. A person with no space to pick is asked nothing.
 */
import { useMemo } from 'react';
import { useFrame } from '../../lib/frame.ts';
import { composerDrafts, NEW_CHAT_DRAFT_KEY, type DraftStore } from '../composer/draft-store.ts';
import { useStableCallback } from '../lib/use-stable-callback.ts';
import { spacePicker } from './picker-store.ts';
import { chatSpaces } from './spaces.ts';

export interface NewChat {
  /** Starts one in this space, by its slug; null in no space. */
  readonly start: (space: string | null) => void;
  /** Asks which space first. `current` is where the person is now. */
  readonly ask: (current?: string | null) => void;
}

/** A keyboard goes to the box once the new chat is drawn; a finger opens it itself. */
function toBox(): void {
  if (!(window.matchMedia?.('(pointer: fine)').matches ?? true)) return;
  requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-new-chat] [data-testid=composer-editor]')?.focus()));
}

/** `show` puts the new chat on screen: the page goes to it, the dock turns to it. */
export function useNewChat(show: () => void, drafts: DraftStore = composerDrafts): NewChat {
  const frame = useFrame();
  const start = useStableCallback((space: string | null): void => {
    drafts.setSpace(NEW_CHAT_DRAFT_KEY, space);
    show();
    toBox();
  });
  const ask = useStableCallback((current?: string | null): void => {
    if (chatSpaces(frame).length === 0) start(null);
    else spacePicker.ask({ title: 'Start a conversation in', current, pick: start });
  });
  return useMemo(() => ({ start, ask }), [start, ask]);
}
