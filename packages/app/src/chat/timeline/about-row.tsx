/**
 * The card a conversation was opened from (VAN-5039): its thing, linked,
 * the job it was opened for and when it settles itself (VAN-5087), and what
 * the card showed, folded behind one line. Sprout read the same
 * words before the person's first message. Opening it moved nothing,
 * unless it is the item's run or step, which works it.
 */
import { ChatMarkdown } from '../markdown/chat-markdown.tsx';
import { useConversationList } from '../list/use-list.ts';
import { settlesWhen } from '../list/mark.ts';
import type { TimelineRowOf } from './rows.ts';
import { useAgentName } from '../state/agent-name.ts';

export function AboutRow({ row, conversationId }: { readonly row: TimelineRowOf<'about'>; readonly conversationId: string | null }) {
  const agent = useAgentName();
  const a = row.entry.about;
  // The list's own stream keeps the mark; this row reads what it holds.
  const { conversations } = useConversationList(false);
  const c = conversations.find((x) => x.id === conversationId);
  const settles = c ? settlesWhen(c) : null;
  return (
    <section className="mx-auto w-full max-w-(--chat-content-max-width) rounded-l border border-line bg-panel px-4 py-3 text-s" aria-label={`Opened from ${a.title}`}>
      <p className="m-0 text-muted">
        {c?.mark?.tag ? <b className="font-semibold text-ink">{c.mark.tag}</b> : 'Opened from'}{' '}
        <a className="font-medium text-accent-ink no-underline hover:underline" href={a.href}>
          {a.title}
        </a>
        {settles ? `. ${settles}` : c?.mark?.tag ? '.' : a.works ? '. This conversation works it.' : '. Asking moves nothing and wakes nothing.'}
      </p>
      <details className="mt-1">
        <summary className="cursor-pointer text-muted">What the card showed, which {agent} read first</summary>
        <ChatMarkdown text={a.text} />
      </details>
    </section>
  );
}
