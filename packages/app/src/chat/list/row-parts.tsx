// upstream: t3code sidebar.hover@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
/**
 * The small parts of a row in the conversation list: the card a hovered row
 * shows, the words a search found marked in place, and the dot that says how
 * the conversation stands. The card is drawn by the shared tooltip, so a
 * long list mounts none.
 */
import type { ReactElement, ReactNode } from 'react';
import type { ChatMark, ConversationMatch, ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { cn } from '../ui/cn.ts';
import { SharedTooltipTrigger } from '../ui/shared-tooltip.tsx';
import { findSearchTokenRanges, splitSearchText, type SearchRange } from './search.ts';
import { snoozeWakeLabel } from './snooze.ts';
import { SETTLED_WHY_LABEL } from './put-away.tsx';
import { finishedLines, pausedWords, rowTitle } from './mark.ts';
import { resolveStatusPill, type StatusPill } from './status.ts';

const HOVER_CARD_CLASS_NAME = 'max-w-80 text-left whitespace-normal';

/** A hover card on `render`, drawn by the shared tooltip so a list of rows mounts none. */
export function HoverCardTrigger({ card, render, side = 'right', align = 'start', sideOffset = 4 }: { readonly card: ReactNode; readonly render: ReactElement; readonly side?: 'right' | 'left' | 'top' | 'bottom'; readonly align?: 'start' | 'center' | 'end'; readonly sideOffset?: number }) {
  return <SharedTooltipTrigger render={render} label={card} side={side} align={align} sideOffset={sideOffset} variant="glass" className={HOVER_CARD_CLASS_NAME} />;
}

/** The line under a title that holds the mark and how the conversation stands. */
export const MARK_LINE = 'mt-0.75 flex flex-wrap items-center gap-x-1.75 gap-y-0.5 font-normal text-muted text-s leading-4.25';

/** The job a conversation was opened for, as a small outlined tag (VAN-5087). */
export function MarkTag({ children }: { readonly children: ReactNode }) {
  return <span className="whitespace-nowrap rounded-xs border border-line2 bg-raise px-1.25 font-medium text-ink2 text-xs leading-4">{children}</span>;
}

/** The mark of a conversation opened on an item, wherever the conversation is named: its job, then the item's key. */
export function Mark({ mark, query = '' }: { readonly mark: ChatMark; readonly query?: string }) {
  const said = (text: string) => <HighlightedText text={text} ranges={findSearchTokenRanges(text, query)} />;
  return (
    <>
      {mark.tag ? <MarkTag>{said(mark.tag)}</MarkTag> : null}
      <span className="whitespace-nowrap font-mono text-muted text-xs leading-4">{said(mark.key)}</span>
    </>
  );
}

export function HoverCard({ title, mark, children, footer }: { readonly title: string; readonly mark?: ChatMark | undefined; readonly children: ReactNode; readonly footer?: ReactNode }) {
  return (
    <div className="flex min-w-0 max-w-80 flex-col gap-2 px-1 py-2">
      {mark ? (
        <div className="flex items-center gap-1.75">
          <Mark mark={mark} />
        </div>
      ) : null}
      <div className="min-w-0 wrap-anywhere font-medium text-ink text-xs leading-snug">{title}</div>
      <div className="grid gap-1.5 pl-0.5 text-muted text-xs">{children}</div>
      {footer}
    </div>
  );
}

const dateTime = (iso: string | undefined): string | null => {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
};

/** What a conversation is about, at a glance: how it stands, when it began and last moved, its model, and where it came from. */
export function ConversationHoverCard({ conversation, from, now }: { readonly conversation: ConversationSummary; readonly from?: string | undefined; readonly now: string }) {
  const finished = finishedLines(conversation, now);
  if (finished)
    return (
      <HoverCard title={conversation.mark!.title} mark={conversation.mark}>
        {finished.map((line) => (
          <span key={line}>{line}</span>
        ))}
      </HoverCard>
    );
  const pill = resolveStatusPill(conversation);
  const paused = pausedWords(conversation.mark);
  const started = dateTime(conversation.createdAt);
  const moved = dateTime(conversation.sentAt ?? conversation.updatedAt);
  return (
    <HoverCard title={rowTitle(conversation, false)} mark={conversation.mark}>
      {pill ? <span className={pill.colorClass}>{pill.label}</span> : paused ? <span>{paused}</span> : null}
      {started ? <span>Started {started}</span> : null}
      {moved && moved !== started ? <span>Last message {moved}</span> : null}
      <span>{conversation.model}</span>
      {conversation.snoozedUntil ? <span>Snoozed, wakes in {snoozeWakeLabel(conversation.snoozedUntil, { now })}</span> : null}
      {conversation.settledAt ? <span>{conversation.settledWhy ? `Put away by Sprout ${dateTime(conversation.settledAt)}: ${SETTLED_WHY_LABEL[conversation.settledWhy].toLowerCase()}` : `Settled ${dateTime(conversation.settledAt)}`}</span> : null}
      {from ? <span>Forked from {from}</span> : null}
    </HoverCard>
  );
}

/** `text` with each range marked. */
export function HighlightedText({ text, ranges }: { readonly text: string; readonly ranges: ReadonlyArray<SearchRange> }) {
  if (ranges.length === 0) return text;
  return splitSearchText(text, ranges).map((part) =>
    part.highlighted ? (
      <mark className="bg-transparent font-semibold text-ink" key={part.start}>
        {part.text}
      </mark>
    ) : (
      part.text
    ),
  );
}

/** Why a row is listed when its title does not say: the line of the conversation that matched, and who wrote it. */
export function SearchMatchExcerpt({ match, query }: { readonly match: ConversationMatch; readonly query: string }) {
  const isUser = match.source === 'user';
  return (
    <span className="block truncate text-muted text-xs">
      <span className={isUser ? 'text-accent-ink' : 'text-ok-ink'}>{isUser ? 'You:' : 'Sprout:'}</span> <HighlightedText text={match.snippet} ranges={findSearchTokenRanges(match.snippet, query)} />
    </span>
  );
}

/** The dot beside a row's title, with its words for a screen reader; nothing when there is nothing new. */
export function StatusDot({ pill, className }: { readonly pill: StatusPill | null; readonly className?: string | undefined }) {
  if (!pill) return null;
  return (
    <span className={cn('inline-flex shrink-0 items-center', className)} title={pill.label}>
      <span aria-hidden className={cn('size-1.5 rounded-pill', pill.dotClass)} />
      <span className="sr-only">{pill.label}</span>
    </span>
  );
}
