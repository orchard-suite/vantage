/**
 * The map (VAN-3180 point 10): the open work in view as tiles, each an
 * epic sized by its open items, or one item at the zoom of its epic, in
 * regions by program, by state, or by when. A big tile lists its facts, a
 * middling one only what stands out, and a small one keeps its name; what
 * does not fit is dropped, and the tile's title says its whole name. The
 * tick on a tile picks its work and the cross hides it for now; on a touch
 * screen holding a tile picks it. Arrows run from what is waited on to
 * what waits, for the picked tiles and the one pointed at.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { squarify } from '../../../hub/src/web/treemap.ts';
import { tileOf, type Lens } from '../../../hub/src/web/orchestrate-work-model.ts';
import type { WorkGroup } from '../../../hub/src/prefs/orchestrate.ts';
import { Icon } from '../kit/icon.tsx';
import { chipsOf, faceOf, factsOf, isPart, keysOf, linksOf, oneFact, STATE_COLOR, STATE_WORD, STATES, type Cell, type Face, type Field, type Link, type Region, type Tile } from './orchestrate-field.ts';
import { visit } from './orchestrate-visit.ts';

/** The strip a region's name takes above its tiles. */
const LABEL = 24;
/** How long a finger holds a tile before it is picked. */
const HOLD_MS = 450;

interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}
/** How much a tile has room to say: its facts, what stands out, its name, or nothing. */
type Room = 'xl' | 'm' | 's' | 'xs';
interface Placed {
  readonly cell: Cell;
  readonly box: Box;
  readonly room: Room;
}
interface Laid {
  readonly regions: readonly { readonly region: Region; readonly box: Box }[];
  readonly tiles: readonly Placed[];
}

const roomOf = (c: Cell, { w, h }: Box, by: WorkGroup): Room => (w >= 150 && h >= 160 && !isPart(c) && by === 'program' ? 'xl' : w >= 88 && h >= 50 ? 'm' : w >= 38 && h >= 26 ? 's' : 'xs');

function layOut(regions: readonly Region[], W: number, H: number, by: WorkGroup): Laid {
  const px = (t: { readonly x: number; readonly y: number; readonly w: number; readonly h: number }, w: number, h: number, x = 0, y = 0): Box => ({ x: x + (t.x / 100) * w, y: y + (t.y / 100) * h, w: (t.w / 100) * w, h: (t.h / 100) * h });
  const placed = W && H ? squarify(regions, (r) => r.size, W, H).map((t) => ({ region: t.item, box: px(t, W, H) })) : [];
  return {
    regions: placed,
    tiles: placed.flatMap(({ region, box }) => {
      const h = Math.max(20, box.h - LABEL);
      return squarify(region.cells, (c) => c.size, box.w, h).map((t): Placed => {
        const at = px(t, box.w, h, box.x, box.y + LABEL);
        return { cell: t.item, box: at, room: roomOf(t.item, at, by) };
      });
    }),
  };
}

/** The map's box, as drawn now. */
function useBox(ref: RefObject<HTMLDivElement | null>): { readonly w: number; readonly h: number } {
  const [box, set] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = (): void => set((b) => (b.w === el.clientWidth && b.h === el.clientHeight ? b : { w: el.clientWidth, h: el.clientHeight }));
    read();
    const o = new ResizeObserver(read);
    o.observe(el);
    return () => o.disconnect();
  }, [ref]);
  return box;
}

const over = (x: HTMLElement): boolean => x.scrollHeight > x.clientHeight || x.scrollWidth > x.clientWidth + 1;

/** Drops what does not fit: a tile's last facts first, then all of them, then its name at a smaller size, then the name; a region's count before its name. */
function fit(map: HTMLElement): void {
  for (const x of map.querySelectorAll<HTMLElement>('[data-drop]')) x.hidden = false;
  for (const x of map.querySelectorAll<HTMLElement>('[data-tight]')) delete x.dataset['tight'];
  for (const label of map.querySelectorAll<HTMLElement>('.om-rl')) if (label.scrollWidth > label.clientWidth + 1) label.querySelector<HTMLElement>('[data-drop]')!.hidden = true;
  for (const tile of map.querySelectorAll<HTMLElement>('.om-t:not(.xs)')) {
    const inside = tile.querySelector<HTMLElement>('.in')!;
    const big = tile.classList.contains('xl');
    const facts = [...inside.querySelectorAll<HTMLElement>('.f>[data-drop]')];
    while (over(inside) && facts.length > 1) facts.pop()!.hidden = true;
    if (big) continue;
    if (over(inside) && facts.length) facts.pop()!.hidden = true;
    if (over(inside)) tile.dataset['tight'] = '1';
    if (over(inside)) inside.querySelector<HTMLElement>('.n')!.hidden = true;
  }
}

