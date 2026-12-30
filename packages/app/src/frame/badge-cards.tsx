/**
 * The card over a badge (VAN-5102), wherever one is drawn: the pointer rests
 * on it, or it is pressed, which is how a phone and a keyboard open it. Each
 * badge says which it is (kit/badge.tsx), and what holds the badges says
 * whose they are, in `data-badges`; without that they are the reader's own.
 */
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import type { BadgeCard } from '../../../hub/src/badges/card.ts';
import { BadgeCardBody } from '../kit/badge-card.tsx';
import { PRESSED, useRestCard } from '../kit/rest-card.ts';
import { get } from '../lib/api.ts';

const OPENS = '.bd-open';

/** The address of the card for the badge at a place on the page. */
const find = (t: Element) => {
  const el = t.closest?.<HTMLElement>('[data-badge]');
  const id = el?.dataset['badge'];
  if (!el || !id) return null;
  const whose = el.closest<HTMLElement>('[data-badges]')?.dataset['badges'];
  return { what: `/api/v1/badges/${encodeURIComponent(id)}/card${whose ? `?${whose}` : ''}`, el };
};

export function BadgeCards() {
  const { over, card, open, close } = useRestCard(find, '.bc');
  // The button that opened it, which the focus goes back to, and whether a key pressed it.
  const from = useRef<HTMLElement | null>(null);
  const keyed = useRef(false);
  useEffect(() => {
    const press = (e: MouseEvent): void => {
      const t = e.target as Element;
      if (card.current?.contains(t)) return;
      const found = find(t);
      const does = t.closest(PRESSED);
      if (!found || (does && !does.matches(OPENS))) return close();
      from.current = t.closest<HTMLElement>(OPENS);
      keyed.current = e.detail === 0;
      open(found.what, found.el);
    };
    const key = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || !card.current) return;
      e.stopPropagation();
      close();
      from.current?.focus();
    };
    document.addEventListener('click', press);
    document.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('click', press);
      document.removeEventListener('keydown', key, true);
    };
  }, [card, open, close]);
  const at = over?.what;
  const { data } = useQuery({ queryKey: ['badge-card', at], queryFn: ({ signal }) => get<{ card: BadgeCard }>(at!, signal), enabled: at !== undefined, staleTime: 60_000, retry: false });
  useEffect(() => {
    if (!data || !keyed.current) return;
    keyed.current = false;
    card.current?.focus();
  }, [data, over, card]);
  if (!over || !data) return null;
  return createPortal(
    <div className="bc" ref={card} role="dialog" aria-label={data.card.art.name} tabIndex={-1} onClick={(e) => ((e.target as Element).closest('a,button') ? close() : undefined)}>
      <BadgeCardBody card={data.card} />
    </div>,
    document.body,
  );
}
