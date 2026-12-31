// upstream: t3code markdown.render@04b3b6b2b9f200239a4b6a443add5031b71d4613
/**
 * An answer as formatted text. Its Markdown is read once per block and
 * kept, so a block that is finished is never read again while the rest
 * streams in: only the last block changes. Most of an answer is plain HTML
 * the browser builds on its own; a link, a code block, a table, a picture,
 * a formula, an alert, and a section that folds are the parts React draws, because each one does
 * something.
 * A fence of Markdown can show its source or how that source reads.
 * A copy of a selection puts its Markdown on the clipboard.
 */
import type { Element as HastElement } from 'hast';
import type { Components } from 'hast-util-to-jsx-runtime';
import { createContext, memo, Suspense, use, useEffect, useMemo, useState, type ClipboardEvent, type ComponentProps, type DragEvent, type JSX, type ReactNode } from 'react';
import { COMPOSER_MENTION_DRAG_TYPE, composerMentionFromHref } from '../composer/mention-drag.ts';
import { Button } from '../ui/button.tsx';
import { cn } from '../ui/cn.ts';
import { CodeIcon, ErrorIcon, EyeIcon, FlagIcon, InfoIcon, LightbulbIcon, WarningIcon } from '../ui/icons.tsx';
import { RenderErrorBoundary } from '../ui/render-error-boundary.tsx';
import { SharedTooltipTrigger } from '../ui/shared-tooltip.tsx';
import { chatMarkdownClipboardPayload } from './clipboard.ts';
import { MarkdownDetails } from './details.tsx';
import { extractCodeBlock, extractFenceLanguage, extractFenceTitle, extractPreCodeMeta } from './code-block.logic.ts';
import { MarkdownCodeBlock, SuspenseShikiCodeBlock } from './code-block.tsx';
import { COMMENT_LINK } from '../../../../hub/src/page-comments/contract.ts';
import { SourceNumber } from '../timeline/source-number.tsx';
import { CITE_LINK } from '../timeline/sources.ts';
import { CommentCite } from '../../frame/comments/sent-message.tsx';
import { MarkdownConversationLink } from './conversation-link.tsx';
import { markdownLinkTarget } from './external-link.logic.ts';
import { ownMark } from '../../kit/link-marks.ts';
import { MarkedWords } from '../../kit/web-link.tsx';
import { handleMarkdownFragmentClick } from './fragments.ts';
import { maskMarkdownFrontmatter } from './frontmatter.ts';
import { hastHasText, hastPlainTextDeep } from './hast.logic.ts';
import { renderHastWithIslands, withProperties, type MarkdownIslandOptions } from './islands.ts';
import type { MarkdownHastOptions } from './markdown-hast.ts';
import { isInlineMediaAddress } from './media.logic.ts';
import { MarkdownMath } from './math.tsx';
import { ChatMarkdownStreamingContext, MarkdownLinkContext, MarkdownMedia } from './media.tsx';
import { MarkdownMermaidCodeBlock } from './mermaid-code-block.tsx';
import { ExpandedImageDialog } from '../media/expanded-image-dialog.tsx';
import { ImageExpandContext, type ExpandedImagePreview } from '../media/expanded-image.ts';
import { PROMPT_LANGUAGE, promptHtml, promptOf } from '../../../../render/src/doc-prompt.ts';
import { usePromptsHere } from '../../frame/prompts-context.ts';
import { createMarkdownRenderer } from './renderer.ts';
import { splitMarkdownBlocks } from './stream-blocks.ts';
import { CODE_THEME } from './syntax-highlighting.ts';
import { MarkdownTable } from './table.tsx';

export interface ChatMarkdownProps {
  readonly text: string;
  /** The text is still being written. */
  readonly isStreaming?: boolean;
  /** Identifies a streaming reply across remounts, so text already shown does not fade in again. */
  readonly streamingId?: string | undefined;
  /** A line break inside a paragraph breaks the line, as a person's own message reads. */
  readonly lineBreaks?: boolean;
  /** A fence of Markdown gets a button that shows how its source reads. */
  readonly previewMarkdownFences?: boolean;
  readonly className?: string;
}

