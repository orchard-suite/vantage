/**
 * The menu under the dock's title: the person's chief of staff on a card of
 * its own, then their conversations as the page's list shows them (VAN-5087),
 * the pinned, then by space with what needs the person first, then the
 * snoozed and the ones put away today. A row says its item, its job, and why
 * it stands as it does on its card, which a phone shows when the row is
 * held. Under a mouse a row offers to snooze or settle, or to come back from
 * a shelf, as on the page, and the list's settle and undo keys act on the row
 * the arrow keys are on; the menu stays open for the next one. The plus on a space's name starts a new conversation in it.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CHIEF_ASKS } from '../../../hub/src/badges/firsts.ts';
import type { BadgeArt } from '../../../hub/src/badges/shown.ts';
import type { ChiefNews } from '../../../hub/src/sprout/chief-news-shape.ts';
import type { ConversationSummary } from '../../../hub/src/sprout/contract.ts';
import { dayOf } from '../../../hub/src/day.ts';
import { isKeyCommand } from '../chat/keys/keys.ts';
import { planAct } from '../chat/list/acts.ts';
import type { RowAct } from '../chat/list/list-row.tsx';
import { RowActions } from '../chat/list/row-actions.tsx';
import { ConversationHoverCard, HoverCardTrigger } from '../chat/list/row-parts.tsx';
import { longDay, partitionList } from '../chat/list/sections.ts';
import { LINE, ShelfHead, ShelfMore, SpaceGroups, type Press } from '../chat/list/space-groups.tsx';
import { RowLine } from '../chat/list/turn-mark.tsx';
import { foldRows } from '../chat/list/turns.ts';
import { UndoNotice } from '../chat/list/undo-notice.tsx';
import { useListClock } from '../chat/list/use-list-clock.ts';
import { undoStore, useListActions } from '../chat/list/use-list.ts';
import { useSpaceGroups } from '../chat/list/use-space-groups.ts';
import { useStableCallback } from '../chat/lib/use-stable-callback.ts';
import { cn } from '../chat/ui/cn.ts';
import { ChevronRightIcon, PinIcon } from '../chat/ui/icons.tsx';
import { MenuItem } from '../chat/ui/menu.tsx';
import { SharedTooltipProvider } from '../chat/ui/shared-tooltip.tsx';
import { Tooltip, TooltipPopup } from '../chat/ui/tooltip.tsx';
import { Pin } from '../kit/badge.tsx';
import { get } from '../lib/api.ts';
import { ChiefHead, NewsLines, OpenPill } from './chief-news.tsx';
import { useLongPress } from './long-press.ts';

/** What a person may ask on a day with no news: a press puts the words in the message box, for them to send. */
const FIRST_ASKS = ['Plan my day', ...CHIEF_ASKS] as const;

const TINT = 'bg-[color-mix(in_srgb,var(--leaf)_9%,var(--raise))]';
const TINT_ON = 'data-highlighted:bg-[color-mix(in_srgb,var(--leaf)_10%,transparent)]';

/** The chief of staff's card: a press on it opens today's conversation. */
function ChiefCard({ chief, news, here, onOpen, onAsk }: { readonly chief: ConversationSummary | undefined; readonly news: ChiefNews | undefined; readonly here: boolean; readonly onOpen: () => void; readonly onAsk: (words: string) => void }) {
  const quiet = chief !== undefined && news !== undefined && news.lines.length === 0;
  const asks = !chief ? FIRST_ASKS : quiet ? CHIEF_ASKS : [];
  // One thing they have not done with it yet (VAN-5101); none once they have done them all, or where badges are off.
  const { data } = useQuery({ queryKey: ['badge-try'], queryFn: ({ signal }) => get<{ try?: { art: BadgeArt; ask: string } }>('/api/v1/badges/try', signal), enabled: asks.length > 0, staleTime: 60_000, retry: false });
  const next = data?.try;
  return (
    <div className={cn('rounded-m p-1', TINT)}>
      <MenuItem onClick={onOpen} className={cn('flex-col items-stretch gap-0 p-1.5', TINT_ON)} {...(here ? { 'aria-current': 'true' as const } : {})}>
        <ChiefHead dense sub={!chief ? 'Not started today' : quiet ? 'No news yet today' : longDay(chief.day ?? dayOf())}>
          {here ? <span className="font-medium text-ok-ink text-s">Open now</span> : <OpenPill />}
        </ChiefHead>
        {news?.lines.length ? <NewsLines dense lines={news.lines} /> : null}
      </MenuItem>
      {asks.length ? (
        <div className="flex flex-wrap gap-1.5 px-1.5 pt-0.75 pb-1.5">
          {asks.map((words) => (
            <MenuItem key={words} onClick={() => onAsk(words)} className="min-h-0 rounded-pill border border-line2 bg-raise px-2.75 py-1 text-s leading-4 sm:min-h-0">
              {words}
            </MenuItem>
          ))}
        </div>
      ) : null}
      {asks.length && next ? (
        <MenuItem onClick={() => onAsk(next.ask)} className={cn('items-center gap-2 px-1.5 py-1', TINT_ON)}>
          <Pin art={next.art} size={24} />
          <span className="min-w-0 flex-1">
            <span className="block truncate">{next.ask}</span>
            <span className="block text-muted text-s">You have not tried this one</span>
          </span>
        </MenuItem>
      ) : null}
    </div>
  );
}

