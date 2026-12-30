// upstream: t3code apps/web/src/components/chat/TimelineUserMessageRow.tsx@d162d2b47b5fcc405cb5aea78ade8af5dca27faf
/**
 * A message another of the person's chats sent this one (VAN-5100): a
 * bubble where the person's own would be, folded to one line that names the
 * chat and begins its words. A press opens the words in full; the way to
 * that chat is under it. What this chat said back follows as any answer
 * does.
 */
import { use, useState } from 'react';
import { plainWords } from '../../../../hub/src/sprout/chat-links.ts';
import { markdownPlainText } from '../announce/markdown-plain-text.ts';
import { findRevealRef, MarkdownFindContext } from '../find/markdown-find-context.ts';
import { ChatMarkdown } from '../markdown/chat-markdown.tsx';
import { cn } from '../ui/cn.ts';
import { ChatsIcon, ChevronDownIcon } from '../ui/icons.tsx';
import { MessageCopyButton } from './message-copy-button.tsx';
import { MessageAuthorHeading, MessageTimestamp } from './row-parts.tsx';
import type { TimelineRowOf } from './rows.ts';

/** The first line of the message, as plain words. */
const summaryOf = (says: string): string => markdownPlainText(plainWords(says).split(/\r?\n/).find((line) => line.trim().length > 0) ?? '').trim();

export function ChatMessageRow({ row }: { readonly row: TimelineRowOf<'chat-message'> }) {
  const [expanded, setExpanded] = useState(false);
  // Find reads the page, so a folded message stays there, hidden, while its bar is open.
  const finding = use(MarkdownFindContext);
  const [revealRef] = useState(() => findRevealRef(() => setExpanded(true)));
  return (
    <div className="group flex flex-col items-end gap-1" data-chat-message={row.href}>
      <div className={cn('min-w-0 max-w-[80%] rounded-xl bg-message text-ink', expanded && 'w-full')}>
        <MessageAuthorHeading>{`From ${row.title}`}</MessageAuthorHeading>
        <button
          type="button"
          aria-expanded={expanded}
          data-scroll-anchor-ignore
          data-chat-message-toggle
          onClick={() => setExpanded((was) => !was)}
          className="flex w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-xl border-0 bg-transparent px-3 py-2 text-left font-sans text-ink text-m"
        >
          <ChatsIcon className="size-4 shrink-0 text-muted" />
          <span className="max-w-1/2 shrink-0 truncate text-muted">{row.title}</span>
          <span className="min-w-0 flex-1 truncate">{expanded ? '' : summaryOf(row.says)}</span>
          <ChevronDownIcon className={cn('size-3.5 shrink-0 text-muted transition-transform', expanded && 'rotate-180')} />
        </button>
        {expanded || finding ? (
          <div ref={revealRef} hidden={!expanded} className={cn('px-3 pb-3', !finding && 'max-h-96 overflow-auto')} data-thread-find-text="true">
            <ChatMarkdown text={row.says} />
          </div>
        ) : null}
      </div>
      <div className="flex items-center gap-2 pe-1 opacity-0 transition-opacity duration-(--d-2) pointer-coarse:opacity-100 focus-within:opacity-100 group-hover:opacity-100">
        <a href={row.href} aria-label={`Open ${row.title}`} className="text-muted text-s no-underline hover:text-ink hover:underline pointer-coarse:py-1">
          Open chat
        </a>
        <MessageTimestamp at={row.at} />
        <MessageCopyButton text={row.says} variant="ghost" />
      </div>
    </div>
  );
}