type Props<Tag extends keyof JSX.IntrinsicElements> = ComponentProps<Tag> & { node?: HastElement | undefined };

/** The replies that have been shown streaming, by `streamingId`. */
const shownStreamingIds = new Set<string>();

const ChatMarkdownFencePreviewContext = createContext(false);

const ALERT_PRESENTATIONS: Record<string, { label: string; Icon: typeof InfoIcon; borderClassName: string; titleClassName: string }> = {
  note: { label: 'Note', Icon: InfoIcon, borderClassName: 'border-accent', titleClassName: 'text-accent-ink' },
  tip: { label: 'Tip', Icon: LightbulbIcon, borderClassName: 'border-ok-line', titleClassName: 'text-ok-ink' },
  important: { label: 'Important', Icon: FlagIcon, borderClassName: 'border-accent', titleClassName: 'text-accent-ink' },
  warning: { label: 'Warning', Icon: WarningIcon, borderClassName: 'border-warn-line', titleClassName: 'text-warn-ink' },
  caution: { label: 'Caution', Icon: ErrorIcon, borderClassName: 'border-bad-line', titleClassName: 'text-bad-ink' },
};

/** How wide the widest number of a numbered list is, when it is wider than one digit. */
function orderedListGutterStyle(itemValues: ReadonlyArray<unknown>, start: unknown): { '--list-gutter': string } | undefined {
  const parsedStart = Number.parseInt(String(start ?? 1), 10);
  let number = Number.isNaN(parsedStart) ? 1 : parsedStart;
  let markerWidth = String(number).length;
  for (const value of itemValues) {
    const written = Number.parseInt(String(value ?? ''), 10);
    if (!Number.isNaN(written)) number = written;
    markerWidth = Math.max(markerWidth, String(number).length);
    number += 1;
  }
  if (markerWidth <= 1) return undefined;
  return { '--list-gutter': `${markerWidth + 2}ch` };
}

const listItemValues = (list: HastElement | undefined): unknown[] => (list?.children ?? []).flatMap((child) => (child.type === 'element' && child.tagName === 'li' ? [child.properties.value] : []));

// Relative addresses, and absolute ones with a protocol a click may follow. A picture may also carry itself in its address.
const SAFE_PROTOCOL = /^(?:https?|ircs?|mailto|xmpp)$/i;
function safeUrl(value: string, key: string, node: HastElement): string {
  if (key === 'src' && node.tagName === 'img' && isInlineMediaAddress(value)) return value;
  const colon = value.indexOf(':');
  const before = (character: string) => {
    const at = value.indexOf(character);
    return at !== -1 && colon > at;
  };
  return colon === -1 || before('/') || before('?') || before('#') || SAFE_PROTOCOL.test(value.slice(0, colon)) ? value : '';
}

const hubOrigin = (): string => (typeof location === 'undefined' ? '' : location.origin);

/** A link to a hub thing, dragged, carries its mention, so dropped on the message box it lands as a chip. */
function carryMention(event: DragEvent<HTMLAnchorElement>, href: string): void {
  const mention = composerMentionFromHref(href);
  if (mention !== null) event.dataTransfer.setData(COMPOSER_MENTION_DRAG_TYPE, mention);
}