const place = (b: Box): CSSProperties => ({ left: b.x, top: b.y, width: b.w, height: b.h });
const paint = (f: Face): string | undefined => (f.color ? (f.part === undefined ? `var(${f.color})` : `color-mix(in srgb,var(${f.color}) ${f.part}%,var(--tile))`) : undefined);

function Facts({ t, room, lens, by }: { readonly t: Tile; readonly room: Room; readonly lens: Lens; readonly by: WorkGroup }) {
  if (room === 'xl' && lens === 'everything')
    return (
      <div className="f all">
        {factsOf(t).map(([name, s]) => (
          <span key={name} data-drop>
            <span>{name}</span>
            <span className={s.tone && `is-${s.tone}`}>{s.text}</span>
          </span>
        ))}
      </div>
    );
  if (room !== 'xl' && room !== 'm') return null;
  const said = lens === 'everything' ? (by === 'program' ? chipsOf(t) : []) : [{ text: oneFact(t, lens) }];
  return (
    <div className="f">
      <span data-drop>
        {t.size}
        {by === 'program' ? ' open' : ''}
      </span>
      {said.map((s) =>
        s.text ? (
          <span key={s.text} data-drop className={'tone' in s && s.tone ? `is-${s.tone}` : undefined}>
            {s.text}
          </span>
        ) : null,
      )}
    </div>
  );
}

/** Where the tile's work stands, as a bar along its foot. */
function Bar({ t }: { readonly t: Tile }) {
  return (
    <div className="sb" aria-hidden="true">
      {STATES.map((s) => (t.n[s] ? <i key={s} className={s} style={{ flex: t.n[s], background: `var(${STATE_COLOR[s]})` }} /> : null))}
    </div>
  );
}

/** What a screen reader says of a tile: its whole name, how much is open, and what stands out. */
const spoken = (c: Cell): string => (isPart(c) ? `${c.title}: ${STATE_WORD[c.row.state]}` : `${c.title}: ${[`${c.open} open`, ...chipsOf(c).map((s) => s.text)].join(', ')}`);

function TileBox({ p, lens, by, href, picked }: { readonly p: Placed; readonly lens: Lens; readonly by: WorkGroup; readonly href: string; readonly picked: boolean }) {
  const { cell: c, box, room } = p;
  const face = faceOf(c, lens, by);
  const bg = paint(face);
  const part = isPart(c);
  const keys = keysOf(c);
  // A tile some of whose work is only counted is picked once its rows load.
  const counted = part ? undefined : c.counted;
  const pick = (): void => (counted ? visit.want(c.key, counted) : visit.pick(keys));
  const hold = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const held = useRef(false);
  const let_ = (): void => clearTimeout(hold.current);
  const cls = ['om-t', room, !part && c.loose ? 'loose' : '', bg && face.part === undefined ? 'fill' : '', picked ? 'pick' : ''].filter(Boolean).join(' ');
  return (
    <div className={cls} style={{ ...place(box), ...(bg ? { backgroundColor: bg } : {}) }} data-tile={c.key} title={c.title}>
      <a
        className="go"
        href={href}
        aria-label={spoken(c)}
        draggable={false}
        onPointerDown={(e) => {
          held.current = false;
          if (e.pointerType !== 'touch' || (!keys.length && !counted)) return;
          hold.current = setTimeout(() => {
            held.current = true;
            pick();
          }, HOLD_MS);
        }}
        onPointerUp={let_}
        onPointerCancel={let_}
        onPointerMove={(e) => (Math.abs(e.movementX) + Math.abs(e.movementY) > 6 ? let_() : undefined)}
        onContextMenu={(e) => (held.current ? e.preventDefault() : undefined)}
        // The press that picked the tile does not open it too.
        onClick={(e) => {
          if (held.current) e.preventDefault();
          held.current = false;
        }}
      />
      <div className="in" style={{ width: box.w - 3, height: box.h - 9 }}>
        {room === 'xs' ? null : <span className="n">{c.name}</span>}
        {part ? room === 'm' && (c.row.frees ?? 0) > 1 ? <div className="f"><span data-drop className="is-link">{c.row.frees} wait on it</span></div> : null : <Facts t={c} room={room} lens={lens} by={by} />}
      </div>
      {part || by !== 'program' ? null : <Bar t={c} />}
      {box.w < 56 || box.h < 30 ? null : (
        <div className="ac">
          {keys.length || counted ? (
            <button type="button" aria-label={`Pick ${c.name}`} aria-pressed={picked} title="Pick" onClick={pick}>
              <Icon name="check" size={12} />
            </button>
          ) : null}
          <button type="button" aria-label={`Hide ${c.name} for now`} title="Hide for now" onClick={() => visit.hide([c.key], keys)}>
            <Icon name="close" size={12} />
          </button>
        </div>
      )}
    </div>
  );
}

