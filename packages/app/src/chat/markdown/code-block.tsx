// upstream: t3code markdown.code@67bcb9f534a8b47e70216b15a085c615296f94b3
/**
 * A block of code in an answer: a frame that names the language or the
 * file, a button that wraps long lines, a button that copies the code, and
 * the code itself in color. A block still streaming in keeps each finished
 * line as it was; a finished block's colored HTML is kept for the next time
 * the same code is drawn.
 */
import { toHtml } from 'hast-util-to-html';
import { use, useEffect, useMemo, useRef, useState, type ElementType, type HTMLAttributes, type ReactNode } from 'react';
import { useCopy } from '../lib/use-copy.ts';
import { Button } from '../ui/button.tsx';
import { cn } from '../ui/cn.ts';
import { CheckIcon, CopyIcon, WrapTextIcon } from '../ui/icons.tsx';
import { SharedTooltipTrigger } from '../ui/shared-tooltip.tsx';
import { showAnchoredCopyErrorToast } from '../ui/toast-helpers.ts';
import { reportMarkdownActionFailure } from './action-failure.ts';
import { createHighlightCacheKey, estimateHighlightedSize, extractFenceLanguage } from './code-block.logic.ts';
import { HighlightedCodeLines } from './highlighted-code-lines.tsx';
import { createIncrementalHighlightedDocument, highlightCodeToHast } from './incremental-highlighting.ts';
import { LRUCache } from './lru-cache.ts';
import { CODE_THEME, getSyntaxHighlighterPromise, grammarOf } from './syntax-highlighting.ts';

const MAX_HIGHLIGHT_CACHE_ENTRIES = 500;
const MAX_HIGHLIGHT_CACHE_MEMORY_BYTES = 50 * 1024 * 1024;
/** How long the copy button shows its check. */
const COPIED_MS = 1200;

const highlightedCodeCache = new LRUCache<string>(MAX_HIGHLIGHT_CACHE_ENTRIES, MAX_HIGHLIGHT_CACHE_MEMORY_BYTES);

/** A header is the frame's own words, so a search of the conversation skips it. */
const THREAD_FIND_IGNORE_PROPS: HTMLAttributes<HTMLDivElement> & { 'data-thread-find-ignore': string } = { 'data-thread-find-ignore': '' };

export function MarkdownCodeBlockFrame({
  as: Wrapper = 'div',
  language,
  fenceTitle,
  wrapped = true,
  title,
  actions,
  headerProps,
  children,
}: {
  readonly as?: ElementType;
  readonly language: string;
  readonly fenceTitle: string | null;
  readonly wrapped?: boolean;
  readonly title?: ReactNode;
  readonly actions?: ReactNode;
  readonly headerProps?: HTMLAttributes<HTMLDivElement>;
  readonly children: ReactNode;
}) {
  return (
    <Wrapper dir="ltr" className="chat-markdown-codeblock my-[0.65rem] overflow-hidden rounded-m border border-line bg-sunken text-start leading-snug" data-language={language} data-wrap={wrapped ? 'true' : 'false'}>
      <div {...headerProps} className={cn('chat-markdown-codeblock-header flex select-none items-center justify-between gap-2 pt-1.5 pr-1.5 pb-0 pl-3', headerProps?.className)}>
        {title ?? (
          <span className="inline-flex min-w-0 items-center gap-1.5 font-mono text-muted text-xs">
            <span className="truncate">{fenceTitle ?? language}</span>
          </span>
        )}
        {actions}
      </div>
      {children}
    </Wrapper>
  );
}

