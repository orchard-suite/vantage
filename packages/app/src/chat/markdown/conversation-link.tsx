// upstream: t3code markdown.links@67bcb9f534a8b47e70216b15a085c615296f94b3
/**
 * A link to a Sprout conversation, drawn as that conversation: a chip with
 * its title once the hub has said it, and the link's own words until then.
 * A conversation the person cannot open, or one that is gone, says so and
 * is no link. Copied, the chip is a Markdown link again; dragged onto the
 * message box, it adds the conversation to the message.
 */
import { useQuery } from '@tanstack/react-query';
import { SPROUT_API, type ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { get, Refused } from '../../lib/api.ts';
import { COMPOSER_CONVERSATION_DRAG_TYPE, conversationDragData } from '../composer/conversation-context.ts';
import { ChatIcon } from '../ui/icons.tsx';
import { SharedTooltipTrigger } from '../ui/shared-tooltip.tsx';

/** A conversation's place in the cache of summaries a link reads. */
export const conversationLinkKey = (id: string): readonly ['sprout-conversation-link', string] => ['sprout-conversation-link', id];

const UNKNOWN = 'Conversation no longer available';
/** How long a title read for a link is taken as current. */
const TITLE_FRESH_MS = 30_000;

// Inline-level down to the icon and the label, so a triple click selects the whole line the chip sits in.
const CHIP = 'chat-markdown-chip inline-block max-w-full truncate rounded-s border border-line bg-raise px-1.5 align-bottom text-s no-underline';
const ICON = 'me-1 inline size-3 [vertical-align:-0.125em]';

/** `label` is the link's written text; a bare address has none. */
export function MarkdownConversationLink({ id, href, label }: { readonly id: string; readonly href: string; readonly label: string | null }) {
  const lookup = useQuery({
    queryKey: conversationLinkKey(id),
    queryFn: ({ signal }) => get<ConversationSummary>(`${SPROUT_API}/${encodeURIComponent(id)}`, signal),
    staleTime: TITLE_FRESH_MS,
    retry: false,
  });
  // The hub answers the same for one that is gone and one that is someone else's.
  const missing = lookup.error instanceof Refused && (lookup.error.status === 404 || lookup.error.status === 403);
  if (missing) {
    return (
      <SharedTooltipTrigger label={UNKNOWN} render={<span className={`${CHIP} text-muted`} data-markdown-chip="unresolved" />}>
        <ChatIcon className={ICON} />
        <span data-slot="context-chip-label">{label ?? UNKNOWN}</span>
      </SharedTooltipTrigger>
    );
  }
  const title = lookup.data?.title.trim() || label || 'Conversation';
  const address = typeof location === 'undefined' ? href : new URL(href, location.origin).href;
  return (
    <a
      href={href}
      className={`${CHIP} text-ink hover:bg-hover`}
      aria-label={`Conversation, ${title}`}
      data-markdown-copy={`[${title.replace(/[\\[\]]/g, '\\$&')}](${address})`}
      onDragStart={(event) => event.dataTransfer.setData(COMPOSER_CONVERSATION_DRAG_TYPE, conversationDragData({ id, title }))}
    >
      <ChatIcon className={ICON} />
      <span data-slot="context-chip-label">{title}</span>
    </a>
  );
}
