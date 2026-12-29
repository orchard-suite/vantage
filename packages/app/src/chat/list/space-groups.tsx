// upstream: t3code sidebar.projects@7a42ea8c947dc588d1511017b228758c2463ab39
/**
 * Conversations under the space each is about, drawn the same in the page's
 * list and in the dock's menu. A space's header folds it, counts what needs
 * the person even when it is folded, and starts a new conversation in it:
 * its plus stands where the count does while the pointer or the keys are on
 * it, and beside the count for a finger. Six rows show, then the rest under one press, then one dim line for
 * what goes on by itself. The list hands in its own button and its own row,
 * so a menu's are the menu's items and the page's are plain ones.
 */
import type { ComponentType, ReactNode } from 'react';
import type { ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { cn } from '../ui/cn.ts';
import { ChevronDownIcon, ChevronRightIcon, ChevronUpIcon, PlusIcon } from '../ui/icons.tsx';
import { SharedTooltipTrigger } from '../ui/shared-tooltip.tsx';
import { Dot, NARROW_HIDES, SpaceMark } from './turn-mark.tsx';
import { awayWords, dotOf, needsYou, NO_SPACE, chatTurn } from './turns.ts';
import type { ShownSpace, SpaceList } from './use-space-groups.ts';

/** One press on the list: a button, or a menu's item. */
export type Press = ComponentType<{ readonly className?: string; readonly onClick: () => void; readonly 'aria-expanded'?: boolean; readonly 'aria-label'?: string; readonly children: ReactNode }>;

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

function SpaceHead({ space, now, press: Press, add: Add, onToggle, onNew, draggable }: { readonly draggable: boolean; readonly space: ShownSpace; readonly now: string; readonly press: Press; readonly add: Press; readonly onToggle: () => void; readonly onNew: (space: string | null) => void }) {
  const needs = space.all.filter((c) => needsYou(chatTurn(c, now))).length;
  const dot = space.shut && needs === 0 ? dotOf(space.all, now) : null;
  const Chevron = space.shut ? ChevronRightIcon : ChevronDownIcon;
  const none = space.key === NO_SPACE;
  const says = `New conversation in ${none ? 'no space' : space.name}`;
  return (
    <div className="group/head relative" data-space={space.key} draggable={draggable && !none ? true : undefined}>
      <Press aria-expanded={!space.shut} onClick={onToggle} className={cn(LINE, 'font-semibold text-ink')}>
        <SpaceMark slug={space.key} name={space.name} />
        <span dir="auto" className="min-w-0 flex-1 truncate">{space.name}</span>
        <span className="flex shrink-0 items-center gap-2 group-hover/head:invisible group-has-focus-visible/head:invisible pointer-coarse:visible!">
          {needs ? <Needs count={needs} /> : null}
          {dot ? <Dot kind={dot} /> : null}
          {space.shut ? <span className="font-normal text-muted tabular-nums">{space.all.length}</span> : null}
        </span>
        <Chevron className="size-3 text-faint pointer-coarse:ms-9" />
      </Press>
      <SharedTooltipTrigger
        render={
          <Add
            aria-label={says}
            onClick={() => onNew(none ? null : space.key)}
            className="absolute inset-y-0 right-6 my-auto flex size-6 min-h-0 w-6 items-center justify-center rounded-s p-0 text-muted opacity-0 hover:bg-press hover:text-ink focus-visible:opacity-100 group-hover/head:opacity-100 data-highlighted:text-ink data-highlighted:opacity-100 pointer-coarse:size-9 pointer-coarse:opacity-100 sm:min-h-0"
          >
            <PlusIcon className="size-3.5" />
          </Add>
        }
        label={says}
        side="right"
        sideOffset={33}
      />
    </div>
  );
}

export interface SpaceGroupsProps {
  readonly list: SpaceList;
  readonly now: string;
  readonly press: Press;
  readonly row: (c: ConversationSummary) => ReactNode;
  /** The press that starts a conversation, where it is another than `press`: in a menu, one that closes it. */
  readonly add?: Press;
  /** Starts a conversation in a space, by its slug; null in no space. */
  readonly onNew: (space: string | null) => void;
  /** The rows are a menu's items, so they stand in a group and not in a list. */
  readonly inMenu?: boolean;
  /** What wraps each space, for a list whose spaces drag. */
  readonly wrap?: (space: ShownSpace, inner: ReactNode) => ReactNode;
}

export function SpaceGroups({ list, now, press: Press, add = Press, row, onNew, inMenu = false, wrap }: SpaceGroupsProps) {
  const role = inMenu ? 'none' : undefined;
  return list.spaces.map((s) => {
    const inner = (
      <>
        <SpaceHead space={s} now={now} press={Press} onToggle={() => list.toggleSpace(s.key)} add={add} onNew={onNew} draggable={wrap !== undefined} />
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
