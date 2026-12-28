/**
 * What waits on what, on the day of runs. Pointing at a line, or reaching
 * it by keyboard, lights the work it waits on, back to the first of it, and
 * all the work it frees, down to the last, with a wire from each bar to the
 * bar that starts after it; every other line fades. A tap on a line does
 * the same on a touch screen, and a tap elsewhere lets go. A wait whose
 * work has no bar on the day draws nothing.
 */
import { useLayoutEffect, useMemo, useState, type FocusEvent, type PointerEvent, type RefObject } from 'react';
import type { DayLine } from '../../../hub/src/web/floor-day.ts';

/** One wait: the work in front, and the work that starts after it. */
export type Wait = readonly [front: string, after: string];

/** The waits a line stands on: back through all it waits on, and on through all it frees. */
export function waitsThrough(waits: readonly Wait[], keys: readonly string[]): readonly Wait[] {
  const out = new Set<Wait>();
  const walk = (key: string, from: 0 | 1): void => {
    for (const w of waits) {
      if (w[from] !== key || out.has(w)) continue;
      out.add(w);
      walk(w[from === 0 ? 1 : 0], from);
    }
  };
  for (const from of [0, 1] as const) for (const k of keys) walk(k, from);
  return [...out];
}

interface Box {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

/** How far inside a bar's end its wire leaves, and the room an arrow needs. */
const INSET = 6;
const ARROW = 10;
const TURN = 5;

/** A wire from the end of one bar to the start of another, and its arrow. `over` enters by the bar's edge, when something stands to its left. */
export function wire(a: Box, b: Box, over = false): { readonly line: string; readonly tip: string } {
  const down = b.top >= a.top ? 1 : -1;
  const y = down > 0 ? a.bottom : a.top;
  const mid = (b.top + b.bottom) / 2;
  const x = Math.max(a.left + 2, Math.min(a.right - INSET, over ? Infinity : b.left - ARROW));
  const room = b.left - x;
  if (!over && room >= ARROW) {
    const r = Math.min(TURN, room - ARROW / 2);
    return { line: `M${x} ${y}V${mid - down * r}Q${x} ${mid} ${x + r} ${mid}H${b.left - 5}`, tip: `M${b.left - 1} ${mid}l-6 -4v8z` };
  }
  const edge = down > 0 ? b.top : b.bottom;
  const into = Math.max(b.left + 3, Math.min(x, b.right - 3));
  const run = edge - down * 7;
  return { line: `M${x} ${y}${into === x ? '' : `V${run}H${into}`}V${edge - down * 5}`, tip: `M${into} ${edge - down}l-4 ${-6 * down}h8z` };
}

interface Drawn {
  readonly lit: ReadonlySet<string>;
  readonly wires: readonly { readonly id: string; readonly line: string; readonly tip: string }[];
}

const same = (a: Drawn | null, b: Drawn | null): boolean => a === b || (!!a && !!b && a.wires.length === b.wires.length && a.wires.every((w, i) => w.id === b.wires[i]!.id && w.line === b.wires[i]!.line));

/** The wires of a day: what is lit now, what draws them, and what the day's grid listens with. */
export function useWires(grid: RefObject<HTMLDivElement | null>, d: DayLine) {
  /** The keys of the line pointed at, as its row carries them. */
  const [at, setAt] = useState('');
  const [drawn, setDrawn] = useState<Drawn | null>(null);
  const waits = useMemo(() => (d.next?.rows ?? []).flatMap((r) => r.waits.map((w): Wait => [w, r.key])), [d]);
  useLayoutEffect(() => {
    const el = grid.current;
    const read = (): void => {
      const next = el && at ? draw(el, waits, at.split(' ')) : null;
      setDrawn((was) => (same(was, next) ? was : next));
    };
    read();
    if (!el || !at || typeof ResizeObserver === 'undefined') return;
    // A row that opens or folds, and a change of width, move the bars.
    const seen = new ResizeObserver(read);
    seen.observe(el);
    return () => seen.disconnect();
  }, [grid, at, waits, d]);
  const rowOf = (t: EventTarget): string => (t instanceof Element ? (t.closest<HTMLElement>('[data-items]')?.dataset['items'] ?? '') : '');
  const on = {
    onPointerOver: (e: PointerEvent) => (e.pointerType === 'touch' ? undefined : setAt(rowOf(e.target))),
    onPointerLeave: (e: PointerEvent) => (e.pointerType === 'touch' ? undefined : setAt('')),
    // A finger that scrolls never lifts here, so this is a tap; one on a link or a button is that control's.
    onPointerUp: (e: PointerEvent) => {
      if (e.pointerType !== 'touch' || (e.target instanceof Element && e.target.closest('a, button, input'))) return;
      const keys = rowOf(e.target);
      setAt((was) => (was === keys ? '' : keys));
    },
    onFocus: (e: FocusEvent) => (e.target.matches(':focus-visible') ? setAt(rowOf(e.target)) : undefined),
    onBlur: () => setAt(''),
  };
  return { lit: drawn?.lit, wires: drawn?.wires ?? [], on };
}

/** The wires through these keys, between the bars the grid holds. */
function draw(el: HTMLElement, waits: readonly Wait[], keys: readonly string[]): Drawn | null {
  const bars = new Map([...el.querySelectorAll<HTMLElement>('[data-bar]')].map((b) => [b.dataset['bar']!, b]));
  const through = waitsThrough(waits.filter(([a, b]) => bars.has(a) && bars.has(b)), keys);
  if (!through.length) return null;
  const o = el.getBoundingClientRect();
  const box = (key: string): Box => {
    const r = bars.get(key)!.getBoundingClientRect();
    return { left: r.left - o.left, right: r.right - o.left, top: r.top - o.top, bottom: r.bottom - o.top };
  };
  return { lit: new Set(through.flat()), wires: through.map(([a, b]) => ({ id: `${a} ${b}`, ...wire(box(a), box(b), bars.get(b)!.dataset['late'] !== undefined) })) };
}

/** The wires over the day's lines. */
export function Wires({ wires }: Pick<Drawn, 'wires'>) {
  if (!wires.length) return null;
  return (
    <svg className="dy-wires" aria-hidden="true">
      {wires.map((w) => (
        <g key={w.id}>
          <path d={w.line} />
          <path className="tip" d={w.tip} />
        </g>
      ))}
    </svg>
  );
}
