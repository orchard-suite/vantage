/**
 * The small marks of a conversation's row: what kind of chat it is, whose
 * move it is, and the space it belongs to. The page's list and the dock's
 * menu draw the same ones, and a row's card says each in words.
 */
import type { ReactNode } from 'react';
import type { ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { SpaceTile } from '../../kit/marks.tsx';
import { cn } from '../ui/cn.ts';
import { BriefcaseIcon, ChatIcon } from '../ui/icons.tsx';
import { CHIEF, rowTitle } from './mark.ts';
import { isIndefiniteSnooze, snoozeWakeLabel } from './snooze.ts';
import { resolveActivityTimestamp } from './sort.ts';
import { ageText, isAway, NO_SPACE, chatTurn, type DotKind, type Turn } from './turns.ts';

/** What a conversation is for: the day, building an item, shaping one, or whatever its person asks. */
export type ChatKind = 'chief' | 'build' | 'shape' | 'sprout';

export const kindOf = (c: Pick<ConversationSummary, 'day' | 'mark'>): ChatKind => (c.day ? 'chief' : c.mark?.works === 'start' ? 'build' : c.mark?.works === 'step' ? 'shape' : 'sprout');

const KIND: Record<ChatKind, { readonly emoji: string; readonly name: string }> = {
  chief: { emoji: '💼', name: CHIEF },
  build: { emoji: '🤖', name: 'Builder' },
  shape: { emoji: '💭', name: 'Shaping' },
  sprout: { emoji: '🌱', name: 'Sprout chat' },
};

/** The kind in words: a step goes by its own name, so a team that renames one reads its own word. */
export const kindWords = (c: Pick<ConversationSummary, 'day' | 'mark'>): string => (kindOf(c) === 'shape' ? (c.mark?.tag ?? KIND.shape.name) : KIND[kindOf(c)].name);
export const kindEmoji = (c: Pick<ConversationSummary, 'day' | 'mark'>): string => KIND[kindOf(c)].emoji;

function KindMark({ conversation: c, dim }: { readonly conversation: ConversationSummary; readonly dim: boolean }) {
  return (
    <span role="img" aria-label={kindWords(c)} className={cn('-mr-px w-4 shrink-0 text-center text-m leading-none', dim ? 'grayscale' : 'kindmark')}>
      {kindEmoji(c)}
    </span>
  );
}

/** A solid disc with a sign cut out of it, or a drawn ring: what the person must act on is solid. */
const GLYPH: Record<Turn | 'snooze', ReactNode> = {
  answer: (
    <>
      <circle cx="8" cy="8" r="7" fill="currentColor" />
      <path d="M6.1 6.3a2 2 0 1 1 2.8 1.8c-.6.3-.9.6-.9 1.2M8 11.4v.1" stroke="var(--on)" strokeWidth="1.5" />
    </>
  ),
  approve: (
    <>
      <circle cx="8" cy="8" r="7" fill="currentColor" />
      <path d="M8 4.4v4.4M8 11.4v.1" stroke="var(--on)" strokeWidth="1.6" />
    </>
  ),
  done: (
    <>
      <circle cx="8" cy="8" r="7" fill="currentColor" />
      <path d="M5 8.3l2.1 2 3.9-4.4" stroke="var(--on)" strokeWidth="1.6" />
    </>
  ),
  failed: (
    <>
      <circle cx="8" cy="8" r="7" fill="currentColor" />
      <path d="M5.8 5.8l4.4 4.4M10.2 5.8l-4.4 4.4" stroke="var(--on)" strokeWidth="1.6" />
    </>
  ),
  working: <circle cx="8" cy="8" r="6.2" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2.6 2.27" strokeLinecap="butt" />,
  waiting: (
    <>
      <circle cx="8" cy="8" r="6.2" stroke="currentColor" strokeWidth="1.4" strokeDasharray="1.2 2.05" strokeLinecap="butt" />
      <circle cx="8" cy="8" r="1.5" fill="currentColor" />
    </>
  ),
  paused: (
    <>
      <circle cx="8" cy="8" r="6.2" stroke="currentColor" strokeWidth="1.4" />
      <path d="M6.5 6v4M9.5 6v4" stroke="currentColor" strokeWidth="1.5" />
    </>
  ),
  woke: (
    <>
      <circle cx="8" cy="8.8" r="5.4" fill="currentColor" />
      <path d="M8 6.2v2.8l1.7 1" stroke="var(--on)" strokeWidth="1.4" />
      <path d="M1.6 4.6l2.3-2.1M14.4 4.6l-2.3-2.1" stroke="currentColor" strokeWidth="1.6" />
    </>
  ),
  snooze: (
    <>
      <circle cx="8" cy="8.8" r="5" stroke="currentColor" strokeWidth="1.4" />
      <path d="M8 6.2v2.8l1.7 1M1.8 4.6l2.1-1.9M14.2 4.6l-2.1-1.9" stroke="currentColor" strokeWidth="1.4" />
    </>
  ),
};

const Glyph = ({ of }: { readonly of: Turn | 'snooze' }) => (
  <svg width={14} height={14} viewBox="0 0 16 16" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
    {GLYPH[of]}
  </svg>
);

const TURN: Record<Turn, { readonly word: string; readonly ink: string }> = {
  answer: { word: 'Answer', ink: 'text-(--lane-approve)' },
  approve: { word: 'Approve', ink: 'text-(--lane-approve)' },
  woke: { word: 'Woke', ink: 'text-(--lane-approve)' },
  failed: { word: 'Failed', ink: 'text-(--sev-critical)' },
  done: { word: 'Done', ink: 'text-(--health-ok)' },
  paused: { word: 'Paused', ink: 'text-muted' },
  waiting: { word: 'Waiting', ink: 'text-faint' },
  working: { word: 'Working', ink: 'text-faint' },
};

export const turnInk = (turn: Turn): string => (turn === 'working' ? 'text-accent-ink' : TURN[turn].ink);

/** A list too narrow for the words shows only their signs; a screen reader still hears them. */
export const NARROW_HIDES = '@max-[260px]:sr-only';
const STATE = 'inline-flex shrink-0 items-center gap-1.25 whitespace-nowrap font-medium text-s tabular-nums';

/** Whose move it is, as a sign and one word. `keeps` says the word even in a narrow list. */
export function TurnMark({ turn, word = TURN[turn].word, keeps = false }: { readonly turn: Turn; readonly word?: string; readonly keeps?: boolean }) {
  return (
    <span className={cn(STATE, TURN[turn].ink)}>
      <Glyph of={turn} />
      <span className={keeps ? undefined : NARROW_HIDES}>{word}</span>
    </span>
  );
}

/** What stands at a row's end: how it stands, when a snoozed one wakes, or how long since it last moved. */
export function RowEnd({ conversation: c, now, shelf }: { readonly conversation: ConversationSummary; readonly now: string; readonly shelf?: 'snoozed' | 'settled' | undefined }) {
  if (shelf === 'snoozed' && c.snoozedUntil)
    return (
      <span className={cn(STATE, 'text-muted')}>
        <Glyph of="snooze" />
        <span aria-label={isIndefiniteSnooze(c.snoozedUntil) ? 'until you wake it' : undefined}>{snoozeWakeLabel(c.snoozedUntil, { now })}</span>
      </span>
    );
  const turn = shelf ? null : chatTurn(c, now);
  if (turn) return <TurnMark turn={turn} />;
  const at = shelf === 'settled' ? (c.settledAt ?? null) : resolveActivityTimestamp(c);
  return (
    <time dateTime={at ?? undefined} className="shrink-0 text-muted text-s tabular-nums">
      {ageText(at, now)}
    </time>
  );
}

/** The mark of a space in front of its name or of one of its rows; the chats of no space have a plain one. */
export function SpaceMark({ slug, name }: { readonly slug: string; readonly name: string }) {
  if (slug !== NO_SPACE) return <SpaceTile slug={slug} name={name} small />;
  return (
    <span className="spacetile sm none" aria-hidden="true">
      <ChatIcon className="size-2.75" />
    </span>
  );
}

/** The chief of staff's own tile, in front of its row. */
export const ChiefMark = () => (
  <span className="spacetile sm chief" aria-hidden="true">
    <BriefcaseIcon className="size-3" />
  </span>
);

/** Which chat a name is of, where the name stands by itself: its space's tile and its kind, as its row in the list has them, at the size of the words it stands in. */
export function ChatMarks({ conversation: c, className }: { readonly conversation: Pick<ConversationSummary, 'day' | 'mark' | 'space'>; readonly className?: string | undefined }) {
  return (
    <span className={cn('inline-flex shrink-0 items-center gap-1 leading-none [&_.spacetile]:size-[1.2em]! [&_.spacetile]:text-[0.75em]!', className)} data-chat-marks={kindOf(c)}>
      {c.day ? (
        <span className="me-0.5 flex">
          <ChiefMark />
        </span>
      ) : (
        <>
          {c.space ? <SpaceTile slug={c.space.slug} name={c.space.name} small /> : null}
          <span role="img" aria-label={kindWords(c)} className="kindmark leading-none">
            {kindEmoji(c)}
          </span>
        </>
      )}
    </span>
  );
}

const DOT: Record<DotKind, { readonly says: string; readonly fill: string }> = {
  need: { says: 'needs you', fill: 'bg-(--warn-fill)' },
  failed: { says: 'failed', fill: 'bg-(--bad-fill)' },
  done: { says: 'has something new', fill: 'bg-(--ok-fill)' },
  work: { says: 'working', fill: 'bg-accent' },
};

/** What rows out of sight hold, as one dot; silent beside words that say it. */
export function Dot({ kind, silent = false }: { readonly kind: DotKind; readonly silent?: boolean }) {
  return <span {...(silent ? { 'aria-hidden': true } : { role: 'img', 'aria-label': DOT[kind].says })} className={cn('size-1.75 shrink-0 rounded-pill', DOT[kind].fill)} />;
}

/** How a row's title reads: strong for what is new to the person, faint for what goes on without them. */
export function titleInk(turn: Turn | null, over: { readonly shelf: boolean; readonly open: boolean }): string {
  const fresh = turn !== null && turn !== 'paused' && !isAway(turn);
  if (over.open || fresh) return cn('text-ink', fresh && 'font-[550]');
  if (over.shelf) return 'text-muted';
  return isAway(turn) ? 'text-faint' : 'text-ink2';
}

export interface RowLineProps {
  readonly conversation: ConversationSummary;
  readonly now: string;
  /** It stands outside its space, so the space's tile leads it. */
  readonly flat: boolean;
  readonly shelf?: 'snoozed' | 'settled' | undefined;
  /** The conversation on screen. */
  readonly open: boolean;
  /** Its title, when the list draws it another way: a search's words marked, or a field to rename it. */
  readonly title?: ReactNode;
  /** What stands between the title and how it stands. */
  readonly children?: ReactNode;
}

/** A conversation on one line: its space where the row stands outside it, what kind it is, its title, and how it stands. */
export function RowLine({ conversation: c, now, flat, shelf, open, title, children }: RowLineProps) {
  const turn = shelf ? null : chatTurn(c, now);
  return (
    <>
      {flat ? <span className={cn('flex shrink-0', shelf && 'opacity-88')}>{c.day ? <ChiefMark /> : <SpaceMark slug={c.space?.slug ?? NO_SPACE} name={c.space?.name ?? ''} />}</span> : null}
      {flat && c.day ? null : <KindMark conversation={c} dim={isAway(turn)} />}
      {title ?? <span className={cn('min-w-0 flex-1 truncate', titleInk(turn, { shelf: shelf !== undefined, open }))}>{rowTitle(c, false)}</span>}
      {children}
      <RowEnd conversation={c} now={now} shelf={shelf} />
    </>
  );
}
