/**
 * The dock's header. Its title opens the menu of conversations: the
 * person's chief of staff on a card of its own, with what is new, then the
 * chats they used last, each with the job and the item it was opened for,
 * how it stands, and when it moved, and then the ones put away today. In any
 * other chat a briefcase stays in the header, so the chief of staff is one
 * press away with the menu shut: a count on it is what waits on the person,
 * a dot is news they have not seen. The pen starts a new conversation.
 */
import { useMemo, useRef, useState } from 'react';
import type { ChiefNews } from '../../../hub/src/sprout/chief-news-shape.ts';
import type { ConversationSummary } from '../../../hub/src/sprout/contract.ts';
import { calendarDay, dayOf, minuteText } from '../../../hub/src/day.ts';
import { CHIEF, pausedWords, rowTitle, settledWords } from '../chat/list/mark.ts';
import { Mark, MARK_LINE } from '../chat/list/row-parts.tsx';
import { longDay } from '../chat/list/sections.ts';
import { resolveStatusPill } from '../chat/list/status.ts';
import { useConversationList } from '../chat/list/use-list.ts';
import { cn } from '../chat/ui/cn.ts';
import { ChevronDownIcon, ChevronRightIcon } from '../chat/ui/icons.tsx';
import { Menu, MenuGroup, MenuGroupLabel, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from '../chat/ui/menu.tsx';
import { Icon } from '../kit/icon.tsx';
import { ChiefHead, NewsLines, OpenPill, reasonIn } from './chief-news.tsx';
import { NEW_CHAT, type DockStore } from './dock-store.ts';
import { FACE_SAYS, SproutFace, type FaceState } from './sprout-face.tsx';
import { TuneButton } from './tune-button.tsx';
import { useChiefNews } from './use-chief-news.ts';

/** How many of the person's conversations the menu lists; the rest are on Sprout's page. */
const RECENT = 8;
/** What a person may ask on a day with no news: a press puts the words in the message box, for them to send. */
const ASKS = ['What waits on me?', 'What should I do next?'] as const;
const FIRST_ASKS = ['Plan my day', ...ASKS] as const;

/** The person's newest conversations, pinned first; today's chief of staff has its card above them. */
function recent(list: readonly ConversationSummary[], today: string | undefined): readonly ConversationSummary[] {
  return list
    .filter((c) => c.side !== true && c.settledAt === undefined && c.id !== today)
    .slice()
    .sort((a, b) => Number(b.pinnedAt !== undefined) - Number(a.pinnedAt !== undefined) || b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, RECENT);
}

/** The conversations put away today, the last one first: a step that just ended is found here. */
function settledToday(list: readonly ConversationSummary[]): readonly ConversationSummary[] {
  const today = dayOf();
  return list.filter((c) => c.side !== true && c.settledAt !== undefined && dayOf(c.settledAt) >= today).sort((a, b) => b.settledAt!.localeCompare(a.settledAt!));
}

const DAY_MS = 86_400_000;

/** When a chat last moved: its minute today, its weekday within the week, else its date. */
function movedAt(at: string, today: string = dayOf()): string {
  const day = dayOf(at);
  if (day >= today) return minuteText(at);
  return Date.parse(today) - Date.parse(day) < 7 * DAY_MS ? new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`)) : calendarDay(day, today);
}

const TINT = 'bg-[color-mix(in_srgb,var(--leaf)_9%,var(--raise))]';
const TINT_ON = 'data-highlighted:bg-[color-mix(in_srgb,var(--leaf)_10%,transparent)]';

/** The chief of staff's card: a press on it opens today's conversation. */
function ChiefCard({ chief, news, here, onOpen, onAsk }: { readonly chief: ConversationSummary | undefined; readonly news: ChiefNews | undefined; readonly here: boolean; readonly onOpen: () => void; readonly onAsk: (words: string) => void }) {
  const quiet = chief !== undefined && news !== undefined && news.lines.length === 0;
  const asks = !chief ? FIRST_ASKS : quiet ? ASKS : [];
  return (
    <div className={cn('rounded-m p-1', TINT)}>
      <MenuItem onClick={onOpen} className={cn('flex-col items-stretch gap-0 p-2', TINT_ON)} {...(here ? { 'aria-current': 'true' as const } : {})}>
        <ChiefHead sub={!chief ? 'Not started today' : quiet ? 'No news yet today' : longDay(chief.day ?? dayOf())}>
          {here ? <span className="font-medium text-ok-ink text-s">Open now</span> : <OpenPill />}
        </ChiefHead>
        {news?.lines.length ? <NewsLines lines={news.lines} /> : null}
      </MenuItem>
      {asks.length ? (
        <div className="flex flex-wrap gap-1.5 px-2 pt-0.75 pb-2">
          {asks.map((words) => (
            <MenuItem key={words} onClick={() => onAsk(words)} className="min-h-0 rounded-pill border border-line2 bg-raise px-2.75 py-1 text-s leading-4 sm:min-h-0">
              {words}
            </MenuItem>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** One chat: its title whole, the job and item it was opened for, how it stands, and when it moved; one put away says when instead. */
function ChatRow({ conversation: c, here, onOpen }: { readonly conversation: ConversationSummary; readonly here: boolean; readonly onOpen: () => void }) {
  const pill = resolveStatusPill(c);
  const said = pill && pill.kind !== 'completed';
  const settled = c.settledAt !== undefined;
  const words = settled ? settledWords(c, new Date().toISOString()) : pausedWords(c.mark);
  return (
    <MenuItem onClick={onOpen} className={cn('items-start py-1.5 leading-4.5', here && 'bg-press data-highlighted:bg-press')} {...(here ? { 'aria-current': 'true' as const } : {})}>
      <span className="grid h-4.5 w-2.5 shrink-0 place-items-center">{pill ? <span aria-hidden className={cn('size-1.75 rounded-pill', pill.kind === 'waiting' || pill.kind === 'approval' ? 'bg-(--warn-fill)' : pill.dotClass)} /> : null}</span>
      <span className={cn('min-w-0 flex-1 wrap-anywhere', settled ? 'text-muted' : pill ? 'font-medium' : 'text-ink2')}>
        {c.day ? c.title : rowTitle(c, false)}
        {c.mark || said || words ? (
          <span className={MARK_LINE}>
            {c.mark ? <Mark mark={c.mark} /> : null}
            {said ? <span className={pill.colorClass}>{pill.label}</span> : words ? <span>{words}</span> : null}
          </span>
        ) : null}
        {pill && !said ? <span className="sr-only">{pill.label}</span> : null}
      </span>
      {settled ? null : (
        <time dateTime={c.updatedAt} className="shrink-0 text-muted text-s">
          {movedAt(c.updatedAt)}
        </time>
      )}
    </MenuItem>
  );
}

/** Today's settled chats, folded under one line with their count. The menu stays open as it folds. */
function SettledToday({ settled, shown, onOpen }: { readonly settled: readonly ConversationSummary[]; readonly shown: string | null; readonly onOpen: (id: string) => void }) {
  const [open, setOpen] = useState(true);
  const Chevron = open ? ChevronDownIcon : ChevronRightIcon;
  return (
    <>
      <MenuSeparator className="mx-0" />
      <MenuItem closeOnClick={false} aria-expanded={open} className="gap-1.25 text-muted text-s" onClick={() => setOpen((o) => !o)}>
        <Chevron className="size-3" />
        Settled today · {settled.length}
      </MenuItem>
      {open ? settled.slice(0, RECENT).map((c) => <ChatRow key={c.id} conversation={c} here={c.id === shown} onOpen={() => onOpen(c.id)} />) : null}
    </>
  );
}

/** The way back to the chief of staff from any other chat, and whether there is a reason to take it. */
function ChiefButton({ news, seen, onOpen }: { readonly news: ChiefNews | undefined; readonly seen: string | undefined; readonly onOpen: () => void }) {
  const { waits, fresh } = reasonIn(news, seen);
  const says = waits ? `${CHIEF}: ${waits} ${waits === 1 ? 'thing waits' : 'things wait'} on you` : fresh ? `${CHIEF}: news` : CHIEF;
  return (
    <button type="button" className="ib chief" aria-label={says} title={says} onClick={onOpen}>
      <Icon name="briefcase" size={16} />
      {waits ? <span className="chief-n">{waits}</span> : fresh ? <span className="chief-new" /> : null}
    </button>
  );
}

export interface DockHeaderProps {
  /** The conversation on screen; none is a chat with no message yet. */
  readonly shown: string | null;
  /** The dock stands on today's conversation, made or not. */
  readonly forToday: boolean;
  readonly chief: ConversationSummary | undefined;
  /** The title of the conversation on screen. */
  readonly title: string | undefined;
  readonly face: FaceState;
  readonly from: DockStore;
  /** In a pane the app outside opens and closes it, and it has no page to fill. */
  readonly inPane: boolean;
  readonly onClose: () => void;
  /** Goes full screen on a conversation; none is today's. */
  readonly onFull: (conversation: string | null) => void;
}

export function DockHeader({ shown, forToday, chief, title, face, from, inPane, onClose, onFull }: DockHeaderProps) {
  const { conversations } = useConversationList();
  const listed = useMemo(() => recent(conversations, chief?.id), [conversations, chief?.id]);
  const settled = useMemo(() => settledToday(conversations), [conversations]);
  const news = useChiefNews(chief);
  const head = useRef<HTMLElement>(null);
  /** The menu closes on words for the message box, so the keys go there. */
  const toBox = useRef(false);
  const atChief = forToday || (shown !== null && shown === chief?.id);
  const full = title || 'New conversation';
  const at = conversations.find((c) => c.id === shown);
  const said = atChief ? CHIEF : at?.day ? full : rowTitle({ title: full }, false);
  return (
    <header ref={head} className="sdock-head">
      <span className="sdock-face" title={FACE_SAYS[face]}>
        <SproutFace state={face} size={22} label={FACE_SAYS[face]} />
      </span>
      <Menu>
        <MenuTrigger className="sdock-title" aria-label={`${said}: open another conversation`} title={atChief ? (title ?? CHIEF) : full}>
          <span className="sdock-name">
            <b dir="auto">{said}</b>
            <Icon name="chevron" size={12} />
          </span>
          {at?.mark && !atChief ? (
            <span className="sdock-mark">
              <Mark mark={at.mark} />
              {at.settledAt ? <span>Settled</span> : at.state === 'working' ? <span className="text-accent-ink">Working</span> : null}
            </span>
          ) : null}
        </MenuTrigger>
        <MenuPopup
          align="start"
          anchor={head}
          alignOffset={8}
          className="w-[min(calc(var(--anchor-width)-16px),28rem)] max-w-none p-0.5"
          finalFocus={() => {
            if (!toBox.current) return true;
            toBox.current = false;
            return head.current?.parentElement?.querySelector<HTMLElement>('[contenteditable=true],textarea') ?? true;
          }}
        >
          <ChiefCard
            chief={chief}
            news={news}
            here={atChief}
            onOpen={() => from.show(null)}
            onAsk={(words) => {
              toBox.current = true;
              from.toChief(words);
            }}
          />
          {listed.length ? (
            <MenuGroup>
              <MenuGroupLabel className="pt-3 pb-1 font-normal">Recent</MenuGroupLabel>
              {listed.map((c) => (
                <ChatRow key={c.id} conversation={c} here={!atChief && c.id === shown} onOpen={() => from.show(c.id)} />
              ))}
            </MenuGroup>
          ) : null}
          {settled.length ? <SettledToday settled={settled} shown={atChief ? null : shown} onOpen={(id) => from.show(id)} /> : null}
          {inPane ? null : (
            <>
              <MenuSeparator className="mx-0" />
              <MenuItem className="justify-between text-ink2" onClick={() => onFull(null)}>
                All conversations <ChevronRightIcon className="size-3" />
              </MenuItem>
            </>
          )}
        </MenuPopup>
      </Menu>
      <span className="sdock-acts">
        <TuneButton />
        {atChief ? null : <ChiefButton news={news} seen={chief?.visitedAt} onOpen={() => from.show(null)} />}
        <button type="button" className="ib" aria-label="New conversation" title="New conversation" onClick={() => from.show(NEW_CHAT)}>
          <Icon name="pen" size={15} />
        </button>
        {inPane ? null : (
          <>
            <button type="button" className="ib" aria-label="Full screen" title="Full screen" onClick={() => onFull(forToday ? null : (shown ?? from.get().conversation))}>
              <Icon name="expand" size={15} />
            </button>
            <button type="button" className="ib" aria-label="Close Sprout" title="Close  Esc" onClick={onClose}>
              <Icon name="close" size={15} />
            </button>
          </>
        )}
      </span>
    </header>
  );
}
