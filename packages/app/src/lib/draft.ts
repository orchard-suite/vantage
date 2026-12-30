/**
 * A note a person is writing, kept in this tab until it is sent or let go,
 * so a reload they choose, or one a refusal asks for, never takes it.
 */
import { useState } from 'react';

const keyOf = (name: string): string => `vt-draft:${name}`;
const kept = (name: string): string => (typeof sessionStorage === 'undefined' ? '' : (sessionStorage.getItem(keyOf(name)) ?? ''));

/** Whether a note was left under this name. */
export const hasDraft = (name: string): boolean => kept(name) !== '';

/** The note under this name, and how it changes; empty words let it go. */
export function useDraft(name: string, first = ''): readonly [string, (text: string) => void] {
  const [text, setText] = useState(() => kept(name) || first);
  const set = (next: string): void => {
    setText(next);
    if (next) sessionStorage.setItem(keyOf(name), next);
    else sessionStorage.removeItem(keyOf(name));
  };
  return [text, set];
}
