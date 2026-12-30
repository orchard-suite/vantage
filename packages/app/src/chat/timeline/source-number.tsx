/**
 * The number after a fact (VANW-7618). Pointing at it shows the words the
 * fact rests on, as the tool gave them; a press opens the source beside the
 * chat at that spot. A finger has nothing to point with, so its press shows
 * the words, and the link under them opens the source. A copy of the answer
 * leaves the number out.
 */
import { useMemo, useState, type ReactNode } from 'react';
import { seenOf, spotOf } from '../../../../hub/src/sprout/seen.ts';
import { Popover, PopoverPopup, PopoverTrigger } from '../ui/popover.tsx';
import { cn } from '../ui/cn.ts';
import { MarkedLine } from './marked-line.tsx';
import { sourceOfMark, whereOf, type ShownSource } from './sources.ts';
import { usePeeked, useSourceActs, useTurnCites } from './source-context.ts';

const POINT_MS = 120;
export const NUMBER = 'rounded-xs bg-accent-soft px-1.25 py-px font-semibold text-accent-ink text-xs leading-none tabular-nums';

export function SourceNumber({ mark, children }: { readonly mark: number; readonly children: ReactNode }) {
  const cites = useTurnCites();
  const acts = useSourceActs();
  const peeked = usePeeked();
  const [open, setOpen] = useState(false);
  const source = cites && sourceOfMark(cites, mark);
  const held = cites?.marks[mark];
  // Outside its own reply the number leads nowhere, and is left out.
  if (!source || !held) return null;
  const here = peeked !== null && peeked.turn === source.turn && peeked.index === source.index && peeked.says === held.says;
  const show = (): void => {
    setOpen(false);
    acts.open(source, held);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      {/* The word joiner keeps the number on the line of the word before it. */}
      <span className="select-none whitespace-nowrap" data-thread-find-ignore="true">{'\u2060'}<PopoverTrigger
        openOnHover
        delay={POINT_MS}
        data-thread-find-ignore="true"
        aria-label={`Source ${source.number}: ${source.title}`}
        className={cn(NUMBER, 'relative ms-0.5 inline-block cursor-pointer select-none border-0 align-[3px] font-sans after:absolute after:-inset-1 hover:bg-accent hover:text-on-accent pointer-coarse:after:-inset-2.5', (open || here) && 'bg-accent text-on-accent')}
        onClick={(e) => {
          if ((e.nativeEvent as PointerEvent).pointerType === 'touch') return;
          e.preventBaseUIHandler();
          show();
        }}
      >
        {children}
      </PopoverTrigger></span>
      <PopoverPopup align="start" side="bottom" sideOffset={6} className="max-w-90" aria-label={`What fact ${source.number} rests on`}>
        <Quoted source={source} says={held.says} call={held.call} onOpen={show} />
      </PopoverPopup>
    </Popover>
  );
}

function Quoted({ source, says, call, onOpen }: { readonly source: ShownSource; readonly says: string; readonly call: string | undefined; readonly onOpen: () => void }) {
  const { output } = useSourceActs();
  const said = output(call ?? source.call);
  const lines = useMemo(() => {
    const things = said === undefined ? [] : seenOf(said);
    const spot = spotOf(things, says, call ? undefined : source.part) ?? spotOf(things, says);
    if (!spot) return undefined;
    const thing = things[spot.thing]!;
    const next = thing.lines[spot.line + 1];
    return { at: thing.lines[spot.line]!, spot, ...(next && !next.raw && next.text.length < 80 ? { next } : {}) };
  }, [said, says, call, source.part]);
  return (
    <div className="text-ink">
      <div className="text-m text-muted">{whereOf(source)}</div>
      <div className="font-medium wrap-anywhere">{source.title}</div>
      <p className="mx-0 my-1.5 line-clamp-6 text-m wrap-anywhere">
        “{lines ? <MarkedLine line={lines.at} from={lines.spot.from} to={lines.spot.to} /> : <mark className="rounded-2xs bg-warn-bg px-0.75 py-px text-inherit">{says}</mark>}
        {lines?.next ? <>. <MarkedLine line={lines.next} /></> : null}”
      </p>
      <button type="button" className="cursor-pointer border-0 bg-transparent p-0 font-sans text-accent-ink text-m hover:underline pointer-coarse:min-h-8" onClick={onOpen}>
        Open beside the chat
      </button>
    </div>
  );
}
