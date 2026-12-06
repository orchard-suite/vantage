/**
 * Whether the key that sends the other way is held now, so the send button
 * shows what a click will do before the click.
 */
import { useSyncExternalStore } from 'react';
import { alternateModifierHeld } from './dispatch.ts';

let held = false;
const listeners = new Set<() => void>();

function set(next: boolean): void {
  if (next === held) return;
  held = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0 && typeof window !== 'undefined') {
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onKey, true);
    window.addEventListener('blur', onBlur);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && typeof window !== 'undefined') {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', onKey, true);
      window.removeEventListener('blur', onBlur);
      held = false;
    }
  };
}

function onKey(event: KeyboardEvent): void {
  set(alternateModifierHeld(event));
}

// A key let go in another window never reaches this one.
function onBlur(): void {
  set(false);
}

export function useAlternateModifier(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => held,
    () => false,
  );
}
