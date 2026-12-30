// upstream: t3code sidebar.hover@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
/**
 * The small parts of a row in a conversation list: the card a hovered row
 * shows, which says all the row's one line leaves out, and the words a
 * search found marked in place. The card is drawn by the shared tooltip, so
 * a long list mounts none.
 */
import type { ReactElement, ReactNode } from 'react';
import type { ChatMark, ChatWork, ConversationMatch, ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { atText, dayOf, minuteText } from '../../../../hub/src/day.ts';
import { SHARED_PLACE } from '../../../../hub/src/sprout/abilities.ts';
import { claudeName } from '../../../../hub/src/sprout/model-name.ts';
import { ClaudeMark } from '../ui/claude-mark.tsx';
import { cn } from '../ui/cn.ts';
import { BrainIcon, ComputerIcon } from '../ui/icons.tsx';
import { SharedTooltipTrigger } from '../ui/shared-tooltip.tsx';
import { findSearchTokenRanges, splitSearchText, type SearchRange } from './search.ts';
import { effectiveSnoozed, isIndefiniteSnooze } from './snooze.ts';
import { SETTLED_WHY_LABEL } from './put-away.tsx';
import { rowTitle } from './mark.ts';
import { resolveActivityTimestamp } from './sort.ts';
import { kindEmoji, kindWords, SpaceMark, turnInk } from './turn-mark.tsx';
import { ageText, chatTurn, type Turn } from './turns.ts';
import { agentName } from '../state/agent-name.ts';
import { useSproutPersonas } from '../composer/persona-picker.tsx';
import { appOf } from '../composer/runs-on.tsx';
import { modelOf, useSproutModels } from '../model/use-models.ts';

const HOVER_CARD_CLASS_NAME = 'max-w-80 text-left whitespace-normal';

/** A hover card on `render`, drawn by the shared tooltip so a list of rows mounts none. */
export function HoverCardTrigger({ card, render, side = 'right', align = 'start', sideOffset = 4 }: { readonly card: ReactNode; readonly render: ReactElement; readonly side?: 'right' | 'left' | 'top' | 'bottom'; readonly align?: 'start' | 'center' | 'end'; readonly sideOffset?: number }) {
  return <SharedTooltipTrigger render={render} label={card} side={side} align={align} sideOffset={sideOffset} variant="glass" className={HOVER_CARD_CLASS_NAME} />;
}

/** The job a conversation was opened for, as a small outlined tag (VAN-5087). */
export function MarkTag({ children }: { readonly children: ReactNode }) {
  return <span className="whitespace-nowrap rounded-xs border border-line2 bg-raise px-1.25 font-medium text-ink2 text-xs leading-4">{children}</span>;
}

/** The mark of a conversation opened on an item, wherever the conversation is named: its job, then the item's key. */
export function Mark({ mark }: { readonly mark: ChatMark }) {
  return (
    <>
      {mark.tag ? <MarkTag>{mark.tag}</MarkTag> : null}
      <span className="whitespace-nowrap font-mono text-muted text-xs leading-4">{mark.key}</span>
    </>
  );
}

const today = (at: string, now: string): string => (dayOf(at) === dayOf(now) ? minuteText(at) : atText(at, dayOf(now)));

/** How it stands, in a sentence. */
function stands(c: ConversationSummary, turn: Turn): string {
  const needs = c.mark?.stand?.kind === 'paused' ? c.mark.stand.needs : undefined;
  const says: Record<Turn, string> = {
    answer: 'Needs your answer',
    approve: 'Needs your approval',
    failed: 'The last turn failed',
    woke: 'Back from its snooze',
    working: 'Working',
    done: 'Finished since you last looked',
    paused: 'Paused',
    waiting: 'Waits on someone else',
  };
  return needs ? `${says[turn]}, needs ${needs}` : says[turn];
}

/** Why it is on a shelf: who put it there and when, or when it comes back. */
function shelved(c: ConversationSummary, now: string): readonly string[] {
  if (c.settledAt) {
    const m = c.mark;
    const why = m?.finished ? `${m.tag ?? 'The work'} finished ${today(m.finished.at, now)}. The item is ${m.finished.now}.` : c.settledWhy ? `Put away by Sprout ${today(c.settledAt, now)}: ${SETTLED_WHY_LABEL[c.settledWhy].toLowerCase()}` : `You settled it ${today(c.settledAt, now)}`;
    return [why, ...(m?.goesAt ? [`Goes away ${atText(m.goesAt, dayOf(now))}`] : [])];
  }
  if (!c.snoozedUntil || !effectiveSnoozed(c, { now })) return [];
  return [isIndefiniteSnooze(c.snoozedUntil) ? 'Snoozed until you wake it' : `Snoozed until ${today(c.snoozedUntil, now)}`];
}

/** A line of the card with its mark before it: the marks stand in one column, so the words start at one edge. */
function MarkedLine({ mark, children }: { readonly mark: ReactNode; readonly children: ReactNode }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <span className="grid w-4 shrink-0 place-items-center">{mark}</span>
      <span className="min-w-0 truncate">{children}</span>
    </span>
  );
}

