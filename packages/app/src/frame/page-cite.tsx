/**
 * Ask Sprout on a passage of the page (VANW-357, VAN-5021): what a reader
 * can see, they can hand over. A selection in the page's body (an item's
 * body, its notes and comments, a record's sections, a document page)
 * shows a bar beside it; Ask Sprout opens a note under the quoted words,
 * and adding it puts the quote, with its note, in the dock's open
 * conversation as a chip. The quote is a passage anchor: the page, its
 * thing's address, the words, and a few words around them, so a chip on a
 * sent message finds the passage again after an edit, and says so when the
 * words are gone.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { isPageQuote, QUOTE_MAX_TEXT_LENGTH, serializeQuote, withQuoteComment, type PageQuote } from '../../../hub/src/sprout/quotes.ts';
import { QuoteCommentEditor } from '../chat/quote/comment-editor.tsx';
import { markQuoteChanged, useQuoteRequest } from '../chat/quote/quote-link.ts';
import { observeSelectionActions, resolveSelectionToolbarMaxWidth, resolveSelectionToolbarPosition } from '../chat/quote/selection-actions.ts';
import { captureQuoteSelection, resolveQuoteRange } from '../chat/quote/text-selection.ts';
import { Button } from '../chat/ui/button.tsx';
import { cn } from '../chat/ui/cn.ts';
import { ChatIcon } from '../chat/ui/icons.tsx';
import { LAYER, SURFACE } from '../chat/ui/layers.ts';
import { dock, type DockStore } from './dock-store.ts';
import type { PageAt } from './dock.tsx';
import { lightRange, pageRoot } from './page-acts.ts';

/** A part of the page a quote names by its own address; the page's body is the rest. */
export const CITE_SOURCE = '[data-sprout-cite]';

/** The address a passage is quoted under: its part's, else the page's thing's. */
function addressOf(source: HTMLElement, page: PageAt): string | undefined {
  return source.dataset['sproutCite'] || page.decl.things.find((t) => t.address)?.address;
}

/** The page without its hash, as a quote names it. */
const bare = (href: string): string => href.split('#', 1)[0] ?? href;

interface Held {
  readonly quote: PageQuote;
  readonly selection: DOMRect;
  readonly bounds: DOMRect;
  readonly anchorLeft: number;
}

export function PageCite({ page, from = dock }: { readonly page: PageAt | undefined; readonly from?: DockStore }) {
  const [held, setHeld] = useState<Held | null>(null);
  const [noting, setNoting] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  const at = useRef(page);
  at.current = page;

  useLayoutEffect(() => {
    const el = bar.current;
    if (!el || !held) return;
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    el.style.left = '0px';
    el.style.maxWidth = `${resolveSelectionToolbarMaxWidth({ bounds: held.bounds, viewport })}px`;
    const p = resolveSelectionToolbarPosition({ bounds: held.bounds, selection: held.selection, anchorLeft: held.anchorLeft, size: { width: el.offsetWidth, height: el.offsetHeight }, viewport });
    el.style.left = `${p.x}px`;
    el.style.top = `${p.y}px`;
  });

  useEffect(() => {
    const main = pageRoot();
    if (!main) return;
    const clear = (): void => {
      setHeld(null);
      setNoting(false);
    };
    const update = (): void => {
      const p = at.current;
      const captured = p ? captureQuoteSelection(main, window.getSelection(), CITE_SOURCE) : null;
      if (!p || !captured) return clear();
      const address = addressOf(captured.source, p);
      setHeld({
        quote: { version: 1, page: bare(p.href), title: p.title, ...(address ? { address } : {}), ...captured.selector },
        selection: captured.range.getBoundingClientRect(),
        bounds: main.getBoundingClientRect(),
        anchorLeft: captured.range.getBoundingClientRect().left,
      });
    };
    const actions = observeSelectionActions({ element: main, getActionElement: () => bar.current, restoreAfterScroll: true, immediateMultiClick: true, onSelection: update, onDismiss: clear });
    document.addEventListener('selectionchange', actions.selectionChanged);
    return () => {
      document.removeEventListener('selectionchange', actions.selectionChanged);
      actions.dispose();
    };
  }, [page?.href]);

  if (!held) return null;
  const tooLong = held.quote.text.length > QUOTE_MAX_TEXT_LENGTH;
  const done = (): void => {
    window.getSelection()?.removeAllRanges();
    setHeld(null);
    setNoting(false);
  };
  const add = (note: string): boolean => {
    from.handOver(serializeQuote(withQuoteComment(held.quote, note)));
    done();
    return true;
  };
  return createPortal(
    <div
      ref={bar}
      role="toolbar"
      aria-label="Selection actions"
      className={cn(LAYER.popup, SURFACE, 'fixed rounded-l p-1', noting ? 'w-80' : 'flex gap-0.5')}
      onPointerDown={(event) => {
        if (!(event.target instanceof HTMLTextAreaElement)) event.preventDefault();
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
          event.preventDefault();
          done();
        }
      }}
    >
      {noting ? (
        <div className="p-1">
          <QuoteCommentEditor quote={held.quote} onSubmit={add} onCancel={done} />
        </div>
      ) : (
        <Button type="button" size="sm" variant="ghost" disabled={tooLong} aria-label={tooLong ? 'Selection is too long to ask about' : 'Ask Sprout about the selection'} onClick={() => setNoting(true)}>
          <ChatIcon />
          {tooLong ? 'Shorten selection' : 'Ask Sprout'}
        </Button>
      )}
    </div>,
    document.body,
  );
}

/**
 * Shows the passage a quote's chip leads to, once its page is drawn: the
 * words light up and come into view. Words that are gone mark the quote
 * changed, and its chip says so; the page tells the reader in words.
 */
export function usePageQuoteReveal(page: PageAt | undefined, loading: boolean, say: (words: string) => void): void {
  const request = useQuoteRequest();
  const shown = useRef<string | null>(null);
  useEffect(() => {
    if (!request || !isPageQuote(request.quote) || !page || loading || shown.current === request.key) return;
    const quote = request.quote;
    if (bare(page.href) !== quote.page) return;
    const main = pageRoot();
    if (!main) return;
    shown.current = request.key;
    const part = quote.address ? [...main.querySelectorAll<HTMLElement>(CITE_SOURCE)].find((e) => e.dataset['sproutCite'] === quote.address) : undefined;
    const range = resolveQuoteRange(part ?? main, quote) ?? (part ? resolveQuoteRange(main, quote) : null);
    if (range) {
      lightRange(range);
      return;
    }
    markQuoteChanged(quote);
    say('The quoted passage changed since. Its chip shows what it said.');
  }, [request, page, loading, say]);
}