/** The arrows of the picked tiles, and of the one pointed at, which quiets every tile it has no part in. */
function Links({ map, f, tiles, picked }: { readonly map: RefObject<HTMLDivElement | null>; readonly f: Field; readonly tiles: readonly Placed[]; readonly picked: readonly string[] }) {
  const [at, setAt] = useState<string | undefined>(undefined);
  useEffect(() => {
    const el = map.current;
    if (!el) return;
    const on = (e: Event): void => setAt((e.target as HTMLElement).closest<HTMLElement>('[data-tile]')?.dataset['tile']);
    const off = (): void => setAt(undefined);
    el.addEventListener('mouseover', on);
    el.addEventListener('focusin', on);
    el.addEventListener('mouseleave', off);
    el.addEventListener('focusout', off);
    return () => {
      el.removeEventListener('mouseover', on);
      el.removeEventListener('focusin', on);
      el.removeEventListener('mouseleave', off);
      el.removeEventListener('focusout', off);
    };
  }, [map]);
  const center = useMemo(() => new Map(tiles.map((t) => [t.cell.key, { x: t.box.x + t.box.w / 2, y: t.box.y + t.box.h / 2 }])), [tiles]);
  const from = [...new Set([...(at ? [at] : []), ...picked])];
  const links = linksOf(f, from).filter((l) => center.has(l.from) && center.has(l.to));
  const lit = at && links.length ? [...from, ...links.flatMap((l) => [l.from, l.to])].join('\n') : undefined;
  useLayoutEffect(() => {
    const keep = lit === undefined ? undefined : new Set(lit.split('\n'));
    for (const t of map.current?.querySelectorAll<HTMLElement>('[data-tile]') ?? []) t.toggleAttribute('data-dim', keep !== undefined && !keep.has(t.dataset['tile']!));
  }, [map, lit, tiles]);
  if (!links.length) return null;
  const path = (l: Link): string => {
    const a = center.get(l.from)!;
    const b = center.get(l.to)!;
    return `M${a.x} ${a.y}Q${(a.x + b.x) / 2 + (b.y - a.y) * 0.12} ${(a.y + b.y) / 2 - (b.x - a.x) * 0.12} ${b.x} ${b.y}`;
  };
  return (
    <svg aria-hidden="true">
      <defs>
        {(['on', 'by'] as const).map((k) => (
          <marker key={k} id={`om-end-${k}`} className={k} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M0 0L10 5L0 10z" />
          </marker>
        ))}
      </defs>
      {links.map((l) => (
        <g key={`${l.from} ${l.to} ${l.kind}`} className={l.kind}>
          <path className="line" d={path(l)} markerEnd={`url(#om-end-${l.kind})`} />
          <circle cx={center.get(l.from)!.x} cy={center.get(l.from)!.y} r="3.5" />
        </g>
      ))}
    </svg>
  );
}

export function WorkMap({ f, regions, by, lens, deep, picks, zoomTo, tileHref }: { readonly f: Field; readonly regions: readonly Region[]; readonly by: WorkGroup; readonly lens: Lens; /** Zoomed to an epic: each tile is one item. */ readonly deep: boolean; readonly picks: ReadonlySet<string>; readonly zoomTo: (at: string) => string; readonly tileHref: (c: Cell) => string }) {
  const map = useRef<HTMLDivElement>(null);
  const { w, h } = useBox(map);
  const laid = useMemo(() => layOut(regions, w, h, by), [regions, w, h, by]);
  useLayoutEffect(() => {
    if (map.current) fit(map.current);
  }, [laid, lens]);
  const picked = useMemo(() => [...new Set([...picks].flatMap((k) => (f.byKey.has(k) ? [tileOf(f.byKey.get(k)!)] : [])))], [f, picks]);
  return (
    <section aria-label="The map of the open work">
      <div ref={map} className="om-map">
        {laid.regions.map(({ region: r, box }) => (
          <div key={r.id} className="om-rl" style={{ left: box.x, top: box.y, width: box.w }}>
            {r.at ? <a href={zoomTo(r.at)}>{r.name}</a> : <b>{r.name}</b>}
            <span data-drop>
              {r.size}
              {by === 'program' ? ' open' : ''}
            </span>
          </div>
        ))}
        {laid.tiles.map((p) => (
          <TileBox key={p.cell.id} p={p} lens={lens} by={by} href={tileHref(p.cell)} picked={isPart(p.cell) ? picks.has(p.cell.key) : p.cell.rows.some((r) => !r.off && picks.has(r.key))} />
        ))}
        {!deep && by === 'program' ? <Links map={map} f={f} tiles={laid.tiles} picked={picked} /> : null}
        {regions.length ? null : <p className="om-none">Nothing here.</p>}
      </div>
      <div className="om-key">
        <span>{deep ? 'Each tile is one item.' : 'Size is open items.'}</span>
        {STATES.map((s) => (
          <span key={s}>
            <i style={{ background: `var(${STATE_COLOR[s]})` }} />
            {STATE_WORD[s]}
          </span>
        ))}
        <span className="hold">Hold a tile to pick it.</span>
      </div>
    </section>
  );
}

