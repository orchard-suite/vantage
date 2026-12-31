/**
 * Ask Sprout or Comment on a passage of the page (VANW-357, VAN-5021,
 * VAN-5068): what a reader can see, they can hand over, or say what is
 * wrong with it. Comment (or the C key) opens a card under the words and
 * keeps the comment in the reader's own layer on the page, to send with the
 * rest at once (comments/). A selection in the page's body (an item's
 * body, its notes and comments, a record's sections, a document page)
 * shows a bar beside it; Ask Sprout opens a note under the quoted words,
 * and adding it puts the quote, with its note, as a chip in the person's one
 * conversation on the page's thing (VAN-5021 point 7), or in the dock's open
 * one where the page is no single thing. The quote is a passage anchor: the page, its
 * thing's address, the words, and a few words around them, so a chip on a
 * sent message finds the passage again after an edit, and says so when the
 * words are gone.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { lightRange, pageRoot } from '@orchard-suite/ui/sprout';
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
import { CommentCard } from './comments/comment-card.tsx';
import type { Everyone } from './comments/comment-card.tsx';
import { SHARED_BODY, shown, type SharedOn } from './comments/shared.ts';
import { newCommentId, useComments } from './comments/model.ts';
import { Icon } from '../kit/icon.tsx';
import type { PageAt } from './dock.tsx';


/** A part of the page a quote names by its own address; the page's body is the rest. */
export const CITE_SOURCE = '[data-sprout-cite]';

/** The address a passage is quoted under: its part's, else the page's thing's. */
function addressOf(source: HTMLElement, page: PageAt): string | undefined {
  return source.dataset['sproutCite'] || page.decl.things.find((t) => t.address)?.address;
}

/** The thing a page is about, which Sprout is asked on: the page's own, or the card open on it; none for a page of many things. */
const thingOf = (page: PageAt | undefined): string | undefined => (page?.decl.things[0]?.address ?? page?.decl.things.find((t) => t.kind === 'open card')?.address);

/** The page without its hash, as a quote names it. */
const bare = (href: string): string => href.split('#', 1)[0] ?? href;

interface Held {
  readonly quote: PageQuote;
  readonly selection: DOMRect;
  readonly bounds: DOMRect;
  readonly anchorLeft: number;
  /** The words as everyone's comments keep them, by the page's body alone; none outside it. */
  readonly shared?: Pick<Everyone, 'part'> | undefined;
}

