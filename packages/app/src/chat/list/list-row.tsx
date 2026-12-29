// upstream: t3code sidebar.list@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
/**
 * One conversation in the page's list, on one line: its space where it
 * stands outside it, what kind it is, its title cut to fit, and how it
 * stands or how long since it moved. All the line leaves out is on its card.
 * On hover it offers to snooze or settle, or to come back from a shelf. A
 * double click renames it in place, a right click opens its menu, which
 * holds the rest, such as Pin, and it drags to the pins, the settled, or
 * back among the spaces.
 */
import { memo, useState, type DragEvent, type MouseEvent } from 'react';
import type { ConversationMatch, ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { cn } from '../ui/cn.ts';
import { CheckIcon, ClockIcon, SquarePenIcon, UndoIcon } from '../ui/icons.tsx';
import { Menu, MenuPopup, MenuTrigger } from '../ui/menu.tsx';
import { SharedTooltipTrigger } from '../ui/shared-tooltip.tsx';
import { reasonIn } from '../../frame/chief-news.tsx';
import { useChiefNews } from '../../frame/use-chief-news.ts';
import { CHIEF, rowTitle } from './mark.ts';
import { ConversationHoverCard, HighlightedText, HoverCardTrigger, SearchMatchExcerpt } from './row-parts.tsx';
import type { ListSection } from './sections.ts';
import { findSearchTokenRanges } from './search.ts';
import { resolveSnoozePresets, SnoozeMenuItems } from './snooze-menu.tsx';
import { ChiefMark, RowEnd, RowLine, titleInk, TurnMark } from './turn-mark.tsx';
import { chatTurn } from './turns.ts';

/** What a row asks of the list. */
export type RowAct =
  | { readonly kind: 'pin' | 'unpin' | 'settle' | 'unsettle' | 'wake' | 'seen' | 'unread' | 'delete' | 'custom-snooze' | 'pick-space' }
  | { readonly kind: 'snooze'; readonly until: string }
  | { readonly kind: 'move'; readonly space: string | null }
  | { readonly kind: 'rename'; readonly title: string };

export interface RowProps {
  readonly conversation: ConversationSummary;
  readonly section: ListSection;
  /** It stands under its own space's name, which says the space for it. */
  readonly inSpace?: boolean;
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

const ACTION = 'inline-flex size-6 cursor-pointer items-center justify-center rounded-xs border-0 bg-transparent text-ink2 hover:bg-press hover:text-ink';

/** A button's name shows past the end of its row, so it never covers the row above, whose buttons come next. Each offset is how far that button stands from there. */
const TIP = { last: { side: 'right', sideOffset: 8 }, first: { side: 'right', sideOffset: 33 } } as const;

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
      {...TIP.last}
    >
      {children}
    </SharedTooltipTrigger>
  );
}

