// upstream: t3code apps/web/src/components/chat/AssistantCitationChip.tsx@dc31290b8dd3e173eb221723c46d6f9b8328d9f1
/**
 * A quote of one of Sprout's answers: a chip in the message box, with the
 * comment bound to it, and a card in the message once it is sent. Both lead
 * back to the quoted words.
 */
import { useEffect, useEffectEvent, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { isPageQuote, quoteLabel, serializeQuote, type Quote } from '../../../../hub/src/sprout/quotes.ts';
import { textDirection } from '../markdown/text-direction.ts';
import { cn } from '../ui/cn.ts';
import { PencilIcon, QuoteIcon } from '../ui/icons.tsx';
import { Popover, PopoverPopup, PopoverTrigger } from '../ui/popover.tsx';
import { QuoteCommentEditor, type QuoteCommentEditorHandle } from './comment-editor.tsx';
import { resolveQuoteCommentDismissal } from './comment-dismissal.ts';
import { openQuote, quoteAddress, useQuoteChanged } from './quote-link.ts';
import { observeQuoteCommentSource } from './quote-source.ts';
import { findQuoteSourceAnchor, type QuoteSourceAnchor } from './text-selection.ts';

/** A quote's chip, in the message box and in its one-line preview. */
const QUOTE_CHIP = 'chat-markdown-chip inline-flex max-w-full min-w-0 items-center gap-1 rounded-s border border-line bg-raise px-1.5 align-bottom text-s [&_svg]:size-3 [&_svg]:shrink-0 [&_svg]:text-muted';
const QUOTE_LABEL = 'min-w-0 max-w-[16em] truncate';

/** Opens the quote's source on a plain click; any other click is the browser's. */
function useQuoteLinkProps(quote: Quote) {
  return {
    href: quoteAddress(quote),
    'data-markdown-copy': serializeQuote(quote),
    onClick: (event: ReactMouseEvent<HTMLAnchorElement>) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      openQuote(quote);
    },
  };
}

/** The chip drawn inert, for the folded message box. */
export function QuoteChipFace({ quote }: { readonly quote: Quote }) {
  const label = quoteLabel(quote);
  return (
    <span className={QUOTE_CHIP} data-slot="context-chip" data-assistant-citation-chip="true">
      <QuoteIcon />
      <span className={QUOTE_LABEL} dir={textDirection(label)}>
        {label}
      </span>
    </span>
  );
}

const flat = (text: string) => text.replace(/\s+/g, ' ');

/** What a quote leads to, for its link's name. */
const goesTo = (quote: Quote): string => (isPageQuote(quote) ? `the quoted passage in ${quote.title}` : 'quoted answer');

/**
 * A quote in a sent message: a card that goes to its source, the comment
 * after it as text. `leading` and `trailing` say it starts or ends its
 * block, which already has room around it.
 */
export function QuoteEmbed({ quote, leading, trailing }: { readonly quote: Quote; readonly leading: boolean; readonly trailing: boolean }) {
  const { comment, ...quoted } = quote;
  const linkProps = useQuoteLinkProps(quote);
  const changed = useQuoteChanged(quote);
  const wholeAnswer = quote.prefix === '' && quote.suffix === '';
  const preview: ReactNode = wholeAnswer ? (
    flat(quote.text)
  ) : (
    <>
      {quote.prefix ? `…${flat(quote.prefix)}` : null}
      <mark className="rounded-xs bg-accent-soft px-0.5 text-ink">{flat(quote.text)}</mark>
      {quote.suffix ? `${flat(quote.suffix)}…` : null}
    </>
  );
  return (
    // One copy boundary for the card and its comment, so a copied card carries the comment once.
    <span data-markdown-copy={serializeQuote(quote)} className={cn('block', !leading && 'mt-2.5', !trailing && 'mb-2.5')}>
      {isPageQuote(quote) ? (
        <span className="mb-1 block text-xs text-muted" dir={textDirection(quote.title)}>
          {changed ? `From ${quote.title}. The passage changed since; this is what it said.` : `From ${quote.title}`}
        </span>
      ) : null}
      <a {...linkProps} data-markdown-copy={serializeQuote(quoted)} aria-label={`Go to ${goesTo(quote)}: ${quoteLabel(quoted)}`} className="block min-w-0 rounded-m bg-press px-2.5 py-1.5 text-start text-s text-muted no-underline wrap-break-word hover:bg-well focus-visible:outline-2 focus-visible:outline-accent">
        <span className="line-clamp-2" dir={textDirection(quote.text)}>
          {preview}
        </span>
      </a>
      {comment ? (
        <span className="mt-1.5 block whitespace-pre-wrap" dir={textDirection(comment)}>
          {comment}
        </span>
      ) : null}
    </span>
  );
}

export interface QuoteCommentControls {
  readonly open: boolean;
  /** The selection it was cited from, while that is still on screen. */
  readonly sourceAnchor?: QuoteSourceAnchor | undefined;
  readonly onOpenChange: (open: boolean) => void;
  /** Takes back a quote just cited: its Cancel removes it. */
  readonly onCancel?: (() => void) | undefined;
  readonly onSave: (comment: string) => boolean;
  readonly onSaveAndSend?: ((comment: string) => boolean) | undefined;
  readonly onRestoreFocus?: (() => void) | undefined;
}

