// upstream: t3code sidebar.projects@7a42ea8c947dc588d1511017b228758c2463ab39
/**
 * The spaces of a conversation list as one person left them. The order they
 * dragged the spaces to and the ones they folded follow them to every
 * device; what they opened to see more of lasts as long as the list does.
 * Rows hold their places while a mouse is over them and take the new order
 * once it leaves, so a row never moves from under a click. The conversation
 * on screen stays in view in a closed fold.
 */
import { useMemo, useState, type PointerEvent } from 'react';
import type { ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { usePref } from '../../lib/pref.ts';
import { FOLD_AT, foldRows, groupBySpace, placeOf, placeSpace, type Place, type SpaceGroup } from './turns.ts';

/** One space with its folds taken in: the rows in view and what each fold holds back. */
export interface ShownSpace extends SpaceGroup {
  readonly shut: boolean;
  readonly seen: readonly ConversationSummary[];
  readonly hidden: readonly ConversationSummary[];
  /** It has more rows than a space shows at first. */
  readonly folds: boolean;
  readonly moreOpen: boolean;
  /** What goes on without the person: two or more fold into one line. */
  readonly awaySeen: readonly ConversationSummary[];
  readonly awayFolds: boolean;
  readonly awayOpen: boolean;
}

export interface SpaceList {
  readonly spaces: readonly ShownSpace[];
  /** Folds or opens a whole space, for good. */
  readonly toggleSpace: (key: string) => void;
  /** Opens or closes the rest of its rows, or what goes on by itself. */
  readonly toggleMore: (key: string, part: 'more' | 'away') => void;
  /** Puts a space before another, or last. */
  readonly place: (key: string, before: string | null) => void;
  /** Goes on the element that holds the rows. */
  readonly hold: { readonly onPointerEnter: (e: PointerEvent) => void; readonly onPointerLeave: (e: PointerEvent) => void };
}

const without = <T>(list: readonly T[], gone: T): readonly T[] => list.filter((x) => x !== gone);
const toggled = <T>(list: readonly T[], x: T): readonly T[] => (list.includes(x) ? without(list, x) : [...list, x]);

export function useSpaceGroups(active: readonly ConversationSummary[], now: string, shown: string | null): SpaceList {
  const [saved, save] = usePref('sprout.spaces');
  const [open, setOpen] = useState<readonly string[]>([]);
  const [held, setHeld] = useState<ReadonlyMap<string, Place>>();

  const groups = useMemo(() => groupBySpace(active, now, saved.order, held), [active, now, saved.order, held]);
  const spaces = useMemo(
    () =>
      groups.map((g): ShownSpace => {
        const shut = saved.shut.includes(g.key);
        const moreOpen = open.includes(`more:${g.key}`);
        const awayOpen = open.includes(`away:${g.key}`);
        const { seen, hidden } = shut ? { seen: g.rows.filter((c) => c.id === shown), hidden: [] } : foldRows(g.rows, moreOpen, shown);
        const folds = !shut && (moreOpen ? g.rows.length > FOLD_AT : hidden.length > 0);
        const awayFolds = !shut && g.away.length > 1;
        const awaySeen = shut || (awayFolds && !awayOpen) ? g.away.filter((c) => c.id === shown) : g.away;
        return { ...g, shut, seen, hidden, folds, moreOpen, awaySeen, awayFolds, awayOpen };
      }),
    [groups, saved.shut, open, shown],
  );

  return {
    spaces,
    toggleSpace: (key) => save({ ...saved, shut: [...toggled(saved.shut, key)] }),
    toggleMore: (key, part) => setOpen((o) => toggled(o, `${part}:${key}`)),
    place: (key, before) =>
      save({
        ...saved,
        order: [
          ...placeSpace(
            saved.order,
            groups.map((g) => g.key),
            key,
            before,
          ),
        ],
      }),
    hold: {
      onPointerEnter: (e) => e.pointerType === 'mouse' && setHeld(new Map(active.map((c) => [c.id, placeOf(c, now)]))),
      onPointerLeave: () => setHeld(undefined),
    },
  };
}
