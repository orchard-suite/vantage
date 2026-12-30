/**
 * The map of Orchestrate (VAN-3180): the open work in view as a picture to
 * look around in. A program is a box, an epic a tile sized by its open
 * work. One program on its own stands in the order its epics start in:
 * what may start now, then what each step opens. A press on a tile opens its card beside it and moves nothing; Look
 * inside gives the epic the whole map. A tick picks a tile, and holding
 * one picks it on a touch screen. Lines say what waits on what
 * (orchestrate-waits.tsx).
 */
import { createPortal } from 'react-dom';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { LENSES, type Lens } from '../../../hub/src/web/orchestrate-work-model.ts';
import { count } from './orchestrate-model.ts';
import { Tick, useOz } from './orchestrate-kit.tsx';
import { Filters } from './orchestrate-filter.tsx';
import { Dock } from './orchestrate-dock.tsx';
import { Card } from './orchestrate-card.tsx';
import { onePlace } from './orchestrate-starts.ts';
import { bandsIn, itemsOf, keyOf, programsOf, sumsOf, type Bands, type Box, type Region, type Tile } from './orchestrate-tiles.ts';
import { picks, usePicks } from './orchestrate-visit.ts';
import { mapWaits, WaitLines } from './orchestrate-waits.tsx';

const LENS_WORD: Readonly<Record<Lens, string>> = { state: 'State', sitting: 'Sitting', blocked: 'Blocked', friction: 'Friction', done: 'Done by' };
const LENS_SAYS: Readonly<Record<Lens, string>> = { state: 'Where the work stands', sitting: 'How long since anything in it shipped', blocked: 'How much of it waits on other work', friction: 'Snags agents hit on it lately', done: 'When its plan is likely done' };
/** How long a finger holds a tile before it is picked. */
const HOLD_MS = 450;
const PHONE = 700;

/** The map's own width, and the height the window leaves it. */
function useRoom(ref: RefObject<HTMLDivElement | null>): { readonly w: number; readonly h: number } {
  const [room, set] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = (): void => {
      const phone = window.innerWidth <= PHONE;
      const next = { w: el.firstElementChild!.clientWidth, h: phone ? 900 : Math.max(520, el.clientHeight - 18) };
      set((r) => (r.w === next.w && r.h === next.h ? r : next));
    };
    read();
    const o = new ResizeObserver(read);
    o.observe(el);
    return () => o.disconnect();
  }, [ref]);
  return room;
}

const place = (b: Box, gap: number): CSSProperties => ({ left: b.x + gap / 2, top: b.y + gap / 2, width: Math.max(0, b.w - gap), height: Math.max(0, b.h - gap) });

function TileBox({ t, box, on, picked, open }: { readonly t: Tile; readonly box: Box; readonly on: boolean; readonly picked: boolean; readonly open: (key: string) => void }) {
  const hold = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const held = useRef(false);
  const letGo = (): void => clearTimeout(hold.current);
  const sub = box.w > 96 && box.h >= 48;
  const behind = sub && box.h >= 84 ? t.behind : undefined;
  const lines = Math.floor((box.h - (sub ? 32 : 14) - (behind ? 18 : 0)) / 16);
  const says = `${t.title}: ${t.sub}${t.behind ? `, ${t.behind}` : ''}`;
  const share = (n: number): string => `${(100 * n) / t.sum.open}%`;
  return (
    <div
      role="button"
      tabIndex={0}
      data-tile={t.key}
      className={`otl ${t.tone}${t.first ? ` first ${t.first}` : ''}${on ? ' on' : ''}`}
      style={place(box, 2)}
      title={says}
      aria-label={says}
      onClick={() => {
        if (!held.current) open(t.key);
        held.current = false;
      }}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
        e.preventDefault();
        open(t.key);
      }}
      onPointerDown={(e) => {
        held.current = false;
        if (e.pointerType !== 'touch') return;
        hold.current = setTimeout(() => {
          held.current = true;
          picks.toggle([t.key]);
        }, HOLD_MS);
      }}
      onPointerUp={letGo}
      onPointerCancel={letGo}
      onPointerMove={(e) => (Math.abs(e.movementX) + Math.abs(e.movementY) > 6 ? letGo() : undefined)}
      onContextMenu={(e) => (held.current ? e.preventDefault() : undefined)}
    >
      {box.w > 78 && lines > 0 ? (
        <>
          <span className="n" style={{ WebkitLineClamp: lines }}>
            {t.title}
          </span>
          {sub ? <small>{t.sub}</small> : null}
          {behind ? <small className="holds">{behind}</small> : null}
        </>
      ) : null}
      <Tick on={picked} label={`Pick ${t.title}`} onPick={() => picks.toggle([t.key])} />
      {t.item ? null : (
        <span className="bar" aria-hidden="true">
          <i style={{ width: share(t.sum.building), background: 'var(--group-building)' }} />
          <i style={{ width: share(t.sum.planned), background: 'var(--accent)' }} />
        </span>
      )}
    </div>
  );
}

