/**
 * Whether the person's window is a phone's. A page of the hub reads that
 * from its own window. The panel beside another app's page (VAN-5030) is
 * drawn in a frame as narrow as a phone inside a wide window, so there the
 * app says how wide the window is, and the chat keeps the sizes it has in
 * the hub's own dock. The `sm`, `md`, and `max-sm` variants in `app.css` read
 * the same mark; what must fit the frame itself uses `narrow` and `roomy`.
 */
import { useSyncExternalStore } from 'react';

const PHONE = '(max-width: 639px)';
/** The layouts a window reaches, by its width in pixels. */
const REACHES = { sm: 640, md: 768 } as const;

const heard = new Set<() => void>();

/** The app outside says how wide the window is. */
export function tellWindow(width: number): void {
  const root = document.documentElement;
  const reached = Object.entries(REACHES).flatMap(([name, from]) => (width >= from ? [name] : [])).join(' ');
  if (root.dataset['window'] === reached) return;
  root.dataset['window'] = reached;
  for (const fn of heard) fn();
}

export function isPhone(): boolean {
  if (typeof window === 'undefined') return false;
  const told = document.documentElement.dataset['window'];
  return told === undefined ? (window.matchMedia?.(PHONE).matches ?? false) : !told.split(' ').includes('sm');
}

function hear(fn: () => void): () => void {
  heard.add(fn);
  const query = window.matchMedia?.(PHONE);
  query?.addEventListener('change', fn);
  return () => {
    heard.delete(fn);
    query?.removeEventListener('change', fn);
  };
}

export const usePhone = (): boolean => useSyncExternalStore(hear, isPhone, () => false);