function MarkdownAnchor({ node, href, children, title: _title, ...props }: Props<'a'>) {
  const isStreaming = use(ChatMarkdownStreamingContext);
  const cited = COMMENT_LINK.exec(href ?? '');
  if (cited) return <CommentCite batch={cited[1]!} n={Number(cited[2])} />;
  const rests = CITE_LINK.exec(href ?? '');
  if (rests) return <SourceNumber mark={Number(rests[1])}>{children}</SourceNumber>;
  const origin = hubOrigin();
  const target = markdownLinkTarget(href, origin);
  switch (target.kind) {
    case 'none':
      return <span>{children}</span>;
    case 'conversation': {
      const written = hastPlainTextDeep(node);
      // An address written bare is its own text, which is no label.
      const label = written && markdownLinkTarget(written, origin).kind !== 'conversation' ? written : null;
      return <MarkdownConversationLink id={target.id} href={target.href} label={label} />;
    }
    case 'fragment':
      return (
        <a {...props} href={target.href} onClick={(event) => handleMarkdownFragmentClick(event, target.href)}>
          {children}
        </a>
      );
    case 'page':
      // No target: the app moves to one of its own pages in place.
      return (
        <a {...props} href={target.href} className={cn('lm', props.className)} onDragStart={(event) => carryMention(event, target.href)}>
          <MarkdownLinkContext value>{hastHasText(node) ? <MarkedWords place={{ kind: 'own', href: target.href, mark: ownMark(target.href) }}>{children}</MarkedWords> : children}</MarkdownLinkContext>
        </a>
      );
    case 'outside': {
      const hasText = hastHasText(node);
      const place = target.host === null || !hasText ? null : ({ kind: 'away', href: target.href, host: target.host } as const);
      return (
        <a {...props} href={target.href} className={place ? cn('lm', props.className) : props.className} target="_blank" rel="noopener noreferrer" data-away={place?.host} data-markdown-image-link={!hasText || undefined}>
          <MarkdownLinkContext value>
            {place ? (
              <MarkedWords place={place} pending={isStreaming}>
                {children}
              </MarkedWords>
            ) : (
              children
            )}
          </MarkdownLinkContext>
        </a>
      );
    }
  }
}

function MarkdownImage({ node, src, alt, title }: Props<'img'>) {
  return <MarkdownMedia src={typeof src === 'string' ? src : ''} alt={alt ?? ''} title={title} standalone={node?.properties.dataStandalone === true} origin={hubOrigin()} />;
}

/** A formula is a span that carries its TeX; every other span is as it is written. */
function MarkdownSpan({ node, children, ...props }: Props<'span'>) {
  const kind = node?.properties.dataMarkdownMath;
  if (kind !== 'inline' && kind !== 'display') return <span {...props}>{children}</span>;
  const tex = node?.children[0];
  return <MarkdownMath {...props} tex={tex?.type === 'text' ? tex.value : ''} display={kind === 'display'} />;
}

function MarkdownBlockquote({ node: _node, children, ...props }: Props<'blockquote'>) {
  const alertKind = String((props as Record<string, unknown>)['data-alert'] ?? '');
  const alert = ALERT_PRESENTATIONS[alertKind];
  if (!alert) return <blockquote {...props}>{children}</blockquote>;
  return (
    <div role="note" data-markdown-alert={alertKind} dir={props.dir} className={cn('my-1 border-s-2 ps-3', alert.borderClassName)}>
      <p data-thread-find-ignore="true" data-markdown-alert-label="" className={cn('flex items-center gap-1.5 font-medium', alert.titleClassName)}>
        <alert.Icon className="size-3.5 shrink-0" />
        {alert.label}
      </p>
      {children}
    </div>
  );
}

/** A numbered list inside a part React draws gets the room its numbers need, as one outside does. */
function MarkdownOrderedList({ node, children, style, ...props }: Props<'ol'>) {
  const gutter = orderedListGutterStyle(listItemValues(node), node?.properties.start);
  return (
    <ol {...props} style={{ ...style, ...gutter }}>
      {children}
    </ol>
  );
}

function MarkdownDetailsIsland({ children, open, dir }: Props<'details'>) {
  return (
    <MarkdownDetails open={open} dir={dir}>
      {children}
    </MarkdownDetails>
  );
}

function MarkdownTableIsland({ node: _node, ...props }: Props<'table'>) {
  return <MarkdownTable {...props} />;
}

