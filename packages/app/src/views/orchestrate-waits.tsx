/**
 * What waits on what, on the map of Orchestrate (VAN-3180). Pointing at a
 * tile, or reaching it by keyboard, draws a line from everything its work
 * waits on, back to the first of it, and to everything it frees, down to
 * the last; every other tile fades. A picked tile and the one whose card is
 * open keep their lines. The walk goes item by item, so an epic is never
 * said to wait on one that only its neighbor's other work waits on.
 */
import { useEffect, useLayoutEffect, useMemo, useState, type RefObject } from 'react';
import type { OrchestratePage } from '../../../hub/src/web/orchestrate-page-model.ts';
import { looseId } from './orchestrate-picks.ts';
import type { Box, Tile } from './orchestrate-tiles.ts';
import { waitsThrough, type Wait } from './waits.ts';

interface Placed {
  readonly tile: Tile;
  readonly box: Box;
}

/** The waits between things on the map, and which tile each thing is in. */
export interface MapWaits {
  readonly waits: readonly Wait[];
  readonly tileOf: ReadonlyMap<string, string>;
  readonly keysOf: ReadonlyMap<string, readonly string[]>;
}

/** The waits of the page's work, between the tiles drawn. A wait on an epic, or on a part with parts of its own, is a wait on its tile. */
export function mapWaits(work: OrchestratePage['work'], tiles: readonly Tile[]): MapWaits {
  const tileOf = new Map<string, string>();
  const keysOf = new Map<string, string[]>();
  const put = (key: string, tile: string): void => {
    tileOf.set(key, tile);
    (keysOf.get(tile) ?? keysOf.set(tile, []).get(tile)!).push(key);
  };
  const waits: Wait[] = [];
  const drawn = new Set(tiles.map((t) => t.key));
  for (const t of tiles) {
    for (const r of t.rows) put(r.key, t.key);
    if (!t.item && !t.key.startsWith(looseId(''))) put(t.key, t.key);
  }
  for (const [key, epic] of Object.entries(work?.under ?? {})) if (!tileOf.has(key) && drawn.has(epic)) put(key, epic);
  for (const t of tiles) for (const r of t.rows) for (const w of r.waits ?? []) if (tileOf.has(w)) waits.push([w, r.key]);
  // An epic is done when all its work is, so what waits on the epic waits on each thing in it.
  const waitedOn = new Set(waits.map(([front]) => front));
  for (const t of tiles) if (!t.item && waitedOn.has(t.key)) for (const r of t.rows) waits.push([r.key, t.key]);
  return { waits, tileOf, keysOf };
}

/** How many tiles have work that waits on each tile's own, by the tile's key. */
export function holdsUp(m: MapWaits): ReadonlyMap<string, number> {
  const by = new Map<string, Set<string>>();
  for (const w of m.waits) {
    const [a, b] = [m.tileOf.get(w[0])!, m.tileOf.get(w[1])!];
    if (a !== b) (by.get(a) ?? by.set(a, new Set()).get(a)!).add(b);
  }
  return new Map([...by].map(([k, s]) => [k, s.size]));
}

export interface Line {
  readonly from: string;
  readonly to: string;
  /** It leads to a tile asked about, or away from one. */
  readonly kind: 'on' | 'by';
}

/** The lines through some tiles, one for each pair of tiles and way. */
export function linesOf(m: MapWaits, tiles: readonly string[]): readonly Line[] {
  const through = waitsThrough(m.waits, tiles.flatMap((t) => m.keysOf.get(t) ?? []));
  const out = new Map<string, Line>();
  for (const kind of ['on', 'by'] as const) {
    for (const w of through[kind]) {
      const [from, to] = [m.tileOf.get(w[0])!, m.tileOf.get(w[1])!];
      const id = `${from} ${to}`;
      if (from !== to && !out.has(id)) out.set(id, { from, to, kind });
    }
  }
  return [...out.values()];
}

/** The lines over the map's tiles. It marks the faded tiles itself, so a move of the pointer draws no tile again. */
export function WaitLines({ map, waits, tiles, kept }: { readonly map: RefObject<HTMLDivElement | null>; readonly waits: MapWaits; readonly tiles: readonly Placed[]; /** The tiles whose lines stay: the picked ones, and the one whose card is open. */ readonly kept: readonly string[] }) {
  const [at, setAt] = useState<string | undefined>(undefined);
  useEffect(() => {
    const el = map.current;
    if (!el) return;
    const tileAt = (e: Event): string | undefined => (e.target instanceof Element ? e.target.closest<HTMLElement>('[data-tile]')?.dataset['tile'] : undefined);
    // A finger opens the tile's card, which keeps its lines.
    const over = (e: PointerEvent): void => (e.pointerType === 'touch' ? undefined : setAt(tileAt(e)));
    const focus = (e: FocusEvent): void => (e.target instanceof Element && e.target.matches(':focus-visible') ? setAt(tileAt(e)) : undefined);
    const off = (): void => setAt(undefined);
    el.addEventListener('pointerover', over);
    el.addEventListener('pointerleave', off);
    el.addEventListener('focusin', focus);
    el.addEventListener('focusout', off);
    return () => {
      el.removeEventListener('pointerover', over);
      el.removeEventListener('pointerleave', off);
      el.removeEventListener('focusin', focus);
      el.removeEventListener('focusout', off);
    };
  }, [map]);
  const center = useMemo(() => new Map(tiles.map(({ tile, box }) => [tile.key, { x: box.x + box.w / 2, y: box.y + box.h / 2 }])), [tiles]);
  const lines = useMemo(() => linesOf(waits, [...new Set([...(at ? [at] : []), ...kept])]).filter((l) => center.has(l.from) && center.has(l.to)), [waits, at, kept, center]);
  useLayoutEffect(() => {
    const lit = at && lines.length ? new Set([at, ...kept, ...lines.flatMap((l) => [l.from, l.to])]) : undefined;
    for (const t of map.current?.querySelectorAll<HTMLElement>('[data-tile]') ?? []) t.toggleAttribute('data-dim', lit !== undefined && !lit.has(t.dataset['tile']!));
  }, [map, at, kept, lines, tiles]);
  if (!lines.length) return null;
  const path = (l: Line): string => {
    const a = center.get(l.from)!;
    const b = center.get(l.to)!;
    return `M${a.x} ${a.y}Q${(a.x + b.x) / 2 + (b.y - a.y) * 0.12} ${(a.y + b.y) / 2 - (b.x - a.x) * 0.12} ${b.x} ${b.y}`;
  };
  return (
    <svg className="wl" aria-hidden="true">
      <defs>
        {(['on', 'by'] as const).map((k) => (
          <marker key={k} id={`wl-end-${k}`} className={k} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M0 0L10 5L0 10z" />
          </marker>
        ))}
      </defs>
      {lines.map((l) => (
        <g key={`${l.from} ${l.to}`} className={l.kind}>
          <path className="line" d={path(l)} markerEnd={`url(#wl-end-${l.kind})`} />
          <circle cx={center.get(l.from)!.x} cy={center.get(l.from)!.y} r="3.5" />
        </g>
      ))}
    </svg>
  );
}
