// upstream: t3code markdown.links@d162d2b47b5fcc405cb5aea78ade8af5dca27faf
/**
 * A link to a Sprout conversation, drawn as that conversation in the words
 * it sits in: its title in the color of a link, with a small mark before
 * it, and the link's own words until the hub has said the title. A
 * conversation the person cannot open, or one that is gone, says so and is
 * no link. Copied, it is a Markdown link again; dragged onto the message
 * box, it lands there as the same link.
 */
import { useQuery } from '@tanstack/react-query';
import { SPROUT_API, type ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { get, Refused } from '../../lib/api.ts';
import { COMPOSER_MENTION_DRAG_TYPE } from '../composer/mention-drag.ts';
import { chatSource } from '../lib/chat-link.ts';
import { cn } from '../ui/cn.ts';
import { ChatIcon } from '../ui/icons.tsx';
import { SharedTooltipTrigger } from '../ui/shared-tooltip.tsx';

/** A conversation's place in the cache of summaries a link reads. */
export const conversationLinkKey = (id: string): readonly ['sprout-conversation-link', string] => ['sprout-conversation-link', id];

const UNKNOWN = 'Conversation no longer available';
/** How long a title read for a link is taken as current. */
const TITLE_FRESH_MS = 30_000;

// Inline-level down to the icon and the label, so a triple click selects the whole line the chip sits in.
const CHIP = 'chat-markdown-chip inline-block max-w-full truncate align-bottom no-underline!';
const ICON = 'me-1 inline size-[1em] [vertical-align:-0.125em]';

/** What the hub says a linked conversation is called now; `label` until it has. */
function useLinked(id: string, label: string | null): { readonly title: string; readonly missing: boolean } {
  const lookup = useQuery({
    queryKey: conversationLinkKey(id),
    queryFn: ({ signal }) => get<ConversationSummary>(`${SPROUT_API}/${encodeURIComponent(id)}`, signal),
    staleTime: TITLE_FRESH_MS,
    retry: false,
  });
  // The hub answers the same for one that is gone and one that is someone else's.
  const missing = lookup.error instanceof Refused && (lookup.error.status === 404 || lookup.error.status === 403);
  return { title: missing ? (label ?? UNKNOWN) : lookup.data?.title.trim() || label || 'Conversation', missing };
}

/** The chip drawn with no link in it, for the message box. */
export function ConversationChip({ id, label }: { readonly id: string; readonly label: string | null }) {
  const { title, missing } = useLinked(id, label);
  return (
    <span className={cn(CHIP, missing ? 'text-muted' : 'text-accent-ink')} title={missing ? UNKNOWN : undefined} data-slot="context-chip" data-conversation-chip={id}>
      <ChatIcon className={ICON} />
      <span data-slot="context-chip-label">{title}</span>
    </span>
  );
}

/** `label` is the link's written text; a bare address has none. */
export function MarkdownConversationLink({ id, href, label }: { readonly id: string; readonly href: string; readonly label: string | null }) {
  const { title, missing } = useLinked(id, label);
  if (missing) {
    return (
      <SharedTooltipTrigger label={UNKNOWN} render={<span className={cn(CHIP, 'text-muted')} data-markdown-chip="unresolved" />}>
        <ChatIcon className={ICON} />
        <span data-slot="context-chip-label">{title}</span>
      </SharedTooltipTrigger>
    );
  }
  const source = chatSource({ id, title });
  return (
    <a
      href={href}
      className={cn(CHIP, 'text-accent-ink! hover:underline!')}
      aria-label={`Conversation, ${title}`}
      data-markdown-copy={source}
      onDragStart={(event) => event.dataTransfer.setData(COMPOSER_MENTION_DRAG_TYPE, source)}
    >
      <ChatIcon className={ICON} />
      <span data-slot="context-chip-label">{title}</span>
    </a>
  );
}
