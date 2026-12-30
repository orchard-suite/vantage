// upstream: t3code timeline.messages@04b3b6b2b9f200239a4b6a443add5031b71d4613
/**
 * What the person said: a bubble at the right. Its time and a copy button
 * show under it while the pointer or the focus is on it, and always on a
 * touch screen. A long message folds to a few lines. A message that waits
 * for the turn before it, or is still on its way to the hub, says so. The
 * files sent with it show above its words. One the conversation can go
 * back to before carries Edit from here. A quote of an answer shows as
 * a card that leads back to it, with its comment under it, and a link to
 * another conversation as that conversation's title.
 */
import { memo, useState, type ReactNode } from 'react';
import { findRevealRef } from '../find/markdown-find-context.ts';
import { commentsIn, personWords } from '../../../../hub/src/page-comments/contract.ts';
import { SentComments } from '../../frame/comments/sent-message.tsx';
import { collectQuotes, quotesToPlainText } from '../../../../hub/src/sprout/quotes.ts';
import { chatLinksHere, chatPath } from '../lib/chat-link.ts';
import { MarkdownConversationLink } from '../markdown/conversation-link.tsx';
import { QuoteEmbed } from '../quote/quote-chip.tsx';
import { AttachmentTiles } from '../composer/attachment-strip.tsx';
import { Button } from '../ui/button.tsx';
import { cn } from '../ui/cn.ts';
import { MessageCopyButton } from './message-copy-button.tsx';
import { EditFromHereButton } from './rewind-controls.tsx';
import { MessageAuthorHeading, MessageTimestamp } from './row-parts.tsx';
import type { Delivery, UserMessageRow as UserMessageRowData } from './rows.ts';
import { promptFence, promptLeaf } from '../../../../render/src/doc-prompt.ts';
import { usePromptsHere } from '../../frame/prompts-context.ts';
import { useTallEnoughToFold } from './use-tall-enough-to-fold.ts';
import { PointTiles } from '../hand-in/point-tiles.tsx';

const ACTIONS_REVEAL = 'items-center text-s tabular-nums opacity-0 transition-opacity duration-(--d-2) pointer-coarse:opacity-100 focus-within:opacity-100 group-hover:opacity-100';

/** Sprout's leaf, on the button that copies a message as a prompt. */
const LEAF = <span className="grid" aria-hidden dangerouslySetInnerHTML={{ __html: promptLeaf(15) }} />;

const DELIVERY_NOTE: Readonly<Record<Delivery, string | null>> = { sent: null, sending: 'Sending' };

/** The words with each linked conversation as its title. */
function withChats(text: string, at: number): ReactNode[] {
  const parts: ReactNode[] = [];
  let cursor = 0;
  for (const link of chatLinksHere(text)) {
    if (link.start > cursor) parts.push(text.slice(cursor, link.start));
    parts.push(<MarkdownConversationLink key={at + link.start} id={link.id} href={chatPath(link.id)} label={link.title ?? null} />);
    cursor = link.end;
  }
  if (cursor < text.length) parts.push(text.slice(cursor));
  return parts;
}

/** The words with each quote as its card, and each linked conversation as its title; the space that only set a quote apart from the words goes. */
function drawn(text: string): ReactNode {
  const parts: ReactNode[] = [];
  let cursor = 0;
  for (const match of collectQuotes(text)) {
    const before = text.slice(cursor, match.start).replace(cursor === 0 ? /\s+$/ : /^[ \t]*\n?|\s+$/g, '');
    if (before) parts.push(...withChats(before, cursor));
    const rest = text.slice(match.end);
    parts.push(<QuoteEmbed key={match.start} quote={match.quote} leading={text.slice(0, match.start).trim() === ''} trailing={rest.trim() === ''} />);
    cursor = match.end;
  }
  const after = cursor === 0 ? text : text.slice(cursor).replace(/^[ \t]*\n?/, '');
  if (after.trim()) parts.push(...withChats(after, cursor));
  return parts;
}