/** The person's own machine it runs on, and the app it runs in there; nothing on the shared host, where a conversation runs unless its person picked a machine. */
function RunsHere({ conversation: c }: { readonly conversation: ConversationSummary }) {
  if (!c.host || c.host === SHARED_PLACE) return null;
  const app = appOf(c.template);
  return (
    <MarkedLine mark={<ComputerIcon className="size-3.5" />}>
      {c.host}
      {app ? ` · ${app}` : ''}
    </MarkedLine>
  );
}

/** The model with its version: the one its last turn ran on, or before its first the one its person picked. */
function ModelLine({ conversation: c }: { readonly conversation: ConversationSummary }) {
  if (c.ran) return <ModelNamed claude={claudeName(c.ran)} other={c.ran} />;
  return c.model ? <PickedModel picked={c.model} /> : null;
}

function PickedModel({ picked }: { readonly picked: string }) {
  return <ModelNamed claude={modelOf(useSproutModels().models, picked)?.name} other={picked} />;
}

function ModelNamed({ claude, other }: { readonly claude: string | undefined; readonly other: string }) {
  return <MarkedLine mark={claude ? <ClaudeMark className="size-3.5" /> : <BrainIcon className="size-3.5" />}>{claude ?? other}</MarkedLine>;
}

const WORK_STANDS: Record<ChatWork['stand'], string> = { answer: 'Needs your answer', approval: 'Needs your approval', working: 'Working', waiting: 'Goes on without you', done: 'Finished' };

/** The work the conversation started, each piece by its title and how it stands. */
function StartedWork({ work }: { readonly work: readonly ChatWork[] }) {
  return work.map((w) => (
    <span key={w.key} className="wrap-anywhere">
      <code className="font-mono text-xs">{w.key}</code> {w.title}. {WORK_STANDS[w.stand]}
    </span>
  ));
}

/** All a conversation's one line leaves out: its whole title, what it is for, its item and space, the machine and the model it runs on, how it stands and why, the work it started, and when it began and last moved. */
export function ConversationHoverCard({ conversation: c, from, now }: { readonly conversation: ConversationSummary; readonly from?: string | undefined; readonly now: string }) {
  const lines = shelved(c, now);
  const turn = lines.length ? null : chatTurn(c, now);
  const moved = resolveActivityTimestamp(c);
  return (
    <div className="grid w-64 max-w-full gap-1.25 px-1 py-1.75 text-muted text-s leading-4.5">
      <b className="wrap-anywhere font-[550] text-ink text-m">{rowTitle(c, false)}</b>
      <MarkedLine mark={kindEmoji(c)}>
        {kindWords(c)}
        {c.mark ? (
          <>
            {' · '}
            <code className="font-mono text-xs">{c.mark.key}</code>
          </>
        ) : null}
      </MarkedLine>
      {c.space ? <MarkedLine mark={<SpaceMark slug={c.space.slug} name={c.space.name} />}>{c.space.name}</MarkedLine> : null}
      <RunsHere conversation={c} />
      <ModelLine conversation={c} />
      {turn ? <span className={cn('font-medium', turnInk(turn))}>{stands(c, turn)}</span> : null}
      {c.work ? <StartedWork work={c.work} /> : null}
      {lines.map((line) => (
        <span key={line}>{line}</span>
      ))}
      {moved ? <span>Last moved {ageText(moved, now) === 'now' ? 'just now' : `${ageText(moved, now)} ago`}</span> : null}
      <span>Started {today(c.createdAt, now)}</span>
      {from ? <span>Forked from {from}</span> : null}
    </div>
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
export function SearchMatchExcerpt({ match, query, at }: { readonly at: ConversationSummary; readonly match: ConversationMatch; readonly query: string }) {
  const isUser = match.source === 'user';
  const agent = agentName(useSproutPersonas(), at);
  return (
    <span className="block truncate text-muted text-xs">
      <span className={isUser ? 'text-accent-ink' : 'text-ok-ink'}>{isUser ? 'You:' : `${agent}:`}</span> <HighlightedText text={match.snippet} ranges={findSearchTokenRanges(match.snippet, query)} />
    </span>
  );
}
