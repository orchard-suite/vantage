// upstream: t3code markdown.links@d162d2b47b5fcc405cb5aea78ade8af5dca27faf
/**
 * A link to a Sprout conversation, drawn as that conversation in the words
 * it sits in: its title in the color of a link, after the tile of its space
 * and the sign of its kind, as its row in the list has them, and the link's
 * own words until the hub has said the title. Rested on, it shows the card
 * its row does. A conversation the person cannot open, or one that is gone,
 * says so and is no link. Copied, it is a Markdown link again; dragged onto the message
 * box, it lands there as the same link.
 */
import { useQuery } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { SPROUT_API, type ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { get, Refused } from '../../lib/api.ts';
import { COMPOSER_MENTION_DRAG_TYPE } from '../composer/mention-drag.ts';
import { chatSource } from '../lib/chat-link.ts';
import { ConversationHoverCard, HoverCardTrigger } from '../list/row-parts.tsx';
import { ChatMarks } from '../list/turn-mark.tsx';
import { useListClock } from '../list/use-list-clock.ts';
import { cn } from '../ui/cn.ts';
import { ChatIcon } from '../ui/icons.tsx';
import { SharedTooltipTrigger } from '../ui/shared-tooltip.tsx';

/** A conversation's place in the cache of summaries a link reads. */
export const conversationLinkKey = (id: string): readonly ['sprout-conversation-link', string] => ['sprout-conversation-link', id];

const UNKNOWN = 'Conversation no longer available';
/** How long a title read for a link is taken as current. */
const TITLE_FRESH_MS = 30_000;

// Inline-level down to the marks and the label, so a triple click selects the whole line the chip sits in.
const CHIP = 'chat-markdown-chip inline-block max-w-full truncate align-bottom no-underline!';
const ICON = 'me-1 inline size-[1em] [vertical-align:-0.125em]';

export interface LinkedChat {
  readonly title: string;
  readonly missing: boolean;
  /** The conversation, once the hub has said it. */
  readonly chat?: ConversationSummary | undefined;
}

/** What the hub says of a linked conversation now; its title is `label` until it has. */
export function useLinkedChat(id: string, label: string | null): LinkedChat {
  const lookup = useQuery({
    queryKey: conversationLinkKey(id),
    queryFn: ({ signal }) => get<ConversationSummary>(`${SPROUT_API}/${encodeURIComponent(id)}`, signal),
    staleTime: TITLE_FRESH_MS,
    retry: false,
  });
  // The hub answers the same for one that is gone and one that is someone else's.
  const missing = lookup.error instanceof Refused && (lookup.error.status === 404 || lookup.error.status === 403);
  return { title: missing ? (label ?? UNKNOWN) : lookup.data?.title.trim() || label || 'Conversation', missing, chat: missing ? undefined : lookup.data };
}

function LinkedChatCard({ chat }: { readonly chat: ConversationSummary }) {
  return <ConversationHoverCard conversation={chat} now={useListClock([chat])} />;
}

/** `render`, showing the conversation's card when it is rested on. */
export function LinkedChatTrigger({ linked, render }: { readonly linked: LinkedChat; readonly render: ReactElement }) {
  return linked.chat ? <HoverCardTrigger card={<LinkedChatCard chat={linked.chat} />} side="top" render={render} /> : render;
}

/** What a chip holds: the conversation's marks, or a plain one while they are not known, and its title. */
function ChipWords({ linked: { chat, title } }: { readonly linked: LinkedChat }) {
  return (
    <>
      {chat ? <ChatMarks conversation={chat} className="relative -top-[0.08em] me-0.5 align-middle" /> : <ChatIcon className={ICON} />}
      <span data-slot="context-chip-label">{title}</span>
    </>
  );
}

/** The chip drawn with no link in it, for the message box. */
export function ConversationChip({ id, label }: { readonly id: string; readonly label: string | null }) {
  const linked = useLinkedChat(id, label);
  const chip = (
    <span className={cn(CHIP, linked.missing ? 'text-muted' : 'text-accent-ink')} title={linked.missing ? UNKNOWN : undefined} data-slot="context-chip" data-conversation-chip={id}>
      <ChipWords linked={linked} />
    </span>
  );
  return <LinkedChatTrigger linked={linked} render={chip} />;
}

/** `label` is the link's written text; a bare address has none. */
export function MarkdownConversationLink({ id, href, label }: { readonly id: string; readonly href: string; readonly label: string | null }) {
  const linked = useLinkedChat(id, label);
  if (linked.missing) {
    return (
      <SharedTooltipTrigger label={UNKNOWN} render={<span className={cn(CHIP, 'text-muted')} data-markdown-chip="unresolved" />}>
        <ChipWords linked={linked} />
      </SharedTooltipTrigger>
    );
  }
  const source = chatSource({ id, title: linked.title });
  const link = (
    <a
      href={href}
      className={cn(CHIP, 'text-accent-ink! hover:underline!')}
      aria-label={`Conversation, ${linked.title}`}
      data-markdown-copy={source}
      onDragStart={(event) => event.dataTransfer.setData(COMPOSER_MENTION_DRAG_TYPE, source)}
    >
      <ChipWords linked={linked} />
    </a>
  );
  return <LinkedChatTrigger linked={linked} render={link} />;
}

/** The name of a conversation a row is about, after its marks. */
export function LinkedChatName({ linked: { chat, title } }: { readonly linked: LinkedChat }) {
  return (
    <>
      {chat ? <ChatMarks conversation={chat} className="relative -top-[0.08em] me-0.5 align-middle" /> : null}
      {title}
    </>
  );
}
