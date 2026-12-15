/**
 * A move in the Inbox from one row to another (VANW-1179): it reads only
 * the card it opens, puts that card in the page the reader already holds,
 * and then moves the address, so the page shows the card at once and is
 * never read again whole for a move. A move that cannot read the card goes
 * to its address the plain way.
 */
import { useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { hubFetch } from '../lib/door.ts';
import { pageKey, type Fetched } from '../lib/api.ts';
import { here, navigate } from '../lib/router.ts';
import { CARD_HEADER, PAGE_HEADER } from '../../../hub/src/web/app-paths.ts';
import type { DeskCard } from '../../../hub/src/web/desk-stage-model.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';

/** Moves the Inbox to a row's address, reading only its card; a newer move stops an older one still reading. */
export function useCardMove(): (href: string) => void {
  const client = useQueryClient();
  const last = useRef<AbortController | null>(null);
  return (href) => {
    last.current?.abort();
    const ac = new AbortController();
    last.current = ac;
    const held = client.getQueryData<Fetched>(pageKey(here()));
    if (held?.kind !== 'page' || held.model.view.kind !== 'desk') return navigate(href, { replace: true });
    const view = held.model.view;
    hubFetch(href, { headers: { [PAGE_HEADER]: '1', [CARD_HEADER]: '1', accept: 'application/json' }, signal: ac.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const card = (await r.json()) as DeskCard;
        if (ac.signal.aborted) return;
        const { open: _, ...rest } = view;
        const at = new URL(href, location.href);
        const key = `${at.pathname}${at.search}`;
        const next: ViewOf<'desk'> = { ...rest, ...(card.open ? { open: card.open } : {}), stage: card.stage };
        const page: Fetched = { kind: 'page', href: key, model: { ...held.model, view: next } };
        client.setQueryData(pageKey(key), page);
        navigate(href, { replace: true });
      })
      .catch(() => {
        if (!ac.signal.aborted) navigate(href, { replace: true });
      });
  };
}
