// upstream: t3code sidebar.list@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
/**
 * One conversation in the list: a dot when something in it is new, its
 * whole title with a search's words marked, how it stands when that needs
 * words, and, on hover, pin, snooze or wake, and settle. A conversation for
 * a day, where Sprout is the chief of staff, has a briefcase in front. A
 * double click renames it in place. A conversation that woke from a snooze says so
 * until the person looks. The row drags to another place or section.
 */
import { memo, useState, type DragEvent, type MouseEvent } from 'react';
import type { ConversationMatch, ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { dayOf } from '../../../../hub/src/day.ts';
import { cn } from '../ui/cn.ts';
import { BriefcaseIcon, ClockIcon, CloseIcon, InboxIcon, PinIcon, SquarePenIcon, UndoIcon } from '../ui/icons.tsx';
import { Menu, MenuPopup, MenuTrigger } from '../ui/menu.tsx';
import { SharedTooltipTrigger } from '../ui/shared-tooltip.tsx';
import { ConversationHoverCard, HighlightedText, HoverCardTrigger, SearchMatchExcerpt, StatusDot } from './row-parts.tsx';
import { longDay, type ListSection } from './sections.ts';
import { resolveSnoozePresets, SnoozeMenuItems } from './snooze-menu.tsx';
import { isIndefiniteSnooze, isWokeUnseen, snoozeWakeLabel, wokeAt } from './snooze.ts';
import { findSearchTokenRanges } from './search.ts';
import { resolveStatusPill, type StatusKind } from './status.ts';
import { SETTLED_WHY_LABEL } from './put-away.tsx';

/** What a row asks of the list. */
export type RowAct =
  | { readonly kind: 'pin' | 'unpin' | 'settle' | 'unsettle' | 'wake' | 'seen' | 'unread' | 'delete' | 'custom-snooze' }
  | { readonly kind: 'snooze'; readonly until: string }
  | { readonly kind: 'rename'; readonly title: string };

export interface RowProps {
  readonly conversation: ConversationSummary;
  readonly section: ListSection;
  /** It stands for today, at the top of the list. */
  readonly chief?: boolean;
  /** The conversation on screen. */
  readonly open: boolean;
  readonly selected: boolean;
  readonly query: string;
  readonly match?: ConversationMatch | undefined;
  /** The title of the conversation it was forked from. */
  readonly from?: string | undefined;
  readonly hasDraft: boolean;
  /** Its title is being edited in place. */
  readonly renaming: boolean;
  readonly onRenaming: (id: string | null) => void;
  readonly now: string;
  readonly href: string;
  readonly onOpen: (id: string, event: MouseEvent) => void;
  readonly onAct: (id: string, act: RowAct) => void;
  readonly onMenu: (id: string, x: number, y: number) => void;
  readonly onDragStart: (id: string, event: DragEvent) => void;
}

const ACTION = 'inline-flex size-5 cursor-pointer items-center justify-center rounded-xs border-0 bg-transparent text-ink2 hover:bg-press hover:text-ink';

function RowAction({ label, onClick, children }: { readonly label: string; readonly onClick: () => void; readonly children: React.ReactNode }) {
  return (
    <SharedTooltipTrigger
      render={
        <button
          type="button"
          aria-label={label}
          className={ACTION}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onClick();
          }}
        />
      }
      label={label}
    >
      {children}
    </SharedTooltipTrigger>
  );
}

function SnoozeButton({ id, onAct }: { readonly id: string; readonly onAct: RowProps['onAct'] }) {
  const [presets, setPresets] = useState(() => resolveSnoozePresets(new Date()));
  return (
    <Menu onOpenChange={(open) => open && setPresets(resolveSnoozePresets(new Date()))}>
      <SharedTooltipTrigger render={<MenuTrigger aria-label="Snooze conversation" className={ACTION} onClick={(e) => e.stopPropagation()} />} label="Snooze">
        <ClockIcon className="size-3.25" />
      </SharedTooltipTrigger>
      <MenuPopup align="start">
        <SnoozeMenuItems presets={presets} onPick={(until) => onAct(id, { kind: 'snooze', until })} onCustom={() => onAct(id, { kind: 'custom-snooze' })} />
      </MenuPopup>
    </Menu>
  );
}