function MarkdownPre({ node, children, ...props }: Props<'pre'>) {
  const isStreaming = use(ChatMarkdownStreamingContext);
  const previewMarkdownFences = use(ChatMarkdownFencePreviewContext);
  const expand = use(ImageExpandContext);
  const promptsHere = usePromptsHere();
  const codeBlock = extractCodeBlock(children);
  if (!codeBlock) return <pre {...props}>{children}</pre>;

  const language = extractFenceLanguage(codeBlock.className);
  const meta = extractPreCodeMeta(node);
  // A prompt for Sprout is the block a page draws, and gets its buttons once it is all there.
  const prompt = promptsHere && language === PROMPT_LANGUAGE ? promptOf(`${PROMPT_LANGUAGE} ${meta ?? ''}`, codeBlock.code) : undefined;
  if (prompt) return <div data-prompt-writing={isStreaming ? '' : undefined} dangerouslySetInnerHTML={{ __html: promptHtml(prompt) }} />;
  const fenceTitle = extractFenceTitle(meta);
  const highlightedCode = (
    <RenderErrorBoundary resetKeys={[codeBlock.code, language, CODE_THEME, isStreaming]} fallback={<pre {...props}>{children}</pre>}>
      <Suspense
        fallback={
          <pre {...props} className="invisible" aria-hidden>
            {children}
          </pre>
        }
      >
        <SuspenseShikiCodeBlock className={codeBlock.className} code={codeBlock.code} isStreaming={isStreaming} />
      </Suspense>
    </RenderErrorBoundary>
  );
  if (previewMarkdownFences && /^(?:markdown|md)$/i.test(language)) {
    return (
      <PreviewableMarkdownFence code={codeBlock.code} language={language} fenceTitle={fenceTitle} isStreaming={isStreaming}>
        {highlightedCode}
      </PreviewableMarkdownFence>
    );
  }
  if (language === 'mermaid') {
    return (
      <MarkdownMermaidCodeBlock code={codeBlock.code} fenceTitle={fenceTitle} isStreaming={isStreaming} onExpand={expand ? (src) => expand({ images: [{ src, name: 'Mermaid diagram', mimeType: 'image/svg+xml' }], index: 0 }) : undefined}>
        {highlightedCode}
      </MarkdownMermaidCodeBlock>
    );
  }
  return (
    <MarkdownCodeBlock code={codeBlock.code} language={language} fenceTitle={fenceTitle}>
      {highlightedCode}
    </MarkdownCodeBlock>
  );
}

/** A fence of Markdown: its source, or how that source reads. A fence still streaming shows only its source. */
function PreviewableMarkdownFence({ code, language, fenceTitle, isStreaming, children }: { readonly code: string; readonly language: string; readonly fenceTitle: string | null; readonly isStreaming: boolean; readonly children: ReactNode }) {
  const [showPreview, setShowPreview] = useState(false);
  const rendered = showPreview && !isStreaming;
  const label = rendered ? 'Show markdown source' : 'Show rendered markdown';

  return (
    <MarkdownCodeBlock
      code={code}
      language={language}
      fenceTitle={fenceTitle}
      canWrap={!rendered}
      viewToggle={
        isStreaming ? null : (
          <SharedTooltipTrigger label={label} render={<Button type="button" variant="ghost-muted" size="icon-xs" onClick={() => setShowPreview(!showPreview)} aria-label={label} aria-pressed={rendered} />}>
            {rendered ? <CodeIcon className="size-3" /> : <EyeIcon className="size-3" />}
          </SharedTooltipTrigger>
        )
      }
    >
      {rendered ? <ChatMarkdown text={maskMarkdownFrontmatter(code)} className="mt-1 border-t border-line bg-bg px-3 py-3" /> : children}
    </MarkdownCodeBlock>
  );
}

const CHAT_MARKDOWN_COMPONENTS = {
  a: MarkdownAnchor,
  img: MarkdownImage,
  blockquote: MarkdownBlockquote,
  details: MarkdownDetailsIsland,
  ol: MarkdownOrderedList,
  table: MarkdownTableIsland,
  pre: MarkdownPre,
  span: MarkdownSpan,
} satisfies Partial<Components>;

/** Which elements need their component, and what a plain element's component would have added. */
const ISLAND_OPTIONS: MarkdownIslandOptions = {
  components: CHAT_MARKDOWN_COMPONENTS,
  variant: '',
  isIsland: (node) => {
    switch (node.tagName) {
      case 'a':
      case 'details':
      case 'img':
      case 'pre':
      case 'table':
        return true;
      case 'blockquote':
        return ALERT_PRESENTATIONS[String(node.properties.dataAlert ?? '')] !== undefined;
      case 'span':
        return node.properties.dataMarkdownMath !== undefined;
      default:
        return false;
    }
  },
  staticElement: (node) => {
    switch (node.tagName) {
      case 'ol': {
        const gutter = orderedListGutterStyle(listItemValues(node), node.properties.start);
        if (!gutter) return node;
        const authored = typeof node.properties.style === 'string' ? node.properties.style : '';
        return withProperties(node, { style: `${authored}${authored ? ';' : ''}--list-gutter:${gutter['--list-gutter']}` });
      }
      case 'input':
        return node.properties.type === 'checkbox' ? withProperties(node, { readOnly: true }) : node;
      default:
        return node;
    }
  },
};

