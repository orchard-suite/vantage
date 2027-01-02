/**
 * The pulse (VAN-5106): how an item's builder worked, as a lane that keeps
 * its work to scale and folds its waits. In full it says when each stretch
 * began, and what it worked and waited in all; `brief` is the lane alone. A
 * press lists each stretch and each wait, newest first.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RULES } from '@vantage/layout/style';
import { foldedLane, spanText, type Stretch } from '@vantage/layout/folded-lane';
import { drawFoldedLane } from '../../../viewer/src/run-lane.ts';
import { Popover, PopoverPopup, PopoverTrigger } from '../chat/ui/popover.tsx';
import { get } from '../lib/api.ts';
import { beganText, pulseLines, sumText, totalsOf } from './stretch-words.ts';

const MINUTE = 60_000;
/** Under this width a start drops its day. */
const TIGHT = 480;

const moving = (all: readonly Stretch[]): boolean => {
  const last = all.at(-1);
  return !!last && (!last.to || (!!last.then?.length && !last.then.at(-1)!.to));
};

/** The stretches as they stand now, read again each minute while anything moves. `first` is what the page was drawn with; `turn` changes as the builder starts or rests. */
export function useStretches(item: string | undefined, first: readonly Stretch[] | undefined, turn = ''): readonly Stretch[] {
  const last = first?.at(-1);
  const shape = `${turn}:${first?.length ?? ''}:${last?.to ?? ''}:${last?.then?.at(-1)?.to ?? ''}`;
  const { data } = useQuery({
    queryKey: ['stretches', item, shape],
    queryFn: ({ signal }) => get<{ readonly stretches: readonly Stretch[] }>(`/api/v1/items/${encodeURIComponent(item!)}/stretches`, signal),
    enabled: item !== undefined && (first === undefined || moving(first)),
    staleTime: MINUTE,
    retry: false,
    ...(first ? { initialData: { stretches: first } } : { placeholderData: (was: { readonly stretches: readonly Stretch[] } | undefined) => was }),
    refetchInterval: (q) => (q.state.data && moving(q.state.data.stretches) ? MINUTE : false),
  });
  return data?.stretches ?? first ?? [];
}

/** Now, a minute at a time while `live`. */
function useMinute(live: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!live) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), MINUTE);
    return () => clearInterval(t);
  }, [live]);
  return now;
}

/** The lane across the room it is given, laid out again when that room changes. */
function Lane({ all, gap, axis, now }: { readonly all: readonly Stretch[]; readonly gap: number; readonly axis: boolean; readonly now: number }) {
  const box = useRef<HTMLSpanElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    setWidth(el.clientWidth);
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(() => setWidth(el.clientWidth));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (!width) return;
    box.current?.replaceChildren(drawFoldedLane(foldedLane(all, { width, gap, now, ...(axis ? { when: (at: string) => beganText(at, now, width < TIGHT) } : {}) })));
  }, [all, width, gap, axis, now]);
  return <span ref={box} className="fl-fit" style={{ display: 'block' }} />;
}

/** `card` is the item's own, with its starts and its sum; `row` is the lane with each kind of wait summed beside it; `chat` and `line` are the lane alone, with narrower waits. */
export function Pulse({ all, size }: { readonly all: readonly Stretch[]; readonly size: 'card' | 'chat' | 'line' | 'row' }) {
  const now = useMinute(moving(all));
  if (!all.length) return null;
  const { worked, waited } = totalsOf(all, now);
  const sum = `Worked ${spanText(worked)}`;
  const full = size === 'card';
  return (
    <Popover>
      <PopoverTrigger className="pu" data-size={size} aria-label={`${sum} in ${all.length} ${all.length === 1 ? 'stretch' : 'stretches'}${waited >= 1 ? `, waited ${spanText(waited)}` : ''}. Show each one`}>
        <Lane all={all} gap={RULES.roadmap.foldedLane[size === 'row' ? 'line' : size]} axis={full} now={now} />
        {full ? (
          <span className="pu-sum">
            <span>
              <b>{sum}</b>
              {all.length > 1 ? ` in ${all.length} stretches` : ''}
            </span>
            {waited >= 1 ? <span>{`Waited ${spanText(waited)}`}</span> : null}
          </span>
        ) : size === 'row' ? (
          <span className="pu-sums">{sumText(all, now)}</span>
        ) : null}
      </PopoverTrigger>
      <PopoverPopup align="start" padding="none">
        <ol className="pu-list" aria-label="How it worked, newest first">
          {pulseLines(all, now).map((l) => (
            <li key={l.id}>
              <span className={l.key === 'work' ? 'pu-k' : `pu-k ${l.key}`} aria-hidden="true" />
              <span>{l.text}</span>
              <span>{l.long}</span>
            </li>
          ))}
        </ol>
        <p className="pu-says">{`Each thin bar is about ${RULES.roadmap.foldedLane.bucket} minutes. A taller bar means more steps, such as reading a file or running a command.`}</p>
      </PopoverPopup>
    </Popover>
  );
}
