// upstream: t3code composer.fresh-session@93fe0b6f6c4544437916a8a9c025bf601ca6a4d4
/**
 * `/clear` arms a fresh session: the conversation's next message begins a
 * new session, which sees nothing said before it, while everything said
 * stays on the page. The arm is the reader's until that message goes, so
 * the notice above the box can take it back. Arms are kept by conversation,
 * each valued by when it was made.
 */
import { createElement, useSyncExternalStore } from 'react';
import { EraserIcon } from '../ui/icons.tsx';
import type { ComposerBannerStackItem } from './banner.tsx';

export interface FreshSessionArms {
  arm(key: string): void;
  /** With `arm`, clears only that arm, so a send never takes back one made while it was on its way. */
  disarm(key: string, arm?: number): void;
  read(key: string): number | undefined;
  subscribe(listener: () => void): () => void;
}

export function createFreshSessionArms(now: () => number = Date.now): FreshSessionArms {
  let arms: Readonly<Record<string, number>> = {};
  const listeners = new Set<() => void>();
  const set = (next: Readonly<Record<string, number>>): void => {
    arms = next;
    for (const listener of listeners) listener();
  };
  return {
    arm: (key) => set({ ...arms, [key]: now() }),
    disarm(key, arm) {
      if (arms[key] === undefined || (arm !== undefined && arms[key] !== arm)) return;
      const { [key]: _removed, ...rest } = arms;
      set(rest);
    },
    read: (key) => arms[key],
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

export const freshSessionArms = createFreshSessionArms();

export function useFreshSessionArmed(key: string, arms: FreshSessionArms = freshSessionArms): boolean {
  return useSyncExternalStore(arms.subscribe, () => arms.read(key) !== undefined);
}

/** `/clear` as the whole message arms a fresh session instead of sending. */
export function isClearComposerCommand(text: string): boolean {
  return /^\/clear\s*$/i.test(text.trim());
}

/** Shown while `/clear` is armed; dismissing it keeps the current session. */
export function freshSessionBannerItem(onUndo: () => void, agent: string): ComposerBannerStackItem {
  return {
    id: 'fresh-session',
    variant: 'info',
    icon: createElement(EraserIcon),
    title: 'Your next message starts a fresh session',
    description: `${agent} won't see earlier messages in this conversation.`,
    dismissLabel: 'Keep the current session',
    onDismiss: onUndo,
  };
}