/** The quote's chip in the message box: its link to the source, and the pencil that edits its comment. */
export function QuoteChip({ quote, commentEditor }: { readonly quote: Quote; readonly commentEditor?: QuoteCommentControls }) {
  const linkProps = useQuoteLinkProps(quote);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const draftRef = useRef<string | null>(null);
  const editorRef = useRef<QuoteCommentEditorHandle>(null);
  const [unavailable, setUnavailable] = useState<QuoteSourceAnchor | null>(null);
  const open = commentEditor?.open ?? false;
  const sourceAnchor = commentEditor?.sourceAnchor;
  const activeAnchor = sourceAnchor === unavailable ? undefined : sourceAnchor;
  useEffect(() => {
    if (!open) draftRef.current = null;
  }, [open]);
  const settleDraft = (reason: string): boolean => {
    const dismissal = resolveQuoteCommentDismissal({ reason, draft: draftRef.current, savedComment: quote.comment });
    if (dismissal.kind === 'commit') return commentEditor?.onSave(dismissal.comment) ?? true;
    return dismissal.kind !== 'keep-open';
  };
  // A source that goes is routine; the person may still be typing.
  const onSourceUnavailable = useEffectEvent(() => {
    if (sourceAnchor) setUnavailable(sourceAnchor);
  });
  useEffect(() => {
    if (!open || sourceAnchor === unavailable) return;
    const anchor = sourceAnchor ?? findQuoteSourceAnchor(document, quote);
    if (!anchor) return;
    return observeQuoteCommentSource({ anchor, quote, onUnavailable: onSourceUnavailable });
  }, [quote, open, sourceAnchor, unavailable]);
  const popupAnchor = activeAnchor
    ? {
        contextElement: activeAnchor.source,
        getBoundingClientRect: () => {
          const rects = activeAnchor.range.getClientRects();
          const rect = rects.item(rects.length - 1) ?? activeAnchor.range.getBoundingClientRect();
          // A code block or a table scrolls sideways inside the answer, so the quote can end in its hidden overflow.
          const bounds = activeAnchor.source.getBoundingClientRect();
          const left = Math.min(Math.max(rect.left, bounds.left), bounds.right);
          const right = Math.max(Math.min(rect.right, bounds.right), left);
          return new DOMRect(left, rect.top, right - left, rect.height);
        },
      }
    : undefined;
  const label = quoteLabel(quote);
  return (
    <span className={QUOTE_CHIP} contentEditable={false} data-slot="context-chip" data-assistant-citation-chip="true" data-markdown-copy={serializeQuote(quote)}>
      <a {...linkProps} className="inline-flex min-w-0 items-center gap-1 rounded-xs text-inherit no-underline focus-visible:outline-2 focus-visible:outline-current" aria-label={`View ${goesTo(quote)}: ${label}`}>
        <QuoteIcon />
        <span className={QUOTE_LABEL} dir={textDirection(label)}>
          {label}
        </span>
      </a>
      {commentEditor ? (
        <Popover
          open={commentEditor.open}
          onOpenChange={(next, details) => {
            if (!next && ((details.reason === 'escape-key' && editorRef.current?.confirmDiscard()) || !settleDraft(details.reason))) {
              details.cancel();
              return;
            }
            commentEditor.onOpenChange(next);
          }}
        >
          <PopoverTrigger aria-label={quote.comment ? 'Edit quote comment' : 'Add comment to quote'} data-citation-comment-trigger="true" className="-my-0.5 -me-1 inline-flex size-4 cursor-pointer items-center justify-center rounded-xs border-0 bg-transparent p-0 text-muted hover:bg-hover hover:text-ink">
            <PencilIcon />
          </PopoverTrigger>
          {commentEditor.open ? (
            <PopoverPopup
              side={activeAnchor ? 'bottom' : 'top'}
              align="end"
              anchor={popupAnchor}
              initialFocus={() => {
                const input = inputRef.current;
                if (input) {
                  input.focus({ preventScroll: true });
                  input.setSelectionRange(input.value.length, input.value.length);
                  // Moving the caret doesn't scroll a long comment to it.
                  input.scrollTop = input.scrollHeight;
                }
                return false;
              }}
              finalFocus={
                commentEditor.onRestoreFocus
                  ? () => {
                      const active = document.activeElement;
                      if (active === document.body || (active !== null && popupRef.current?.contains(active))) commentEditor.onRestoreFocus?.();
                      return false;
                    }
                  : undefined
              }
              ref={popupRef}
              aria-label="Edit quote comment"
              width="md"
              padding="compact"
              onPointerDown={(event) => event.stopPropagation()}
            >
              <QuoteCommentEditor
                key={serializeQuote(quote)}
                quote={quote}
                inputRef={inputRef}
                editorRef={editorRef}
                onDraftChange={(comment) => {
                  draftRef.current = comment;
                }}
                onSubmit={(comment) => {
                  if (!commentEditor.onSave(comment)) return false;
                  commentEditor.onOpenChange(false);
                  return true;
                }}
                {...(commentEditor.onSaveAndSend
                  ? {
                      onSubmitAndSend: (comment: string) => {
                        if (!commentEditor.onSaveAndSend?.(comment)) return false;
                        commentEditor.onOpenChange(false);
                        return true;
                      },
                    }
                  : {})}
                onCancel={() => {
                  // A comment thrown away is never saved by the close that follows.
                  draftRef.current = null;
                  if (commentEditor.onCancel) commentEditor.onCancel();
                  else commentEditor.onOpenChange(false);
                }}
              />
            </PopoverPopup>
          ) : null}
        </Popover>
      ) : null}
    </span>
  );
}
