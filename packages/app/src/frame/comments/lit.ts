/**
 * The one comment lit on the page and in the conversation (VAN-5068). A
 * press on a comment anywhere (its message, Sprout's reply, the tray, a
 * work item) goes to its part and lights it there and on the message; a
 * press on its mark does the same from the page's side.
 */
import { useSyncExternalStore } from 'react';
import type { PartAnchor } from '../../../../hub/src/page-comments/contract.ts';
import { here, navigate } from '../../lib/router.ts';
import { bare } from './model.ts';

export interface Lit {
  /** The comment's own id until it is sent, then its batch and number. */
  readonly key: string;
  readonly page: string;
}

let now: Lit | null = null;
const heard = new Set<() => void>();
const subscribe = (l: () => void): (() => void) => {
  heard.add(l);
  return () => void heard.delete(l);
};

export const lit = {
  get: (): Lit | null => now,
  set(next: Lit | null): void {
    if (next?.key === now?.key && next?.page === now?.page) return;
    now = next;
    for (const l of heard) l();
  },
};

export const useLit = (): Lit | null => useSyncExternalStore(subscribe, lit.get, lit.get);

/** The key a sent comment is lit by. */
export const sentKey = (batch: string, n: number): string => `${batch}:${n}`;

/** Where on its page a comment's part is: a deck opens at the slide, a diagram at the view. */
export const partHref = (page: string, a: PartAnchor): string => (a.kind === 'slide' ? `${page}#${a.view}/${a.id ?? a.slide + 1}` : a.kind === 'box' || a.kind === 'line' ? `${page}#${a.view}` : page);

/** The view a comment to be lit is on. It names no slide: the viewer turns to a lit comment's slide, wherever the slide has moved to. */
const viewHref = (page: string, a: PartAnchor): string => (a.kind === 'slide' ? `${page}#${a.view}` : partHref(page, a));

/** Goes to a comment's part and lights it; pressed again while it is lit, it is lit no more. */
export function goTo(key: string, page: string, a: PartAnchor): void {
  if (bare(here()) === page && now?.key === key) return lit.set(null);
  lit.set({ key, page });
  open(page, viewHref(page, a));
}

/** Shows what changed on a comment's part since it was sent, compared with what stands now. */
export function showChange(key: string, page: string, a: PartAnchor, since: string): void {
  lit.set({ key, page });
  open(page, `${viewHref(page, a)}?since=${encodeURIComponent(since)}`);
}

/** Goes to a part of a page; on the page already shown only its hash moves, which its viewer hears. */
function open(page: string, href: string): void {
  if (bare(here()) !== page) navigate(href);
  else if (href.includes('#')) location.replace(href.slice(href.indexOf('#')));
}

const ROW = 'data-comment-row';
export const rowProps = (key: string): Record<string, string> => ({ [ROW]: key });

/** Lights a comment from its mark; answers whether its row is on screen in the conversation, brought into view. */
export function lightRow(key: string, page: string): boolean {
  const row = document.querySelector<HTMLElement>(`[${ROW}="${CSS.escape(key)}"]`);
  if (!row) return false;
  lit.set(now?.key === key ? null : { key, page });
  row.scrollIntoView({ block: 'nearest' });
  return true;
}
