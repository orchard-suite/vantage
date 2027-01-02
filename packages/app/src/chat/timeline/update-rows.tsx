/**
 * The lines that say what the hub woke the conversation with (VAN-5041
 * point 15): Shipped, Stopped, Asks you, and what it was, each on a line
 * of its own. The last line of a wake opens what the agent wrote and did,
 * which ends in when, how long, and what it read. The chat's own rows.
 */
import { use, useState, type ReactNode } from 'react';
import { plainWords } from '../../../../hub/src/sprout/chat-links.ts';
import { UnsnoozeButton } from '../../views/snooze-menu.tsx';
import { LinkedChatName, useLinkedChat } from '../markdown/conversation-link.tsx';
import { ChatsIcon, ChevronRightIcon } from '../ui/icons.tsx';
import { cn } from '../ui/cn.ts';
import { OpenThingCtx } from './made-row.tsx';
import { MessageCopyButton } from './message-copy-button.tsx';
import type { UpdateTone } from './news-rows.ts';
import { ForkFromResponseButton } from './rewind-controls.tsx';
import { MessageTimestamp } from './row-parts.tsx';
import type { TimelineRowOf } from './rows.ts';
import { SourcesLine } from './sources-line.tsx';
import { useAskedAgain } from './use-asked.ts';
import { formatChatTimestampTooltip, formatDayAwareTimestamp } from './timestamp-format.ts';

const CHECK = 'M3.5 8.5 6.5 11.5 12.5 4.5';
export const MARKS: Record<UpdateTone, { readonly circle: string; readonly word: string; readonly path: string }> = {
  ok: { circle: 'bg-ok-bg text-ok-ink', word: 'text-ok-ink', path: CHECK },
  bad: { circle: 'bg-bad-bg text-bad-ink', word: 'text-bad-ink', path: 'M8 3.5v5.5M8 12.2v.1' },
  ask: { circle: 'text-mark', word: 'text-mark', path: '' },
  was: { circle: 'bg-sunken text-muted', word: 'text-ink', path: CHECK },
  // The hands of a clock.
  later: { circle: 'bg-sunken text-muted', word: 'text-ink', path: 'M8 4v4.5l2.8 1.6' },
  // Drawn as the mark of chats that talk.
  chat: { circle: 'bg-accent-soft text-accent-ink', word: 'text-ink', path: '' },
};

/** The mark a line opens with: a diamond for what waits on the person, the same wherever it waits. */
export function UpdateMark({ tone }: { readonly tone: UpdateTone }) {
  const { circle, path } = MARKS[tone];
  return (
    <span aria-hidden="true" className={cn('mt-px grid size-4.5 shrink-0 place-items-center rounded-full', circle)}>
      {tone === 'chat' ? (
        <ChatsIcon className="size-3" />
      ) : (
        <svg viewBox="0 0 16 16" className="size-3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          {tone === 'ask' ? <path d="M8 2 14 8 8 14 2 8Z" fill="currentColor" stroke="none" /> : <path d={path} />}
        </svg>
      )}
    </span>
  );
}

const LINE = 'group/update relative grid w-full grid-cols-[18px_minmax(0,1fr)_auto] items-start gap-x-2.5 rounded-m border-0 bg-transparent px-1 py-1.25 text-left font-sans text-ink text-m leading-[1.45] hover:bg-hover';

type OnToggle = (fold: string) => void;

/** `name` draws the title another way: a chat's, with its marks. */
export function UpdateRow({ row, name, onToggle }: { readonly row: TimelineRowOf<'update'>; readonly name?: ReactNode; readonly onToggle: OnToggle }) {
  const { opens } = row;
  const line = (
    <>
      <UpdateMark tone={row.tone} />
      <span className="min-w-0 wrap-anywhere">
        <span className={cn('me-1.5 font-semibold', MARKS[row.tone].word)}>{row.word}</span>
        {name ?? row.title}
        {row.says ? <span className={cn('block text-muted text-s', row.href && !row.expanded && 'line-clamp-2')}>{row.says}</span> : null}
      </span>
      <span className="flex items-center gap-1 whitespace-nowrap pt-px text-muted text-s">
        <time dateTime={row.at} title={formatChatTimestampTooltip(row.at)} className={cn('absolute rounded-s bg-hover ps-2 tabular-nums opacity-0 group-hover/update:opacity-100 group-focus-visible/update:opacity-100', opens ? 'end-6' : 'end-1')}>
          {formatDayAwareTimestamp(row.at)}
        </time>
        {opens ? <ChevronRightIcon className={cn('size-3.5', row.expanded && 'rotate-90')} /> : null}
      </span>
    </>
  );
  const drawn = opens ? (
    <button type="button" aria-expanded={row.expanded === true} data-scroll-anchor-ignore onClick={() => onToggle(opens)} className={cn(LINE, 'cursor-pointer')}>
      {line}
    </button>
  ) : row.page ? (
    <PageLine page={row.page}>{line}</PageLine>
  ) : (
    <div className={LINE}>{line}</div>
  );
  if (row.href) return <ChatLine href={row.href} title={row.title}>{drawn}</ChatLine>;
  return row.snoozed ? <SnoozedLine item={row.snoozed}>{drawn}</SnoozedLine> : drawn;
}

