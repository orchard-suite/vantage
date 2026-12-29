/**
 * What the reader was not told yet about their badges (VAN-5102), held once
 * for the page: the card in the corner reads it, and so does the dot on
 * their own face, which stays until they look at their page.
 */
import type { BadgeNews } from '../../../hub/src/badges/news.ts';
import { onLooked } from '../kit/badge-parts.tsx';
import { get } from '../lib/api.ts';

let news: BadgeNews | undefined;
const heard = new Set<() => void>();
const set = (next: BadgeNews | undefined): void => {
  news = next;
  for (const h of heard) h();
};

export const badgeNews = {
  listen: (h: () => void): (() => void) => {
    heard.add(h);
    return () => heard.delete(h);
  },
  now: (): BadgeNews | undefined => news,
  /** The dot on their face: something waits on their page, and they did not say never. */
  unseen: (): boolean => news !== undefined && news.unseen && news.show !== 'never',
  /** Reads it again; one that does not reach the hub is read with the next badge, or the next page load. */
  read: (): void =>
    void get<{ news?: BadgeNews }>('/api/v1/badges/news').then(
      (r) => set(r.news),
      () => undefined,
    ),
};

if (typeof addEventListener !== 'undefined') onLooked(() => news && set({ ...news, unseen: false }));