type Renderer = ReturnType<typeof createMarkdownRenderer>;
const renderers = new Map<boolean, Renderer>();

/** One renderer, and so one kept set of read blocks, for each way of reading line breaks. */
function markdownRenderer(breaks: boolean): Renderer {
  let renderer = renderers.get(breaks);
  if (!renderer) {
    const markdown: MarkdownHastOptions = { breaks, math: true };
    renderer = createMarkdownRenderer({ markdown, components: CHAT_MARKDOWN_COMPONENTS, urlTransform: safeUrl });
    renderers.set(breaks, renderer);
  }
  return renderer;
}

const MarkdownSource = memo(function MarkdownSource({
  text,
  breaks,
  cache,
}: {
  readonly text: string;
  readonly breaks: boolean;
  /** The text will not change again; streamed text would only fill the cache with prefixes. */
  readonly cache: boolean;
}) {
  const render = markdownRenderer(breaks);
  // Read once for each text: a draw that changes nothing else reads nothing again.
  const entry = useMemo(() => render.parse(text), [render, text]);
  // Kept after the draw: keeping it while drawing would change what the next draw of the same text reads.
  useEffect(() => {
    if (cache) render.remember(text, entry);
  }, [render, text, entry, cache]);
  return renderHastWithIslands(entry.tree, ISLAND_OPTIONS);
});

function handleCopy(event: ClipboardEvent<HTMLElement>): void {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || !event.clipboardData) return;
  const payload = chatMarkdownClipboardPayload(selection);
  if (!payload) return;
  event.preventDefault();
  event.clipboardData.setData('text/plain', payload.text);
  event.clipboardData.setData('text/html', payload.html);
}

export const ChatMarkdown = memo(function ChatMarkdown({ text, className, isStreaming = false, streamingId, lineBreaks = false, previewMarkdownFences = false }: ChatMarkdownProps) {
  const [textAtMount] = useState(text);
  const [remounted] = useState(() => streamingId !== undefined && shownStreamingIds.has(streamingId));
  // Recorded outside React, so the next mount of the same reply (after a move between conversations, or a row scrolled back into view) knows it was shown.
  useEffect(() => {
    if (isStreaming && streamingId !== undefined) shownStreamingIds.add(streamingId);
  }, [isStreaming, streamingId]);
  // While it streams, only the last block is read again.
  const blocks = isStreaming ? (splitMarkdownBlocks(text) ?? [text]) : [text];
  // A picture opens over the conversation when the timeline gives a preview; anywhere else, over the answer's own page.
  const given = use(ImageExpandContext);
  const [local, setLocal] = useState<ExpandedImagePreview | null>(null);
  const expand = given ?? setLocal;

  return (
    <div
      className={cn('chat-markdown w-full min-w-0 leading-relaxed [overflow-wrap:anywhere] [word-break:break-word]', className)}
      data-streaming={isStreaming && (!remounted || text !== textAtMount) ? '' : undefined}
      onCopy={handleCopy}
    >
      <ImageExpandContext value={expand}>
      <ChatMarkdownStreamingContext value={isStreaming}>
        <ChatMarkdownFencePreviewContext value={previewMarkdownFences}>
          {blocks.map((source, index) => (
            // A streamed answer's blocks only change at the end, so a block's place is its identity.
            // Every block before the last is finished, so its parse can be reused.
            <MarkdownSource key={index} text={source} breaks={lineBreaks} cache={!isStreaming || index < blocks.length - 1} />
          ))}
        </ChatMarkdownFencePreviewContext>
      </ChatMarkdownStreamingContext>
      </ImageExpandContext>
      {local ? <ExpandedImageDialog preview={local} onClose={() => setLocal(null)} /> : null}
    </div>
  );
});
