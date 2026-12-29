// upstream: t3code timeline.messages@04b3b6b2b9f200239a4b6a443add5031b71d4613
/**
 * What Sprout answered, as formatted text. The reply that ends a turn carries a copy button,
 * the person's thumb on it, and the time the turn ended, shown while the pointer or the focus is on
 * it, and always on a touch screen. A reply the person cut short says so.
 * When steps followed it in its turn, the time and button stand under them.
 * Its row is a `group/assistant`. Its words are the source a quote of it
 * leads back to.
 */
import { memo } from 'react';
import { ChatMarkdown } from '../markdown/chat-markdown.tsx';
import { MessageCopyButton } from './message-copy-button.tsx';
import { RateButtons, RateWhy } from './rate-answer.tsx';
import { ForkFromResponseButton } from './rewind-controls.tsx';
import { MessageAuthorHeading, MessageTimestamp } from './row-parts.tsx';
import { cn } from '../ui/cn.ts';
import type { AssistantMessageRow as AssistantMessageRowData, TimelineRowOf } from './rows.ts';
import { useAgentName } from '../state/agent-name.ts';

export const AssistantMessageRow = memo(function AssistantMessageRow({ row, conversationId }: { readonly row: AssistantMessageRowData; readonly conversationId: string | null }) {
  const agent = useAgentName();
  return (
    <div className="relative min-w-0 px-1 py-0.5">
      <MessageAuthorHeading>{agent}</MessageAuthorHeading>
      {/* The words a quote is taken from, and found in again when its link is followed. */}
      <div className="text-ink outline-none" data-thread-find-text="true" data-assistant-message-text="true" tabIndex={-1} data-assistant-citation-source={row.id} data-assistant-citation-conversation={conversationId ?? undefined}>
        <ChatMarkdown text={row.text} isStreaming={row.streaming} streamingId={row.id} previewMarkdownFences />
      </div>
      {row.showMeta ? <AssistantMessageMeta text={row.text} at={row.at} turn={row.turn} conversationId={conversationId} stopped={row.stopped} fork={row.fork} className="mt-1.5" /> : null}
    </div>
  );
});

/** A reply's Stopped mark, copy button, thumbs, fork button, and time. They show on hover, unless they stand on their own row. */
function AssistantMessageMeta({ text, at, turn, conversationId, stopped, fork, className, alwaysVisible = false }: { readonly text: string; readonly at: string; readonly turn: string | undefined; readonly conversationId: string | null; readonly stopped: boolean; readonly fork: string | undefined; readonly className?: string; readonly alwaysVisible?: boolean }) {
  return (
    <>
    <div className={cn('flex items-center gap-2 text-s tabular-nums', className)}>
      {stopped ? <span className="rounded-pill border border-line px-1.5 py-0.5 font-mono text-muted text-xs">Stopped</span> : null}
      <div className={cn('flex items-center gap-2 transition-opacity duration-(--d-2)', alwaysVisible ? 'opacity-100' : 'opacity-0 pointer-coarse:opacity-100 focus-within:opacity-100 group-hover/assistant:opacity-100')}>
        <MessageCopyButton text={text} variant="ghost" />
        {conversationId && turn ? <RateButtons conversation={conversationId} turn={turn} /> : null}
        {fork ? <ForkFromResponseButton turn={fork} /> : null}
        <MessageTimestamp at={at} />
      </div>
    </div>
    {conversationId && turn ? <RateWhy conversation={conversationId} turn={turn} /> : null}
    </>
  );
}

/** The meta of a turn's last reply, under the steps that came after it. */
export function AssistantMetaTimelineRow({ row, conversationId }: { readonly row: TimelineRowOf<'assistant-meta'>; readonly conversationId: string | null }) {
  return (
    <div className="px-1">
      <AssistantMessageMeta text={row.text} at={row.at} turn={row.turn} conversationId={conversationId} stopped={row.stopped} fork={row.fork} className="mt-0.5" alwaysVisible />
    </div>
  );
}