/** The words as the person typed them, never as markup. A message twice the fold's height shows its first lines. */
const MessageBody = memo(function MessageBody({ text }: { readonly text: string }) {
  const [expanded, setExpanded] = useState(false);
  const hasBody = text.trim().length > 0;
  const { ref, tallEnough } = useTallEnoughToFold(hasBody);
  const collapsed = tallEnough && !expanded;
  // Find opens the fold when its match is inside.
  const [revealRef] = useState(() => findRevealRef(() => setExpanded(true)));
  return (
    <div>
      {hasBody ? (
        <div ref={revealRef} className={cn('relative', collapsed && 'max-h-44 overflow-hidden mask-b-from-[calc(100%-1.75rem)]')} data-thread-find-text="true" data-thread-find-fold={collapsed ? '' : undefined} data-user-message-body="true" data-user-message-collapsed={collapsed ? 'true' : 'false'} data-user-message-collapsible={tallEnough ? 'true' : 'false'}>
          <div ref={ref} className="whitespace-pre-wrap break-words">
            {drawn(text)}
          </div>
        </div>
      ) : null}
      {tallEnough ? (
        <div className="mt-1.5 flex items-center justify-end gap-2" data-user-message-footer="true">
          <Button type="button" size="xs" variant="ghost-muted" aria-expanded={expanded} data-scroll-anchor-ignore onClick={() => setExpanded((value) => !value)} className="-ml-1">
            {expanded ? 'Show less' : 'Show full message'}
          </Button>
        </div>
      ) : null}
    </div>
  );
});

export const UserMessageRow = memo(function UserMessageRow({ row }: { readonly row: UserMessageRowData }) {
  const note = DELIVERY_NOTE[row.delivery];
  // Comments a person sent show as themselves, never as the text Sprout reads.
  const sent = commentsIn(row.text);
  const promptsHere = usePromptsHere();
  const words = quotesToPlainText(row.text).trim();
  // With another of the person's messages right under it and room at its side, the actions sit beside the bubble.
  const floatActions = row.groupedWithNext;
  const actions = (
    <div className={cn('flex items-center justify-end gap-x-2 gap-y-0.5', floatActions ? 'flex-wrap' : 'shrink-0')}>
      {row.at === null ? null : <MessageTimestamp at={row.at} />}
      <div className={cn('flex items-center gap-0.5', floatActions && 'flex-wrap justify-end')}>
        <MessageCopyButton text={personWords(row.text)} variant="ghost" />
        {promptsHere && words && !sent ? <MessageCopyButton text={promptFence(words)} label="Copy as a prompt for a page" variant="ghost" icon={LEAF} /> : null}
        {row.back && !sent ? <EditFromHereButton message={row.id} /> : null}
      </div>
    </div>
  );
  return (
    <div className="group @container flex flex-col items-end gap-1">
      <div className={cn('relative min-w-0 rounded-xl bg-message text-ink', sent ? 'w-full max-w-[520px] p-1.5' : 'max-w-[80%] p-3', row.groupedWithPrevious && 'rounded-tr-s', row.groupedWithNext && 'rounded-br-s')} data-user-message-bubble="">
        <MessageAuthorHeading>You</MessageAuthorHeading>
        {row.files && !sent ? <AttachmentTiles files={row.files} className={row.text.trim() || row.points ? 'mb-2' : undefined} /> : null}
        {row.points ? <PointTiles points={row.points} className={row.text.trim() ? 'mb-2' : undefined} /> : null}
        {sent ? <SentComments of={sent} /> : <MessageBody text={row.text} />}
        {floatActions ? <div className={cn('absolute end-full top-1/2 me-2 hidden w-max max-w-[calc(20cqw-0.5rem)] -translate-y-1/2 pointer-fine:@min-[37rem]:flex', ACTIONS_REVEAL)}>{actions}</div> : null}
      </div>
      {note === null ? null : (
        <p className="m-0 pe-1 text-muted text-s" data-user-message-delivery={row.delivery}>
          {note}
        </p>
      )}
      <div className={cn('flex w-full max-w-[80%] justify-end pe-1', floatActions && 'pointer-fine:@min-[37rem]:hidden', ACTIONS_REVEAL)}>{actions}</div>
    </div>
  );
});