function RenameField({ title, onDone }: { readonly title: string; readonly onDone: (title: string | null) => void }) {
  const [value, setValue] = useState(title);
  return (
    <input
      aria-label="Conversation title"
      className="min-w-0 flex-1 rounded-xs border border-accent bg-bg px-1 font-sans text-ink text-m outline-none"
      value={value}
      autoFocus
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setValue(e.currentTarget.value)}
      onClick={(e) => e.preventDefault()}
      onBlur={() => onDone(value.trim() && value.trim() !== title ? value.trim() : null)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') onDone(value.trim() && value.trim() !== title ? value.trim() : null);
        if (e.key === 'Escape') onDone(null);
      }}
    />
  );
}

/** A chief of staff's title as the hub gives it: the row says the day under it, so the title is what is left. A renamed one keeps its name. */
const CHIEF_TITLE = /^Chief of staff, .+$/s;
export const CHIEF = 'Chief of staff';
/** The item's key in front of a conversation opened on it. The hover card and a search still say it. */
const ITEM_KEY = /^[A-Z][A-Z0-9]*-\d+: (?=\S)/;

/** What a row calls its conversation: a search shows the whole title, since it may have found the key. */
export function rowTitle(c: Pick<ConversationSummary, 'title' | 'day'>, searching: boolean): string {
  if (!c.title) return 'New conversation';
  if (searching) return c.title;
  return c.day ? c.title.replace(CHIEF_TITLE, CHIEF) : c.title.replace(ITEM_KEY, '');
}

/** The states a row says in words; a new answer is only a dot. */
const SAID: ReadonlySet<StatusKind> = new Set(['waiting', 'working', 'failed']);

/** The row's place at its front: a dot when something is new, or the chief of staff's briefcase. */
function Gutter({ className, silent, children }: { readonly className?: string; readonly silent?: boolean; readonly children?: React.ReactNode }) {
  return <span aria-hidden={silent || undefined} className={cn('flex w-4 shrink-0 items-center justify-center self-start', className)}>{children}</span>;
}

const ROW = 'pointer-events-none relative flex min-w-0 gap-2 px-2 text-m leading-[18px]';

