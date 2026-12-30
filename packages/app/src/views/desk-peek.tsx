/**
 * The Inbox's peek (VANW-1179): a link on the open card opens beside the
 * queue, drawn from that page's own model, so the person keeps their place.
 * A link with a modifier, one that opens a new tab, and the card's own
 * buttons go where they always go. Escape closes it; Open goes to its page.
 */
import { lazy, Suspense, useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchPage, pageKey } from '../lib/api.ts';
import { SeenContext, useShown } from '../lib/seen.ts';
import { Icon } from '../kit/icon.tsx';
import type { View, ViewOf } from '../../../hub/src/web/views.ts';

// The page views import the Inbox, so the peek reaches them once it opens.
const PageView = lazy(() => import('./index.tsx').then((m) => ({ default: m.PageView })));

/** The hub path a link opens in the peek, or none: only the hub's own pages, never the card's acts. */
export function peekable(e: MouseEvent): string | undefined {
  if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.defaultPrevented) return undefined;
  const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>('a[href]') : null;
  if (!a || a.target === '_blank' || a.hasAttribute('download') || a.closest('.sg-verdicts,.sg-foot,.sg-said-line,[data-no-peek]')) return undefined;
  const url = new URL(a.href, location.href);
  if (url.origin !== location.origin || !url.pathname.startsWith('/w/')) return undefined;
  return `${url.pathname}${url.search}${url.hash}`;
}

/** The peek's address, kept while the card stays the same; a new card closes it. */
export function usePeek(card: string | undefined): readonly [string | undefined, (href: string | undefined) => void] {
  const [peek, setPeek] = useState<{ readonly href: string; readonly card: string | undefined } | undefined>(undefined);
  const href = peek && peek.card === card ? peek.href : undefined;
  useEffect(() => {
    if (!href) return;
    const press = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) setPeek(undefined);
    };
    document.addEventListener('keydown', press);
    return () => document.removeEventListener('keydown', press);
  }, [href]);
  return [href, (h) => setPeek(h ? { href: h, card } : undefined)];
}

/** A record without its place in its list, so its own J and K stay off. */
function withoutSteps(v: ViewOf<'record'>): ViewOf<'record'> {
  const { steps: _, ...rest } = v;
  return rest;
}

function PeekBody({ href }: { readonly href: string }) {
  const q = useQuery({ queryKey: pageKey(href), queryFn: ({ signal }) => fetchPage(href, signal), staleTime: 30_000, retry: false });
  const f = q.data;
  const seen = f?.kind === 'page' ? f.seen : undefined;
  useShown(seen);
  if (q.isPending) return <p className="none-here">Opening it.</p>;
  if (f?.kind !== 'page') return <p className="none-here">This did not load. Open it on its own page.</p>;
  // A page's own place in its list (J and K) belongs to its page; beside the queue, J and K move the queue.
  const v = f.model.view;
  const view: View = v.kind === 'record' ? withoutSteps(v) : v;
  return (
    <Suspense fallback={<p className="none-here">Opening it.</p>}>
      <SeenContext value={seen}>
        <PageView view={view} />
      </SeenContext>
    </Suspense>
  );
}

/** The words a peek's head says, and its acts before the link to its page: the Inbox's by default. */
interface PeekWords {
  readonly label?: string;
  readonly title?: string;
  readonly open?: string;
  readonly acts?: ReactNode;
}

/** What a link opens beside the page: a card's link beside the queue, or a run beside Builders. */
export function DeskPeek({ href, onClose, label = 'Opened beside the queue', title = 'Beside your queue', open = 'Open', acts }: { readonly href: string; readonly onClose: () => void } & PeekWords) {
  return (
    <aside className="ib-peek" aria-label={label}>
      <div className="peek-h">
        <span className="ib-peek-t">{title}</span>
        <span className="sp" />
        {acts}
        <a className="btn sm" href={href}>
          <Icon name="enter" size={14} />
          {open}
        </a>
        <button type="button" className="ib" aria-label="Close" onClick={onClose}>
          <Icon name="close" size={14} />
        </button>
      </div>
      <div className="peek-b" aria-live="polite">
        <PeekBody key={href} href={href} />
      </div>
    </aside>
  );
}
