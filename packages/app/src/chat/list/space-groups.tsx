// upstream: t3code sidebar.projects@7a42ea8c947dc588d1511017b228758c2463ab39
/**
 * Conversations under the space each is about, drawn the same in the page's
 * list and in the dock's menu. A space's header folds it, counts what needs
 * the person even when it is folded, and settles everything done in one
 * press. Six rows show, then the rest under one press, then one dim line for
 * what goes on by itself. The list hands in its own button and its own row,
 * so a menu's are the menu's items and the page's are plain ones.
 */
import type { ComponentType, ReactNode } from 'react';
import type { ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { cn } from '../ui/cn.ts';
import { ChevronDownIcon, ChevronRightIcon, ChevronUpIcon, InboxIcon } from '../ui/icons.tsx';
import { Dot, NARROW_HIDES, SpaceMark } from './turn-mark.tsx';
import { awayWords, dotOf, needsYou, NO_SPACE, chatTurn } from './turns.ts';
import type { ShownSpace, SpaceList } from './use-space-groups.ts';

/** One press on the list: a button, or a menu's item. */
export type Press = ComponentType<{ readonly className?: string; readonly onClick: () => void; readonly 'aria-expanded'?: boolean; readonly children: ReactNode }>;

/** A header's height: a finger's on a phone, one line on a wider screen. */
export const LINE = 'min-h-11 w-full min-w-0 rounded-m px-2 py-0 text-left sm:min-h-11 md:min-h-7.5';
const MORE = cn(LINE, 'md:min-h-7');

/** How many of these need the person. */
function Needs({ count }: { readonly count: number }) {
  return (
    <span className="flex shrink-0 items-center gap-1.25 whitespace-pre font-medium text-(--lane-approve) text-s tabular-nums">
      <Dot kind="need" silent />
      <span>
        {count}
        <span className={NARROW_HIDES}>{count === 1 ? ' needs you' : ' need you'}</span>
      </span>
    </span>
  );
}

function SpaceHead({ space, now, press: Press, onToggle, onSettle, offered, draggable }: { readonly draggable: boolean; readonly space: ShownSpace; readonly now: string; readonly press: Press; readonly onToggle: () => void; readonly onSettle: (ids: readonly string[]) => void; readonly offered: boolean }) {
  const needs = space.all.filter((c) => needsYou(chatTurn(c, now))).length;
  const done = space.all.filter((c) => chatTurn(c, now) === 'done').map((c) => c.id);
  const dot = space.shut && needs === 0 ? dotOf(space.all, now) : null;
  const Chevron = space.shut ? ChevronRightIcon : ChevronDownIcon;
  return (
    <div className="group/head relative" data-space={space.key} draggable={draggable && space.key !== NO_SPACE ? true : undefined}>
      <Press aria-expanded={!space.shut} onClick={onToggle} className={cn(LINE, 'font-semibold text-ink')}>
        <SpaceMark slug={space.key} name={space.name} />
        <span dir="auto" className="min-w-0 flex-1 truncate">{space.name}</span>
        {needs ? <Needs count={needs} /> : null}
        {dot ? <Dot kind={dot} /> : null}
        {space.shut ? <span className="font-normal text-muted tabular-nums">{space.all.length}</span> : null}
        <Chevron className="size-3 text-faint" />
      </Press>
      {!space.shut && done.length > 1 ? (
        <Press
          onClick={() => onSettle(done)}
          className={cn(
            'pointer-events-none absolute top-0.75 right-6.5 flex min-h-6 w-auto items-center gap-1.25 rounded-s bg-raise px-2 py-0 font-medium text-ink2 text-s opacity-0 ring-1 ring-line2 ring-inset hover:bg-hover hover:text-ink sm:min-h-6',
            'group-hover/head:pointer-events-auto group-hover/head:opacity-100 group-has-focus-visible/head:pointer-events-auto group-has-focus-visible/head:opacity-100',
            offered && 'pointer-events-auto top-1 min-h-9 opacity-100 sm:min-h-9',
          )}
        >
          <InboxIcon className="size-3" />
          Settle {done.length} done
        </Press>
      ) : null}
    </div>
  );
}

export interface SpaceGroupsProps {
  readonly list: SpaceList;
  readonly now: string;
  readonly press: Press;
  readonly row: (c: ConversationSummary) => ReactNode;
  /** Settles everything done in a space. */
  readonly onSettle: (ids: readonly string[]) => void;
  /** The space whose settle a long press brought up. */
  readonly offered?: string | null;
  /** The rows are a menu's items, so they stand in a group and not in a list. */
  readonly inMenu?: boolean;
  /** What wraps each space, for a list whose spaces drag. */
  readonly wrap?: (space: ShownSpace, inner: ReactNode) => ReactNode;
}

export function SpaceGroups({ list, now, press: Press, row, onSettle, offered = null, inMenu = false, wrap }: SpaceGroupsProps) {
  const role = inMenu ? 'none' : undefined;
  return list.spaces.map((s) => {
    const inner = (
      <>
        <SpaceHead space={s} now={now} press={Press} onToggle={() => list.toggleSpace(s.key)} onSettle={onSettle} offered={offered === s.key} draggable={wrap !== undefined} />
        <ul role={inMenu ? 'group' : undefined} className="m-0 flex flex-col p-0" aria-label={s.name}>
          {s.seen.map(row)}
          {s.folds ? (
            <li role={role} className="list-none">
              <Press aria-expanded={s.moreOpen} onClick={() => list.toggleMore(s.key, 'more')} className={cn(MORE, 'pl-9.25 text-muted')}>
                {s.moreOpen ? <ChevronUpIcon className="size-3" /> : <ChevronDownIcon className="size-3" />}
                {s.moreOpen ? 'Show less' : `Show ${s.hidden.length} more`}
                <HiddenDot rows={s.hidden} now={now} />
              </Press>
            </li>
          ) : null}
          {s.awayFolds ? (
            <li role={role} className="list-none">
              <Press aria-expanded={s.awayOpen} onClick={() => list.toggleMore(s.key, 'away')} className={cn(MORE, 'pl-9.25 text-faint')}>
                {s.awayOpen ? <ChevronDownIcon className="size-3" /> : <ChevronRightIcon className="size-3" />}
                {awayWords(s.away, now)}
              </Press>
            </li>
          ) : null}
          {s.awaySeen.map(row)}
        </ul>
      </>
    );
    return wrap ? (
      wrap(s, inner)
    ) : (
      <div key={s.key} className="mt-2.5">
        {inner}
      </div>
    );
  });
}

function HiddenDot({ rows, now }: { readonly rows: readonly ConversationSummary[]; readonly now: string }) {
  const kind = dotOf(rows, now);
  return kind ? <Dot kind={kind} /> : null;
}

/** A line that folds: the snoozed, the settled. */
export function ShelfHead({ label, count, open, press: Press, onToggle }: { readonly label: string; readonly count: number; readonly open: boolean; readonly press: Press; readonly onToggle: () => void }) {
  const Chevron = open ? ChevronDownIcon : ChevronRightIcon;
  return (
    <Press aria-expanded={open} onClick={onToggle} className={cn(LINE, 'text-muted')}>
      <span className="flex-1">{label}</span>
      <span className="tabular-nums">{count.toLocaleString('en-US')}</span>
      <Chevron className="size-3 text-faint" />
    </Press>
  );
}

/** The line under a long shelf that shows more of it. */
export function ShelfMore({ press: Press, onClick, open = false, children }: { readonly press: Press; readonly onClick: () => void; readonly open?: boolean; readonly children: ReactNode }) {
  return (
    <Press onClick={onClick} className={cn(MORE, 'pl-3 text-muted')}>
      {open ? <ChevronUpIcon className="size-3" /> : <ChevronDownIcon className="size-3" />}
      {children}
    </Press>
  );
}
