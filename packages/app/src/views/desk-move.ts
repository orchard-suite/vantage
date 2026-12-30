/**
 * Moving between the Inbox's cards (VANW-1179, VANW-6978). A move reads
 * only the card it opens, puts it in the page the reader already holds,
 * and then moves the address, so the page shows the card at once and is
 * never read again whole for a move; one that cannot read the card goes to
 * its address the plain way. The card after the open one is read while the
 * reader reads this one, so an answer opens it with no wait: the page then
 * reads itself again behind it, once.
 */
import { useRef } from 'react';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { hubFetch } from '../lib/door.ts';
import { printOf } from '../lib/gone.ts';
import { pageKey, type Fetched } from '../lib/api.ts';
import { here, navigate } from '../lib/router.ts';
import { seenIn } from '../lib/seen.ts';
import { CARD_HEADER, PAGE_HEADER } from '../../../hub/src/web/app-paths.ts';
import { lineId, type Line } from '../../../hub/src/desk/stack.ts';
import type { DeskRow } from '../../../hub/src/desk/queue.ts';
import type { DeskCard } from '../../../hub/src/web/desk-stage-model.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';

/** How long a card read ahead is shown with no newer read under way. */
const CARD_MS = 30_000;

/** A card, and where in the feed it was read. */
type ReadCard = DeskCard & { readonly seen?: number };

async function readCard(href: string, signal: AbortSignal): Promise<ReadCard> {
  const r = await hubFetch(href, { headers: { [PAGE_HEADER]: '1', [CARD_HEADER]: '1', accept: 'application/json' }, signal });
  if (!r.ok) throw new Error(String(r.status));
  const seen = seenIn(r.headers);
  return { ...((await r.json()) as DeskCard), ...(seen !== undefined ? { seen } : {}) };
}

/** Puts a card in the page the reader holds, at the address that opens it. */
function turnTo(client: QueryClient, href: string, card: ReadCard): void {
  const held = client.getQueryData<Fetched>(pageKey(here()));
  if (held?.kind !== 'page' || held.model.view.kind !== 'desk') return;
  const { open: _, ...rest } = held.model.view;
  const at = new URL(href, location.href);
  const key = `${at.pathname}${at.search}`;
  const view: ViewOf<'desk'> = { ...rest, ...(card.open ? { open: card.open } : {}), stage: card.stage };
  const { card: _was, ...on } = held;
  const page: Fetched = { ...on, href: key, model: { ...held.model, view }, ...(card.seen !== undefined ? { card: card.seen } : {}) };
  client.setQueryData(pageKey(key), page);
}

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
    readCard(href, ac.signal)
      .then((card) => {
        if (ac.signal.aborted) return;
        turnTo(client, href, card);
        navigate(href, { replace: true });
      })
      .catch(() => {
        if (!ac.signal.aborted) navigate(href, { replace: true });
      });
  };
}

/**
 * Moves the Inbox past an answered card to the line at `href`, with no
 * read: the page draws that line's card from what it read ahead. The caller
 * then reads the page again.
 */
export function useCardPass(): (href: string, open: string | undefined) => void {
  const client = useQueryClient();
  return (href, open) => {
    turnTo(client, href, { ...(open ? { open } : {}), stage: { empty: true, gone: false } });
    navigate(href, { replace: true });
  };
}

const rowsIn = (l: Line): readonly DeskRow[] => (l.stack ? l.stack.rows : [l.row]);

/** A line's card, read ahead of the reader or as it opens; read again when what the line asks changed. None is read for no line. */
export function useCardAhead(line: Line | undefined, hrefOf: (open: string) => string): ReadCard | undefined {
  const href = line ? hrefOf(lineId(line)) : '';
  return useQuery({ queryKey: ['desk-card', href, line ? rowsIn(line).map(printOf).join() : ''], queryFn: ({ signal }) => readCard(href, signal), enabled: line !== undefined, staleTime: CARD_MS, retry: false }).data;
}

/**
 * The line that opens once the card on `own` is answered: the first one
 * left after it as the page lists them, or the last one before it.
 * `rows` is the list with the answered rows still in it, which keeps the
 * card's place, and `left` the lines without them.
 */
export function nextLine(rows: readonly DeskRow[], left: readonly Line[], own: ReadonlySet<string>): Line | undefined {
  const others = left.filter((l) => !rowsIn(l).every((r) => own.has(r.id)));
  const from = rows.findIndex((r) => own.has(r.id));
  return others.find((l) => rows.findIndex((r) => rowsIn(l).some((x) => x.id === r.id)) > from) ?? others.at(-1);
}

/** A line's place among the rows listed, counted as asks: a stack takes one for each item. */
export function placeOf(rows: readonly DeskRow[], line: Line): { readonly at: number; readonly to: number; readonly of: number } {
  const own = rowsIn(line);
  const at = Math.max(1, rows.findIndex((r) => r.id === own[0]!.id) + 1);
  return { at, to: at + own.length - 1, of: rows.length };
}
