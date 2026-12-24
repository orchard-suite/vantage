// upstream: t3code sidebar.list@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
/**
 * One conversation in the list: how it stands, its title with a search's
 * words marked, and, on hover, pin, snooze or wake, and settle. A double
 * click renames it in place. A conversation that woke from a snooze says so
 * until the person looks. The row drags to another place or section.
 */
import { memo, useState, type DragEvent, type MouseEvent } from 'react';
import type { ConversationMatch, ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { cn } from '../ui/cn.ts';
import { BotIcon, ClockIcon, CloseIcon, InboxIcon, PinIcon, SquarePenIcon, UndoIcon } from '../ui/icons.tsx';
import { Menu, MenuPopup, MenuTrigger } from '../ui/menu.tsx';
import { SharedTooltipTrigger } from '../ui/shared-tooltip.tsx';
import { ConversationHoverCard, HighlightedText, HoverCardTrigger, SearchMatchExcerpt, StatusDot } from './row-parts.tsx';
import type { ListSection } from './sections.ts';
import { resolveSnoozePresets, SnoozeMenuItems } from './snooze-menu.tsx';
import { isIndefiniteSnooze, isWokeUnseen, snoozeWakeLabel, wokeAt } from './snooze.ts';
import { findSearchTokenRanges } from './search.ts';
import { resolveStatusPill } from './status.ts';
import { SETTLED_WHY_LABEL } from './put-away.tsx';

/** What a row asks of the list. */
export type RowAct =
  | { readonly kind: 'pin' | 'unpin' | 'settle' | 'unsettle' | 'wake' | 'seen' | 'unread' | 'delete' | 'custom-snooze' }
  | { readonly kind: 'snooze'; readonly until: string }
  | { readonly kind: 'rename'; readonly title: string };

export interface RowProps {
  readonly conversation: ConversationSummary;
  readonly section: ListSection;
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

const ACTION = 'inline-flex size-5 cursor-pointer items-center justify-center rounded-xs border-0 bg-transparent text-muted hover:bg-hover hover:text-ink';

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
        <ClockIcon className="size-3" />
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
      className="min-w-0 flex-1 rounded-xs border border-accent bg-bg px-1 font-sans text-ink text-s outline-none"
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

export const ListRow = memo(function ListRow(props: RowProps) {
  const { conversation: c, section, open, selected, query, match, now, onAct } = props;
  const renaming = props.renaming;
  const pill = resolveStatusPill(c);
  const woke = section !== 'snoozed' && isWokeUnseen({ wokeAt: wokeAt(c, { now }), settled: c.settledAt !== undefined, visitedAt: c.visitedAt, endedAt: c.endedAt });
  const title = c.title || 'New conversation';
  return (
    <li className="list-none" data-conversation={c.id} data-section={section}>
      <HoverCardTrigger
        card={<ConversationHoverCard conversation={c} from={props.from} now={now} />}
        render={
          <a
            href={props.href}
            draggable={!renaming}
            data-sidebar-row
            aria-current={open ? 'page' : undefined}
            aria-selected={selected || undefined}
            className={cn('relative mx-1 flex min-h-8 min-w-0 cursor-pointer flex-col justify-center rounded-m px-2 py-1 text-ink no-underline outline-none hover:bg-hover focus-visible:shadow-(--halo)', open && 'bg-raise shadow-1', selected && 'bg-accent-soft', section === 'settled' && !open && 'text-muted')}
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
      <div className="pointer-events-none relative -mt-8 flex min-h-8 min-w-0 items-center gap-1.5 px-3">
        <StatusDot pill={pill} />
        {renaming ? (
          <span className="pointer-events-auto flex min-w-0 flex-1">
            <RenameField
              title={title}
              onDone={(next) => {
                props.onRenaming(null);
                if (next) onAct(c.id, { kind: 'rename', title: next });
              }}
            />
          </span>
        ) : (
          <span className={cn('min-w-0 flex-1 truncate text-s', pill?.kind === 'completed' || pill?.kind === 'failed' ? 'font-semibold' : 'font-normal')}>
            <HighlightedText text={title} ranges={findSearchTokenRanges(title, query)} />
          </span>
        )}
        {c.day ? <BotIcon aria-label="Chief of staff for its day" className="size-3 shrink-0 text-muted" /> : null}
        {props.hasDraft && !open ? <SquarePenIcon aria-label="Unsent words" className="size-3 shrink-0 text-muted" /> : null}
        {woke ? (
          <span className="pointer-events-auto inline-flex shrink-0 items-center gap-0.5 rounded-pill bg-accent-soft px-1.5 text-accent-ink text-xs">
            Woke
            <button type="button" aria-label="Dismiss Woke notification" className="inline-flex cursor-pointer border-0 bg-transparent p-0 text-current" onClick={() => onAct(c.id, { kind: 'seen' })}>
              <CloseIcon className="size-2.5" />
            </button>
          </span>
        ) : null}
        {section === 'snoozed' && c.snoozedUntil ? <span className="shrink-0 text-muted text-xs tabular-nums [li:hover_&]:hidden [li:focus-within_&]:hidden">{isIndefiniteSnooze(c.snoozedUntil) ? '∞' : snoozeWakeLabel(c.snoozedUntil, { now })}</span> : null}
        {section === 'settled' && c.settledWhy ? <span className="shrink-0 text-muted text-xs [li:hover_&]:hidden [li:focus-within_&]:hidden">{SETTLED_WHY_LABEL[c.settledWhy]}</span> : null}
        {section === 'pinned' ? <PinIcon aria-label="Pinned" className="size-3 shrink-0 text-muted [li:hover_&]:hidden [li:focus-within_&]:hidden" /> : null}
        {renaming ? null : (
          <span className="pointer-events-auto hidden shrink-0 items-center gap-0.5 [li:hover_&]:flex [li:focus-within_&]:flex">
            {section === 'pinned' ? (
              <RowAction label="Unpin" onClick={() => onAct(c.id, { kind: 'unpin' })}>
                <PinIcon className="size-3" />
              </RowAction>
            ) : section !== 'settled' ? (
              <RowAction label="Pin" onClick={() => onAct(c.id, { kind: 'pin' })}>
                <PinIcon className="size-3" />
              </RowAction>
            ) : null}
            {section === 'snoozed' ? (
              <RowAction label="Wake" onClick={() => onAct(c.id, { kind: 'wake' })}>
                <ClockIcon className="size-3" />
              </RowAction>
            ) : (
              <SnoozeButton id={c.id} onAct={onAct} />
            )}
            {section === 'settled' ? (
              <RowAction label="Un-settle" onClick={() => onAct(c.id, { kind: 'unsettle' })}>
                <UndoIcon className="size-3" />
              </RowAction>
            ) : (
              <RowAction label="Settle" onClick={() => onAct(c.id, { kind: 'settle' })}>
                <InboxIcon className="size-3" />
              </RowAction>
            )}
          </span>
        )}
      </div>
      {match ? (
        <div className="pointer-events-none -mt-1 px-3 pb-1">
          <SearchMatchExcerpt match={match} query={query} />
        </div>
      ) : null}
    </li>
  );
});