/** A line that opens the page of what it names. */
function PageLine({ page, children }: { readonly page: string; readonly children: ReactNode }) {
  const open = use(OpenThingCtx);
  return (
    <a
      href={page}
      className={cn(LINE, 'no-underline!')}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        open(page);
      }}
    >
      {children}
    </a>
  );
}

/** A line about a message to another chat, with the way to that chat beside it. */
function ChatLine({ href, title, children }: { readonly href: string; readonly title: string; readonly children: ReactNode }) {
  return (
    <div className="flex items-start gap-2">
      <div className="min-w-0 flex-1">{children}</div>
      <a href={href} aria-label={`Open ${title}`} className="shrink-0 rounded-s px-1.5 py-1.25 text-muted text-s no-underline hover:bg-hover hover:text-ink">
        Open chat
      </a>
    </div>
  );
}

/** A message this chat sent another: one line, whose words open in full. */
export function ToldRow({ at, chat, title, says, href }: { readonly at: string; readonly chat: string; readonly title: string; readonly says: string; readonly href: string }) {
  const [open, setOpen] = useState(false);
  const linked = useLinkedChat(chat, title);
  return <UpdateRow name={<LinkedChatName linked={linked} />} row={{ kind: 'update', id: `told:${href}`, at, tone: 'chat', word: 'Told', title: linked.title, says: plainWords(says), href, opens: 'told', expanded: open }} onToggle={() => setOpen((was) => !was)} />;
}

/** The line of a question the reader snoozed, with the press that brings it back beside it. */
function SnoozedLine({ item, children }: { readonly item: string; readonly children: ReactNode }) {
  const again = useAskedAgain();
  return (
    <div className="flex items-start gap-2">
      <div className="min-w-0 flex-1">{children}</div>
      <UnsnoozeButton item={item} onDone={again} />
    </div>
  );
}

/** A wake that brought nothing: one quiet line. */
export function CheckedInRow({ row, onToggle }: { readonly row: TimelineRowOf<'checked-in'>; readonly onToggle: OnToggle }) {
  return (
    <button type="button" aria-expanded={row.expanded} data-scroll-anchor-ignore onClick={() => onToggle(row.opens)} className="flex min-h-7 w-full cursor-pointer items-center gap-1 rounded-m border-0 bg-transparent py-1.25 ps-8 pe-1 text-left font-sans text-muted text-s hover:bg-hover hover:text-ink">
      <span>{row.label}</span>
      <ChevronRightIcon className={cn('size-3.5', row.expanded && 'rotate-90')} />
    </button>
  );
}

const LINKS_SHOWN = 4;

/** The items a wake was about that its turn did not read, each as its key and title (VAN-0005), on a line of their own. */
function AboutLinks({ about }: { readonly about: TimelineRowOf<'update-foot'>['about'] }) {
  const open = use(OpenThingCtx);
  const [all, setAll] = useState(false);
  const shown = all ? about : about.slice(0, LINKS_SHOWN);
  return (
    <p className="m-0 basis-full">
      About
      {shown.map((t, i) => (
        <span key={t.href}>
          {i ? ', ' : ' '}
          <a
            href={t.href}
            className="text-accent-ink! no-underline! wrap-anywhere hover:underline! pointer-coarse:py-0.5"
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
              e.preventDefault();
              open(t.href);
            }}
          >
            {t.title.includes(t.key) ? t.title : `${t.key} (${t.title})`}
          </a>
        </span>
      ))}
      {about.length > shown.length ? (
        <button type="button" className="cursor-pointer border-0 bg-transparent p-0 font-sans text-muted text-s ms-2 hover:underline pointer-coarse:min-h-6" onClick={() => setAll(true)}>
          {`and ${about.length - shown.length} more`}
        </button>
      ) : null}
    </p>
  );
}

/** What ends the words a line opens: when, how long the turn took, and what it rests on. */
export function UpdateFootRow({ row, onToggle }: { readonly row: TimelineRowOf<'update-foot'>; readonly onToggle: OnToggle }) {
  const { steps } = row;
  return (
    <div className="group/assistant flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-muted text-s">
      <MessageTimestamp at={row.at} />
      {steps ? (
        <button type="button" aria-expanded={row.expanded} data-scroll-anchor-ignore onClick={() => onToggle(steps)} className="cursor-pointer border-0 bg-transparent p-0 font-sans text-muted text-s hover:text-ink hover:underline pointer-coarse:min-h-6">
          {row.label}
        </button>
      ) : (
        <span>{row.label}</span>
      )}
      {row.text || row.fork ? (
        <span className="flex items-center gap-2 opacity-0 transition-opacity duration-(--d-2) pointer-coarse:opacity-100 focus-within:opacity-100 group-hover/assistant:opacity-100">
          {row.text ? <MessageCopyButton text={row.text} variant="ghost" /> : null}
          {row.fork ? <ForkFromResponseButton turn={row.fork} /> : null}
        </span>
      ) : null}
      {row.sources.length ? <div className="basis-full"><SourcesLine sources={row.sources} /></div> : null}
      {row.about.length ? <AboutLinks about={row.about} /> : null}
    </div>
  );
}