export const ListRow = memo(function ListRow(props: RowProps) {
  const { conversation: c, section, open, selected, query, match, now, onAct, chief = false } = props;
  const renaming = props.renaming;
  const pill = resolveStatusPill(c);
  const woke = section !== 'snoozed' && isWokeUnseen({ wokeAt: wokeAt(c, { now }), settled: c.settledAt !== undefined, visitedAt: c.visitedAt, endedAt: c.endedAt });
  const title = rowTitle(c, query !== '');
  const settled = section === 'settled';
  const said = pill && SAID.has(pill.kind) ? <span className={pill.colorClass}>{pill.label}</span> : null;
  const day = c.day && !chief ? longDay(c.day, dayOf(now)) : null;
  const why = settled && c.settledWhy && !c.day ? SETTLED_WHY_LABEL[c.settledWhy] : null;
  return (
    <li className={cn('relative mx-1 list-none rounded-m [--row:var(--hover)]', open && '[--row:var(--raise)]')} data-conversation={c.id} data-section={section}>
      <HoverCardTrigger
        card={<ConversationHoverCard conversation={c} from={props.from} now={now} />}
        render={
          <a
            href={props.href}
            draggable={!renaming}
            data-sidebar-row
            aria-label={c.title || 'New conversation'}
            aria-current={open ? 'page' : undefined}
            aria-selected={selected || undefined}
            className={cn('absolute inset-0 cursor-pointer rounded-m no-underline outline-none focus-visible:shadow-(--halo)', open ? 'bg-raise ring-1 ring-line' : '[li:hover>&]:bg-hover', selected && 'bg-accent-soft')}
            onClick={(e) => props.onOpen(c.id, e)}
            onDoubleClick={(e) => {
              e.preventDefault();
              props.onRenaming(c.id);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              props.onMenu(c.id, e.clientX, e.clientY);
            }}
            onDragStart={(e) => props.onDragStart(c.id, e)}
          />
        }
      />
      <div className={cn(ROW, chief ? 'items-center py-2' : 'pt-1.25 pb-1.5')}>
        <Gutter silent={said !== null && !c.day} className={cn('h-4.5', chief ? 'text-(--leaf)' : 'text-muted')}>{c.day ? <BriefcaseIcon aria-label={chief ? undefined : CHIEF} className={chief ? 'size-4' : 'size-3.5'} /> : <StatusDot pill={pill} />}</Gutter>
        <div className="min-w-0 flex-1">
          {renaming ? (
            <span className="pointer-events-auto flex min-w-0">
              <RenameField
                title={c.title || 'New conversation'}
                onDone={(next) => {
                  props.onRenaming(null);
                  if (next) onAct(c.id, { kind: 'rename', title: next });
                }}
              />
            </span>
          ) : (
            <span className={cn('block wrap-anywhere', chief ? 'font-semibold text-ink' : settled ? 'text-muted' : pill ? 'font-medium text-ink' : 'text-ink2')}>
              <HighlightedText text={title} ranges={findSearchTokenRanges(title, query)} />
            </span>
          )}
          {!chief && (said || day || why) ? (
            <span className="mt-px flex gap-2 text-muted text-xs leading-4">
              {said}
              {day ? <span>{day}</span> : null}
              {why ? <span>{why}</span> : null}
            </span>
          ) : null}
          {match ? <SearchMatchExcerpt match={match} query={query} /> : null}
        </div>
        {props.hasDraft && !open ? <SquarePenIcon aria-label="Unsent words" className="mt-0.75 size-3 shrink-0 text-muted" /> : null}
        {woke ? (
          <span className="pointer-events-auto z-1 inline-flex shrink-0 items-center gap-0.5 self-start rounded-pill bg-accent-soft px-1.5 text-accent-ink text-xs">
            Woke
            <button type="button" aria-label="Dismiss Woke notification" className="inline-flex cursor-pointer border-0 bg-transparent p-0 text-current" onClick={() => onAct(c.id, { kind: 'seen' })}>
              <CloseIcon className="size-2.5" />
            </button>
          </span>
        ) : null}
        {section === 'snoozed' && c.snoozedUntil ? <span className="shrink-0 text-muted text-xs leading-4.5 tabular-nums">{isIndefiniteSnooze(c.snoozedUntil) ? '∞' : snoozeWakeLabel(c.snoozedUntil, { now })}</span> : null}
        {chief ? <span className="shrink-0 text-muted text-xs leading-4">{said ?? 'Today'}</span> : null}
        {c.day && !said ? <StatusDot pill={pill} className={chief ? undefined : 'h-4.5 self-start'} /> : null}
      </div>
      {renaming ? null : (
        <span className="pointer-events-none absolute top-1 right-1.5 flex items-center gap-0.5 rounded-m bg-linear-to-r from-transparent to-(--row) to-[14px] pl-3.5 opacity-0 [li:focus-within>&]:pointer-events-auto [li:focus-within>&]:opacity-100 [li:hover>&]:pointer-events-auto [li:hover>&]:opacity-100">
          {section === 'pinned' ? (
            <RowAction label="Unpin" onClick={() => onAct(c.id, { kind: 'unpin' })}>
              <PinIcon className="size-3.25" />
            </RowAction>
          ) : settled ? null : (
            <RowAction label="Pin" onClick={() => onAct(c.id, { kind: 'pin' })}>
              <PinIcon className="size-3.25" />
            </RowAction>
          )}
          {section === 'snoozed' ? (
            <RowAction label="Wake" onClick={() => onAct(c.id, { kind: 'wake' })}>
              <ClockIcon className="size-3.25" />
            </RowAction>
          ) : (
            <SnoozeButton id={c.id} onAct={onAct} />
          )}
          {settled ? (
            <RowAction label="Un-settle" onClick={() => onAct(c.id, { kind: 'unsettle' })}>
              <UndoIcon className="size-3.25" />
            </RowAction>
          ) : (
            <RowAction label="Settle" onClick={() => onAct(c.id, { kind: 'settle' })}>
              <InboxIcon className="size-3.25" />
            </RowAction>
          )}
        </span>
      )}
    </li>
  );
});

/** The chief of staff's place before the day's first message: it opens the chat whose first message makes the day's conversation. */
export function ChiefNotStarted({ open, onOpen }: { readonly open: boolean; readonly onOpen: () => void }) {
  return (
    <button type="button" aria-current={open ? 'page' : undefined} className={cn('mx-1 flex cursor-pointer items-center gap-2 rounded-m border-0 bg-transparent px-2 py-2 text-left font-sans text-ink text-m leading-[18px] outline-none focus-visible:shadow-(--halo)', open ? 'bg-raise ring-1 ring-line' : 'hover:bg-hover')} onClick={onOpen}>
      <Gutter className="h-4.5 text-muted">
        <BriefcaseIcon className="size-4" />
      </Gutter>
      <span className="flex-1 font-medium">{CHIEF}</span>
      <span className="shrink-0 text-muted text-xs">Not started today</span>
    </button>
  );
}