function SnoozeButton({ id, onAct }: { readonly id: string; readonly onAct: RowProps['onAct'] }) {
  const [presets, setPresets] = useState(() => resolveSnoozePresets(new Date()));
  return (
    <Menu onOpenChange={(open) => open && setPresets(resolveSnoozePresets(new Date()))}>
      <SharedTooltipTrigger render={<MenuTrigger aria-label="Snooze conversation" className={ACTION} onClick={(e) => e.stopPropagation()} />} label="Snooze" {...TIP.first}>
        <ClockIcon className="size-3.5" />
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
      className="min-w-0 flex-1 rounded-xs border border-accent bg-bg px-1 py-0.5 font-normal font-sans text-ink text-m outline-none"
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

/** How a row stands gives its place to the buttons while they show; a screen reader still hears it. */
const END_YIELDS = '[li:focus-within>&>:last-child]:opacity-0 [li:hover>&>:last-child]:opacity-0';
const LINE = 'pointer-events-none relative flex min-w-0 items-center gap-2 px-2 text-m';

/** The link under a row, which opens its conversation, shows its card, and takes its clicks, drags, and keys. */
function RowLink({ row: props, turnedOff }: { readonly row: RowProps; readonly turnedOff: boolean }) {
  const { conversation: c, open, selected } = props;
  return (
    <HoverCardTrigger
      card={<ConversationHoverCard conversation={c} from={props.from} now={props.now} />}
      render={
        <a
          href={props.href}
          draggable={!turnedOff}
          data-sidebar-row
          aria-label={c.title || 'New conversation'}
          aria-current={open ? 'page' : undefined}
          aria-selected={selected || undefined}
          className={cn('absolute inset-0 cursor-pointer rounded-m no-underline outline-none focus-visible:shadow-(--halo)', open ? 'bg-raise ring-1 ring-line2 ring-inset' : '[li:hover>&]:bg-hover', selected && 'bg-accent-soft')}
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
  );
}

/** A row's title while it is edited, or while a search marks what it found; none when the line draws it. */
function titleOf(props: RowProps): React.ReactNode {
  const { conversation: c, section, open, query, now } = props;
  if (props.renaming)
    return (
      <span className="pointer-events-auto flex min-w-0 flex-1">
        <RenameField
          title={c.title || 'New conversation'}
          onDone={(next) => {
            props.onRenaming(null);
            if (next) props.onAct(c.id, { kind: 'rename', title: next });
          }}
        />
      </span>
    );
  if (!query) return undefined;
  const title = rowTitle(c, true);
  const shelf = section === 'snoozed' || section === 'settled';
  return (
    <span className={cn('min-w-0 flex-1 truncate', titleInk(shelf ? null : chatTurn(c, now), { shelf, open }))}>
      <HighlightedText text={title} ranges={findSearchTokenRanges(title, query)} />
    </span>
  );
}

const Draft = () => <SquarePenIcon aria-label="Unsent words" className="size-3 shrink-0 text-muted" />;

export const ListRow = memo(function ListRow(props: RowProps) {
  const { conversation: c, section, open, query, match, now, onAct, inSpace = false } = props;
  const shelf = section === 'snoozed' || section === 'settled' ? section : undefined;
  return (
    <li className={cn('relative list-none rounded-m [--row:var(--hover)]', open && '[--row:var(--raise)]')} data-conversation={c.id} data-section={section}>
      <RowLink row={props} turnedOff={props.renaming} />
      <div className={cn(LINE, 'min-h-7.5', inSpace && 'pl-8.5', !props.renaming && END_YIELDS)}>
        <RowLine conversation={c} now={now} flat={!inSpace} shelf={shelf} open={open} title={titleOf(props)}>
          {props.hasDraft && !open ? <Draft /> : null}
        </RowLine>
      </div>
      {match ? (
        <div className="pointer-events-none relative pr-2 pb-1.5 pl-14.5">
          <SearchMatchExcerpt at={c} match={match} query={query} />
        </div>
      ) : null}
      {props.renaming ? null : (
        <span className="pointer-events-none absolute top-0.75 right-1 flex items-center gap-px rounded-m bg-linear-to-r from-transparent to-(--row) to-[16px] pl-4.5 opacity-0 [li:focus-within>&]:pointer-events-auto [li:focus-within>&]:opacity-100 [li:hover>&]:pointer-events-auto [li:hover>&]:opacity-100">
          {section === 'settled' ? (
            <RowAction label="Un-settle" onClick={() => onAct(c.id, { kind: 'unsettle' })}>
              <UndoIcon className="size-3.5" />
            </RowAction>
          ) : section === 'snoozed' ? (
            <RowAction label="Wake" onClick={() => onAct(c.id, { kind: 'wake' })}>
              <ClockIcon className="size-3.5" />
            </RowAction>
          ) : (
            <>
              <SnoozeButton id={c.id} onAct={onAct} />
              <RowAction label="Settle" onClick={() => onAct(c.id, { kind: 'settle' })}>
                <CheckIcon className="size-3.5" />
              </RowAction>
            </>
          )}
        </span>
      )}
    </li>
  );
});

/** Today's conversation with the chief of staff, always first: how many things wait on the person, else how it stands. */
export function ChiefRow(props: RowProps) {
  const { conversation: c, open, now } = props;
  const { waits } = reasonIn(useChiefNews(c), c.visitedAt);
  return (
    <li className="relative list-none rounded-m" data-conversation={c.id} data-section={props.section}>
      <RowLink row={props} turnedOff />
      <div className={cn(LINE, 'min-h-9 font-semibold text-ink')}>
        <ChiefMark />
        {titleOf(props) ?? <span className="min-w-0 flex-1 truncate">{CHIEF}</span>}
        {props.hasDraft && !open ? <Draft /> : null}
        <span className="flex shrink-0 font-normal">{waits ? <TurnMark keeps turn="answer" word={waits === 1 ? 'Answer' : `Answer ${waits}`} /> : <RowEnd conversation={c} now={now} />}</span>
      </div>
    </li>
  );
}

/** The chief of staff's place before the day's first message: it opens the chat whose first message makes the day's conversation. */
export function ChiefNotStarted({ open, onOpen }: { readonly open: boolean; readonly onOpen: () => void }) {
  return (
    <button type="button" aria-current={open ? 'page' : undefined} className={cn('flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-m px-2 text-left font-sans text-ink text-m outline-none focus-visible:shadow-(--halo)', open ? 'bg-raise ring-1 ring-line2 ring-inset' : 'hover:bg-hover')} onClick={onOpen}>
      <ChiefMark />
      <span className="min-w-0 flex-1 truncate font-semibold">{CHIEF}</span>
      <span className="shrink-0 text-muted text-s">Not started today</span>
    </button>
  );
}
