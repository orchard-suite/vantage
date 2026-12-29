// upstream: t3code apps/web/src/components/chat/TimelineAssistantRows.tsx@81067ae2c3be73c6986eb40c315527df1d700d67
/**
 * What Sprout showed the person while it worked: words it sent, as its own
 * words, which a quote can lead back to like any answer; and a page it
 * drew, in its sandboxed frame.
 */
import { ChatMarkdown } from '../markdown/chat-markdown.tsx';
import { HtmlPageFrame } from '../media/html-page-frame.tsx';
import { MessageAuthorHeading } from './row-parts.tsx';
import type { TimelineRowOf } from './rows.ts';
import { useAgentName } from '../state/agent-name.ts';

export function SentMessageTimelineRow({ row, conversationId }: { readonly row: TimelineRowOf<'sent-message'>; readonly conversationId: string | null }) {
  const agent = useAgentName();
  return (
    <div className="min-w-0 px-1 py-0.5" data-sent-message="true">
      <MessageAuthorHeading>{agent}</MessageAuthorHeading>
      <div className="text-ink outline-none" data-thread-find-text="true" data-assistant-message-text="true" tabIndex={-1} data-assistant-citation-source={row.id} data-assistant-citation-conversation={conversationId ?? undefined}>
        <ChatMarkdown text={row.text} previewMarkdownFences />
      </div>
    </div>
  );
}

export function HtmlRenderTimelineRow({ row, conversationId }: { readonly row: TimelineRowOf<'html-render'>; readonly conversationId: string | null }) {
  if (conversationId === null) return null;
  return (
    <div className="min-w-0 px-1 py-0.5">
      <HtmlPageFrame page={{ conversationId, call: row.id, title: row.title }} />
    </div>
  );
}
