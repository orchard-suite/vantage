// upstream: t3code timeline.messages@3a9e9d0d643526c50a35f3b52dd281cdcfdf3070
/**
 * What Sprout answered, as formatted text. The reply that ends a turn carries a copy button
 * and the time the turn ended, shown while the pointer or the focus is on
 * it, and always on a touch screen. A reply the person cut short says so.
 * Its row is a `group/assistant`. Its words are the source a quote of it
 * leads back to.
 */
import { memo } from 'react';
import { ChatMarkdown } from '../markdown/chat-markdown.tsx';
import { MessageCopyButton } from './message-copy-button.tsx';
import { MessageAuthorHeading, MessageTimestamp } from './row-parts.tsx';
import type { AssistantMessageRow as AssistantMessageRowData } from './rows.ts';

export const AssistantMessageRow = memo(function AssistantMessageRow({ row, conversationId }: { readonly row: AssistantMessageRowData; readonly conversationId: string | null }) {
  return (
    <div className="relative min-w-0 px-1 py-0.5">
      <MessageAuthorHeading>Sprout</MessageAuthorHeading>
      {/* The words a quote is taken from, and found in again when its link is followed. */}
      <div className="text-ink outline-none" data-assistant-message-text="true" tabIndex={-1} data-assistant-citation-source={row.id} data-assistant-citation-conversation={conversationId ?? undefined}>
        <ChatMarkdown text={row.text} isStreaming={row.streaming} streamingId={row.id} previewMarkdownFences />
      </div>
      {row.showMeta ? (
        <div className="mt-1.5 flex items-center gap-2 text-s tabular-nums">
          {row.stopped ? <span className="rounded-pill border border-line px-1.5 py-0.5 font-mono text-muted text-xs">Stopped</span> : null}
          <div className="flex items-center gap-2 opacity-0 transition-opacity duration-(--d-2) pointer-coarse:opacity-100 focus-within:opacity-100 group-hover/assistant:opacity-100">
            <MessageCopyButton text={row.text} variant="ghost" />
            <MessageTimestamp at={row.at} />
          </div>
        </div>
      ) : null}
    </div>
  );
});
