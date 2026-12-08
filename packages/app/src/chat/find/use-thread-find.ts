// upstream: t3code thread.find@6242f8283bcbffb3e0535547093687cd05c75127
/**
 * Find in the conversation on screen, from T3's thread find store: open,
 * the words, which match is selected, and the bar's focus. Find belongs to
 * the conversation it opened in, so moving to another closes it. A new
 * search starts at the first match at or below the top of the view, as T3's
 * starts from the viewport; the timeline reports the matches it draws.
 */
import { useState } from 'react';
import type { ThreadFindBarProps } from './find-bar.tsx';
import { stepThreadFindIndex, type ThreadFindMatch } from './thread-find.ts';

/** What the timeline needs to paint the matches and bring the selected one into view. */
export interface TimelineFind {
  readonly query: string;
  readonly active: ThreadFindMatch | null;
  /** Bumped by each search or step, so the same match is brought into view again. */
  readonly navigationId: number;
  /** The matches drawn, in order, and the first at or below the top of the view. */
  readonly onMatches: (matches: readonly ThreadFindMatch[], firstInView: number) => void;
}

interface FindState {
  readonly shown: string | null;
  readonly open: boolean;
  readonly query: string;
  readonly activeIndex: number;
  readonly focusRequestId: number;
  readonly navigationId: number;
  /** Whether the next matches reported pick where the selection starts. */
  readonly pickStart: boolean;
  readonly matches: readonly ThreadFindMatch[];
  /** The navigation the matches answer. */
  readonly countedFor: number;
}

const closed = (shown: string | null, previous?: FindState): FindState => ({ shown, open: false, query: '', activeIndex: 0, focusRequestId: previous?.focusRequestId ?? 0, navigationId: (previous?.navigationId ?? 0) + 1, pickStart: false, matches: [], countedFor: -1 });

export interface ThreadFind {
  readonly active: boolean;
  /** Opens find, or takes focus again and starts over from the view when it is open. */
  readonly open: () => boolean;
  readonly close: () => void;
  readonly bar: ThreadFindBarProps;
  readonly timeline: TimelineFind | null;
}

export function useThreadFind(shown: string | null): ThreadFind {
  const [held, setState] = useState<FindState>(() => closed(shown));
  // Find belongs to the conversation it opened in.
  const state = held.shown === shown ? held : closed(shown, held);
  if (state !== held) setState(state);

  const update = (change: (current: FindState) => Partial<FindState>) => setState((current) => ({ ...(current.shown === shown ? current : closed(shown, current)), ...change(current.shown === shown ? current : closed(shown, current)) }));
  const step = (delta: number) => update((s) => ({ activeIndex: stepThreadFindIndex(s.activeIndex, s.matches.length, delta), navigationId: s.navigationId + 1, pickStart: false }));

  const open = (): boolean => {
    if (shown === null) return false;
    update((s) => ({ open: true, focusRequestId: s.focusRequestId + 1, ...(s.query.trim() ? { navigationId: s.navigationId + 1, pickStart: true } : {}) }));
    return true;
  };
  const close = () => setState((s) => closed(shown, s));
  const query = state.open ? state.query.trim() : '';
  const total = state.matches.length;
  const activeIndex = Math.min(state.activeIndex, Math.max(total - 1, 0));

  return {
    active: state.open,
    open,
    close,
    bar: {
      open: state.open,
      query: state.query,
      matchCount: total,
      activeIndex,
      navigationId: state.navigationId,
      settled: state.countedFor === state.navigationId,
      focusRequestId: state.focusRequestId,
      onQueryChange: (next) => update((s) => ({ query: next, activeIndex: 0, navigationId: s.navigationId + 1, pickStart: true })),
      onNext: () => step(1),
      onPrevious: () => step(-1),
      onClose: close,
    },
    timeline: state.open
      ? {
          query,
          active: state.matches[activeIndex] ?? null,
          navigationId: state.navigationId,
          onMatches: (matches, firstInView) =>
            update((s) => {
              // A refresh while an answer streams keeps the selected match where it is.
              const kept = s.matches[s.activeIndex];
              const at = kept ? matches.findIndex((m) => m.rowId === kept.rowId && m.occurrence === kept.occurrence) : -1;
              const activeIndex = s.pickStart ? firstInView : at === -1 ? Math.min(s.activeIndex, Math.max(matches.length - 1, 0)) : at;
              return { matches, activeIndex, pickStart: false, countedFor: s.navigationId };
            }),
        }
      : null,
  };
}