export function MapTab() {
  const { p, v, n, today, go } = useOz();
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const { w, h } = useRoom(box);
  const on = usePicks();
  // One place's epics stand in the order they start in; several places stand as boxes.
  const one = p.in || !p.work?.starts ? undefined : onePlace(p);
  const bands = useMemo<Bands | undefined>(() => (one ? bandsIn(p, v, n, one, w, h, today, w <= PHONE) : undefined), [p, v, n, one, w, h, today]);
  const regions = useMemo<readonly Region[]>(() => (p.in || one ? [] : programsOf(p, v, n, w, h, today)), [p, v, n, one, w, h, today]);
  const inside = useMemo(() => (p.in ? itemsOf(p, v, n, w, h, today) : []), [p, v, n, w, h, today]);
  const tiles = useMemo(() => (p.in ? inside : (bands?.tiles ?? regions.flatMap((r) => r.tiles))), [p.in, inside, bands, regions]);
  const at = tiles.find((t) => t.tile.key === p.at);
  const waits = useMemo(() => mapWaits(p.work, tiles.map((t) => t.tile)), [p.work, tiles]);
  const kept = useMemo(() => [...new Set([...on, ...(p.at ? [p.at] : [])])], [on, p.at]);
  const open = useCallback((key: string) => go({ in: p.in, at: p.at === key ? undefined : key }, true), [go, p.in, p.at]);
  const shut = useCallback(() => go({ in: p.in, at: undefined }, true), [go, p.in]);
  const { at: atKey } = p;
  useEffect(() => {
    if (!atKey) return;
    const key = (e: KeyboardEvent): void => void (e.key === 'Escape' && shut());
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [atKey, shut]);
  const lane = p.program ?? p.work?.epics.find((e) => e.key === p.in)?.lane ?? (p.in?.startsWith('loose:') ? p.in.slice(6) : undefined);
  const laneName = lane ? n.lane.get(lane) : undefined;
  const epicName = p.in ? (p.in.startsWith('loose:') ? 'In no epic' : (n.epic.get(p.in) ?? p.in)) : undefined;
  return (
    <div className="oz-work wkb all">
      <div className="fbar">
        {laneName || epicName ? (
          <nav className="crumb" aria-label="Where the map is">
            <button type="button" onClick={() => go({ in: undefined, program: undefined })}>
              All programs
            </button>
            {laneName ? (
              <>
                {' / '}
                {epicName ? (
                  <button type="button" onClick={() => go({ in: undefined, program: lane })}>
                    {laneName}
                  </button>
                ) : (
                  <b>{laneName}</b>
                )}
              </>
            ) : null}
            {epicName ? (
              <>
                {' / '}
                <b>{epicName}</b>
              </>
            ) : null}
          </nav>
        ) : null}
        <span className="m">Color by</span>
        <span className="oseg" role="group" aria-label="Color by">
          {LENSES.map((l) => (
            <button key={l} type="button" title={LENS_SAYS[l]} aria-pressed={l === p.lens} className={l === p.lens ? 'on' : l === 'friction' || l === 'done' ? 'dn' : ''} onClick={() => go({ in: p.in, at: p.at, lens: l === 'state' ? undefined : l }, true)}>
              {LENS_WORD[l]}
            </button>
          ))}
        </span>
        <Filters />
        <span className="sp" />
        <span className="m dn">Press a tile to see what is in it</span>
      </div>
      <div className="tw" ref={box}>
        <div className="tm" ref={frame} style={{ height: bands?.h ?? h }}>
          {bands?.heads.map((b) => (
            <h3 key={b.name} className="bandh" style={{ left: b.box.x, top: b.box.y, width: b.box.w }}>
              {b.name}
              {b.says ? <span>{b.says}</span> : null}
            </h3>
          ))}
          {regions.map((r) => (
            <div key={r.id} className="pg" style={place(r.box, 6)}>
              <button type="button" className="pname" title={`Give ${r.name} the whole map`} onClick={() => go({ program: r.id })}>
                <span>{r.name}</span>
                <i>{r.open}</i>
              </button>
            </div>
          ))}
          {tiles.map((t) => (
            <TileBox key={t.tile.key} t={t.tile} box={t.box} on={t.tile.key === p.at} picked={on.has(t.tile.key)} open={open} />
          ))}
          <WaitLines map={frame} waits={waits} tiles={tiles} kept={kept} />
          {at && w > PHONE ? <Card key={at.tile.key} t={at.tile} frame={frame} close={shut} /> : null}
          {w && !tiles.length ? <p className="oz-empty">{p.work && v.settled && !(p.in && p.work.rest) ? 'No open work here.' : 'Reading the work…'}</p> : null}
        </div>
        {p.in ? null : <Teams />}
      </div>
      {at && w && w <= PHONE ? createPortal(<Card key={at.tile.key} t={at.tile} close={shut} />, box.current!.closest('.oz')!) : null}
      <Key tiles={tiles.map((t) => t.tile)} />
      <Dock />
    </div>
  );
}

/** What the colors on the map mean, at its foot: the bar of picks stands in its place. */
function Key({ tiles }: { readonly tiles: readonly Tile[] }) {
  const { p } = useOz();
  const lines = keyOf(p.lens, tiles);
  if (!lines.length) return null;
  return (
    <ul className="mkey" aria-label="What the colors mean">
      {lines.map((l) => (
        <li key={l.says}>
          <i className={`kchip ${l.tone}${l.first ? ` first ${l.first}` : ''}`} aria-hidden="true" />
          {l.says}
        </li>
      ))}
    </ul>
  );
}

/** What each department and team above the programs holds, under the map. */
function Teams() {
  const { p, v } = useOz();
  if (!p.folds.length) return null;
  const up = new Map(p.folds.map((f) => [f.id, f.parent]));
  const n = new Map<string, { open: number; building: number }>();
  for (const { lane, sum } of sumsOf(p, v)) {
    for (let f = lane ? p.foldOf[lane] : undefined; f; f = up.get(f)) {
      const t = n.get(f) ?? n.set(f, { open: 0, building: 0 }).get(f)!;
      t.open += sum.open;
      t.building += sum.building;
    }
  }
  return (
    <section className="tms" aria-label="By team">
      <h3>By team</h3>
      {p.folds.map((f) => {
        const t = n.get(f.id);
        return t ? (
          <div key={f.id}>
            <b>{f.name}</b>
            <span>{count(t.open, 'open item')}</span>
            <span>{t.building ? `${t.building} building` : ''}</span>
          </div>
        ) : null;
      })}
    </section>
  );
}