export function MarkdownCodeBlock({
  code,
  language,
  fenceTitle,
  canWrap = true,
  diagram = false,
  viewToggle,
  children,
}: {
  readonly code: string;
  readonly language: string;
  readonly fenceTitle: string | null;
  readonly canWrap?: boolean;
  /** The frame holds a drawing, not code: no border, no name, only its buttons. */
  readonly diagram?: boolean;
  /** A button that changes what the frame shows, such as a fence's source or its drawn view. */
  readonly viewToggle?: ReactNode;
  readonly children: ReactNode;
}) {
  const copyRef = useRef<HTMLButtonElement>(null);
  const { copy, copied } = useCopy((cause) => {
    reportMarkdownActionFailure({ operation: 'copy-code-block', language, ...(fenceTitle ? { fenceTitle } : {}) }, cause);
    showAnchoredCopyErrorToast(copyRef, cause);
  }, COPIED_MS);
  // Lines wrap until the person says otherwise, block by block.
  const [wrapped, setWrapped] = useState(true);
  const wrapLabel = wrapped ? 'Disable line wrap' : 'Wrap lines';
  const copyLabel = copied ? 'Copied' : 'Copy code';

  // The fence's closing line break is the fence's, not the code's.
  const handleCopy = () => copy(code.endsWith('\n') ? code.slice(0, -1) : code);

  const copyButton = (
    <SharedTooltipTrigger label={copyLabel} render={<Button type="button" variant="ghost-muted" size="icon-xs" onClick={handleCopy} aria-label={copyLabel} ref={copyRef} />}>
      {copied ? <CheckIcon className="size-3" /> : <CopyIcon className="size-3" />}
    </SharedTooltipTrigger>
  );

  if (diagram) {
    return (
      <div className="my-[0.65rem] border border-transparent" data-language={language}>
        <div className="flex select-none items-center justify-end gap-0.5 pt-1.5 pr-1.5" data-thread-find-ignore="">
          {viewToggle}
          {copyButton}
        </div>
        {children}
      </div>
    );
  }

  return (
    <MarkdownCodeBlockFrame
      language={language}
      fenceTitle={fenceTitle}
      wrapped={canWrap && wrapped}
      headerProps={THREAD_FIND_IGNORE_PROPS}
      actions={
        <span className="flex items-center gap-0.5" role="toolbar" aria-label="Code block actions">
          {canWrap ? (
            <SharedTooltipTrigger label={wrapLabel} render={<Button type="button" variant={wrapped ? 'secondary' : 'ghost-muted'} size="icon-xs" aria-pressed={wrapped} onClick={() => setWrapped(!wrapped)} aria-label={wrapLabel} />}>
              <WrapTextIcon className="size-3" />
            </SharedTooltipTrigger>
          ) : null}
          {viewToggle}
          {copyButton}
        </span>
      }
    >
      {children}
    </MarkdownCodeBlockFrame>
  );
}

interface SuspenseShikiCodeBlockProps {
  readonly className: string | undefined;
  readonly code: string;
  readonly isStreaming: boolean;
}

/** The code in color. It suspends while the language's grammar loads, so the plain code is the Suspense fallback. */
export function SuspenseShikiCodeBlock({ className, code, isStreaming }: SuspenseShikiCodeBlockProps) {
  const [hasStreamed, setHasStreamed] = useState(isStreaming);
  if (isStreaming && !hasStreamed) setHasStreamed(true);
  const language = extractFenceLanguage(className);
  const cacheKey = createHighlightCacheKey(code, language, CODE_THEME);
  // Once lines are mounted individually, keep that renderer when streaming
  // finishes so switching to cached HTML cannot clear an existing selection.
  const cachedHighlightedHtml = !isStreaming && !hasStreamed ? highlightedCodeCache.get(cacheKey) : null;

  if (cachedHighlightedHtml != null) {
    return <div className="chat-markdown-shiki" dangerouslySetInnerHTML={{ __html: cachedHighlightedHtml }} />;
  }

  return <UncachedShikiCodeBlock code={code} language={language} cacheKey={cacheKey} isStreaming={isStreaming} preserveLines={isStreaming || hasStreamed} />;
}

interface UncachedShikiCodeBlockProps {
  readonly code: string;
  readonly language: string;
  readonly cacheKey: string;
  readonly isStreaming: boolean;
  readonly preserveLines: boolean;
}

function UncachedShikiCodeBlock({ code, language, cacheKey, isStreaming, preserveLines }: UncachedShikiCodeBlockProps) {
  const highlighter = use(getSyntaxHighlighterPromise(language));
  const loaded = grammarOf(highlighter, language);
  // One document for the block's life: it holds the lines already colored.
  const incrementalHighlight = useMemo(() => (preserveLines ? createIncrementalHighlightedDocument(highlighter, loaded) : null), [highlighter, loaded, preserveLines]);
  // The lines a document keeps are let go when it is replaced or the block leaves.
  useEffect(() => () => incrementalHighlight?.dispose(), [incrementalHighlight]);

  const highlighted = (() => {
    const result = (() => {
      try {
        if (incrementalHighlight) return incrementalHighlight(code);
        return preserveLines ? highlightCodeToHast(highlighter, code, loaded) : highlighter.codeToHtml(code, { lang: loaded, theme: CODE_THEME });
      } catch (error) {
        console.warn(`Code highlighting failed for language "${language}", falling back to plain text.`, error instanceof Error ? error.message : error);
        return preserveLines ? highlightCodeToHast(highlighter, code, 'text') : highlighter.codeToHtml(code, { lang: 'text', theme: CODE_THEME });
      }
    })();
    // A finished block is cached for the next mount; a streaming one is still changing.
    if (!isStreaming) {
      const highlightedHtml = typeof result === 'string' ? result : toHtml(result);
      highlightedCodeCache.set(cacheKey, highlightedHtml, estimateHighlightedSize(highlightedHtml, cacheKey));
    }
    return result;
  })();

  return typeof highlighted === 'string' ? (
    <div className="chat-markdown-shiki" dangerouslySetInnerHTML={{ __html: highlighted }} />
  ) : (
    <div className="chat-markdown-shiki">
      <HighlightedCodeLines root={highlighted} />
    </div>
  );
}