export function PageCite({ page, on, from = dock }: { readonly page: PageAt | undefined; /** The document or record whose readers may comment for each other here. */ readonly on?: SharedOn | undefined; readonly from?: DockStore }) {
  const [held, setHeld] = useState<Held | null>(null);
  const [noting, setNoting] = useState<'ask' | 'comment' | false>(false);
  const comments = useComments();
  // An open comment card stays until it is saved or cancelled: a scroll, the picker taking focus, or a phone's keyboard never throws its words away.
  const pinned = useRef(false);
  pinned.current = noting === 'comment';
  const bar = useRef<HTMLDivElement>(null);
  const note = useRef<HTMLTextAreaElement>(null);
  // Ask Sprout's note takes focus as it opens, so typing goes into it.
  useEffect(() => {
    if (noting === 'ask') note.current?.focus();
  }, [noting]);
  const at = useRef(page);
  at.current = page;
  const shares = useRef(on);
  shares.current = on;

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
      if (pinned.current) return;
      setHeld(null);
      setNoting(false);
    };
    const update = (): void => {
      if (pinned.current) return;
      const p = at.current;
      // A finished sprint's review takes comments of its own, which its own button sends.
      const own = window.getSelection()?.anchorNode?.parentElement?.closest('[data-own-comments]');
      const captured = p && !own ? captureQuoteSelection(main, window.getSelection(), CITE_SOURCE) : null;
      if (!p || !captured) return clear();
      const address = addressOf(captured.source, p);
      const words = shares.current && captureQuoteSelection(main, window.getSelection(), SHARED_BODY)?.selector;
      const view = shares.current?.kind === 'document' ? shown.get().view : undefined;
      setHeld({
        quote: { version: 1, page: bare(p.href), title: p.title, ...(address ? { address } : {}), ...captured.selector },
        selection: captured.range.getBoundingClientRect(),
        bounds: main.getBoundingClientRect(),
        anchorLeft: captured.range.getBoundingClientRect().left,
        ...(words ? { shared: { part: { ...(view ? { view } : {}), anchor: { kind: 'passage', text: words.text, start: words.start, end: words.end, prefix: words.prefix, suffix: words.suffix } } } } : {}),
      });
    };
    const actions = observeSelectionActions({ element: main, getActionElement: () => bar.current, restoreAfterScroll: true, immediateMultiClick: true, onSelection: update, onDismiss: clear });
    document.addEventListener('selectionchange', actions.selectionChanged);
    return () => {
      document.removeEventListener('selectionchange', actions.selectionChanged);
      actions.dispose();
    };
  }, [page?.href]);

  // C comments on the words held, ahead of the app's own C.
  useEffect(() => {
    if (!held || noting) return;
    const key = (e: KeyboardEvent): void => {
      if (e.key !== 'c' || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || held.quote.text.length > QUOTE_MAX_TEXT_LENGTH) return;
      const t = e.target;
      if (t instanceof HTMLElement && (t.isContentEditable || /^(input|textarea|select)$/i.test(t.tagName))) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setNoting('comment');
    };
    document.addEventListener('keydown', key, { capture: true });
    return () => document.removeEventListener('keydown', key, { capture: true });
  }, [held, noting]);

  if (!held) return null;
  const tooLong = held.quote.text.length > QUOTE_MAX_TEXT_LENGTH;
  const done = (): void => {
    pinned.current = false;
    window.getSelection()?.removeAllRanges();
    setHeld(null);
    setNoting(false);
  };
  const add = (note: string): boolean => {
    from.ask(thingOf(page), serializeQuote(withQuoteComment(held.quote, note)));
    done();
    return true;
  };
  const q = held.quote;
  const keep = (body: string, pictures: Parameters<typeof comments.save>[1]['pictures']): void => {
    void comments.save(newCommentId(), { page: q.page, title: q.title, ...(q.address ? { address: q.address } : {}), anchor: { kind: 'passage', text: q.text, start: q.start, end: q.end, prefix: q.prefix, suffix: q.suffix }, body, pictures });
    done();
  };
  return createPortal(
    <div
      ref={bar}
      role="toolbar"
      aria-label="Selection actions"
      className={cn(LAYER.popup, SURFACE, 'fixed rounded-l p-1', noting === 'comment' ? 'w-96 max-w-[calc(100vw-16px)]' : noting ? 'w-80' : 'flex gap-0.5')}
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
      {noting === 'ask' ? (
        <div className="p-1">
          <QuoteCommentEditor quote={held.quote} inputRef={note} onSubmit={add} onCancel={done} />
        </div>
      ) : noting === 'comment' ? (
        <CommentCard quote={q.text} everyone={on && held.shared ? { on, ...held.shared, posted: done } : undefined} onSave={(w) => keep(w.body, w.pictures)} onCancel={done} />
      ) : (
        <>
          <Button type="button" size="sm" variant="ghost" disabled={tooLong} aria-label={tooLong ? 'Selection is too long to ask about' : 'Ask Sprout about the selection'} onClick={() => setNoting('ask')}>
            <ChatIcon />
            {tooLong ? 'Shorten selection' : 'Ask Sprout'}
          </Button>
          {tooLong ? null : (
            <Button type="button" size="sm" variant="ghost" aria-label="Comment on the selection, C" title="Comment  C" onClick={() => setNoting('comment')}>
              <Icon name="pen" size={14} />
              Comment
            </Button>
          )}
        </>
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