/** A press that changes the menu and leaves it open. */
const MenuPress: Press = (props) => <MenuItem closeOnClick={false} {...props} />;
/** A press the menu closes on. */
const MenuGo: Press = (props) => <MenuItem {...props} />;

type Shelf = 'snoozed' | 'settled';

const menuOf = (el: HTMLElement | null): HTMLElement | null => el?.closest<HTMLElement>('[role=menu]') ?? null;

/** How a row stands gives its place to the buttons while they show. */
const END_YIELDS = 'pointer-fine:[li:hover>&>:last-child]:opacity-0 pointer-fine:[li:has([data-popup-open])>&>:last-child]:opacity-0';

interface MenuRowProps {
  readonly conversation: ConversationSummary;
  readonly now: string;
  readonly here: boolean;
  readonly flat?: boolean;
  readonly shelf?: Shelf;
  readonly onOpen: (id: string) => void;
  readonly onAct: (id: string, act: RowAct) => void;
}

function MenuRow({ conversation: c, now, here, flat = false, shelf, onOpen, onAct }: MenuRowProps) {
  return (
    <li role="none" className={cn('relative list-none rounded-m', here ? '[--row:var(--press)]' : '[--row:var(--hover)]')} data-conversation={c.id}>
      <HoverCardTrigger
        side="left"
        sideOffset={10}
        card={<ConversationHoverCard conversation={c} now={now} />}
        render={
          <MenuItem onClick={() => onOpen(c.id)} className={cn(LINE, END_YIELDS, !flat && 'pl-8.5', here ? 'bg-press data-highlighted:bg-press' : 'pointer-fine:[li:hover>&]:bg-hover')} {...(here ? { 'aria-current': 'true' as const } : {})}>
            <RowLine conversation={c} now={now} flat={flat} shelf={shelf} open={here} />
          </MenuItem>
        }
      />
      <span className="pointer-events-none absolute inset-y-0 right-1 my-auto hidden h-6 items-center gap-px rounded-m bg-linear-to-r from-transparent to-(--row) to-[16px] pl-4.5 opacity-0 pointer-fine:flex has-data-popup-open:pointer-events-auto has-data-popup-open:opacity-100 [li:hover>&]:pointer-events-auto [li:hover>&]:opacity-100">
        <RowActions inMenu id={c.id} section={shelf ?? 'active'} onAct={onAct} />
      </span>
    </li>
  );
}

export interface ConversationMenuProps {
  readonly conversations: readonly ConversationSummary[];
  readonly chief: ConversationSummary | undefined;
  readonly news: ChiefNews | undefined;
  /** The conversation the dock shows; none on today's, which has its card. */
  readonly shown: string | null;
  readonly atChief: boolean;
  /** Opens a conversation; none is today's. */
  readonly onOpen: (id: string | null) => void;
  readonly onAsk: (words: string) => void;
  /** Starts a conversation in a space, by its slug; null in no space. */
  readonly onNew: (space: string | null) => void;
  /** Asks for a time of the person's own to snooze a conversation until; the menu closes for it. */
  readonly onCustomSnooze: (id: string) => void;
  /** Goes to the page of every conversation; none in a pane, which has no page to fill. */
  readonly onAll: (() => void) | undefined;
}

/** A finger held on a row brings up its card. */
interface Held {
  readonly el: HTMLElement;
  readonly conversation: ConversationSummary;
}

export function ConversationMenu({ conversations, chief, news, shown, atChief, onOpen, onAsk, onNew, onCustomSnooze, onAll }: ConversationMenuProps) {
  const now = useListClock(conversations);
  const list = useMemo(() => partitionList(conversations, now), [conversations, now]);
  const groups = useSpaceGroups(list.active, now, shown);
  const settled = useMemo(() => list.settled.filter((c) => dayOf(c.settledAt) >= dayOf(now)), [list.settled, now]);
  const [open, setOpen] = useState<Readonly<Record<Shelf, boolean>>>({ snoozed: false, settled: true });
  const [more, setMore] = useState(false);
  const [held, setHeld] = useState<Held | null>(null);
  const hold = useLongPress('[data-conversation]', (el) => {
    const c = conversations.find((x) => x.id === el.dataset['conversation']);
    setHeld(c ? { el, conversation: c } : null);
  });

  // The next touch puts away what a hold brought up.
  useEffect(() => {
    if (!held) return;
    const away = () => setHeld(null);
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, [held]);

  const { change } = useListActions();
  const rows = useRef<HTMLDivElement>(null);
  const act = (id: string, a: RowAct): void => {
    if (a.kind === 'custom-snooze') return onCustomSnooze(id);
    const plan = planAct(a);
    if (!plan) return;
    void change([{ id, change: plan.change }], plan.undo);
    // The keys were on the row or its buttons, which leave with it: the menu takes them back.
    requestAnimationFrame(() => {
      const menu = menuOf(rows.current);
      if (!menu?.contains(document.activeElement)) menu?.focus({ preventScroll: true });
    });
  };
  const keys = useStableCallback((e: KeyboardEvent): void => {
    if (e.repeat) return;
    if (isKeyCommand(e, 'thread.undo')) {
      if (undoStore.getNotice() === null) return;
      void undoStore.undoLatest();
    } else if (isKeyCommand(e, 'thread.settle')) {
      const at = (e.target as Element).closest<HTMLElement>('[data-conversation]');
      const c = conversations.find((x) => x.id === at?.dataset['conversation']);
      if (!at || !c) return;
      // The row leaves its place, so the keys go on to the next one first.
      const items = [...(rows.current?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? [])];
      const i = items.findIndex((el) => at.contains(el));
      (items[i + 1] ?? items[i - 1])?.focus();
      act(c.id, { kind: c.settledAt ? 'unsettle' : 'settle' });
    } else return;
    e.preventDefault();
    e.stopPropagation();
  });
  // The menu itself holds the keys whenever the pointer is on no row, so they are heard there.
  useEffect(() => {
    const menu = menuOf(rows.current);
    menu?.addEventListener('keydown', keys);
    return () => menu?.removeEventListener('keydown', keys);
  }, [keys]);
  const row = (c: ConversationSummary, more: { readonly flat?: boolean; readonly shelf?: Shelf } = {}) => <MenuRow key={c.id} conversation={c} now={now} here={c.id === shown} onOpen={onOpen} onAct={act} {...more} />;
  const fold = (shelf: Shelf) => setOpen((o) => ({ ...o, [shelf]: !o[shelf] }));
  const today = foldRows(settled, more, shown);
  return (
    <SharedTooltipProvider>
      <div ref={rows} className="@container min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-1.25 [--on:var(--raise)] [scrollbar-width:thin] [-webkit-touch-callout:none]" {...hold} {...groups.hold}>
        <ChiefCard chief={chief} news={news} here={atChief} onOpen={() => onOpen(null)} onAsk={onAsk} />
        {list.pinned.length ? (
          <div className="mt-2.5">
            <div className="flex min-h-11 items-center gap-2 px-2 font-semibold text-ink text-m md:min-h-7.5">
              <PinIcon className="size-3.5 shrink-0" />
              Pinned
            </div>
            <ul role="group" aria-label="Pinned" className="m-0 flex flex-col p-0">
              {list.pinned.map((c) => row(c, { flat: true }))}
            </ul>
          </div>
        ) : null}
        <SpaceGroups inMenu list={groups} now={now} press={MenuPress} add={MenuGo} row={(c) => row(c)} onNew={onNew} />
        {list.snoozed.length || settled.length ? (
          <div className="-mx-1.25 mt-2.5 border-line border-t px-1.25 pt-1.5">
            {list.snoozed.length ? (
              <>
                <ShelfHead label="Snoozed" count={list.snoozed.length} open={open.snoozed} press={MenuPress} onToggle={() => fold('snoozed')} />
                <ul role="group" aria-label="Snoozed" className="m-0 flex flex-col p-0">
                  {open.snoozed ? list.snoozed.map((c) => row(c, { flat: true, shelf: 'snoozed' })) : null}
                </ul>
              </>
            ) : null}
            {settled.length ? (
              <>
                <ShelfHead label="Settled today" count={settled.length} open={open.settled} press={MenuPress} onToggle={() => fold('settled')} />
                {open.settled ? (
                  <>
                    <ul role="group" aria-label="Settled today" className="m-0 flex flex-col p-0">
                      {today.seen.map((c) => row(c, { flat: true, shelf: 'settled' }))}
                    </ul>
                    {more || today.hidden.length ? (
                      <ShelfMore press={MenuPress} open={more} onClick={() => setMore((m) => !m)}>
                        {more ? 'Show less' : `Show ${today.hidden.length} more`}
                      </ShelfMore>
                    ) : null}
                  </>
                ) : null}
              </>
            ) : null}
          </div>
        ) : null}
      </div>
      <UndoNotice
        store={undoStore}
        act={(undo, label) => (
          <MenuItem closeOnClick={false} className="min-h-11 w-auto gap-1 px-1 py-0 text-accent-ink text-s sm:min-h-11 md:min-h-6" onClick={undo}>
            {label}
          </MenuItem>
        )}
      />
      {onAll ? (
        <MenuItem className="min-h-11.5 shrink-0 justify-between rounded-none border-line border-t px-3.25 text-ink2 sm:min-h-11.5 md:min-h-9.5" onClick={onAll}>
          All conversations <ChevronRightIcon className="size-3" />
        </MenuItem>
      ) : null}
      {held ? (
        <Tooltip open>
          <TooltipPopup anchor={held.el} side="bottom" align="center" variant="glass" className="max-w-80 text-left whitespace-normal">
            <ConversationHoverCard conversation={held.conversation} now={now} />
          </TooltipPopup>
        </Tooltip>
      ) : null}
    </SharedTooltipProvider>
  );
}
