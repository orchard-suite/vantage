/**
 * The map at the head of Orchestrate's Epics look, at the zoom of every
 * program (VAN-3180 point 10): the lens bar, then each place as a region
 * and each epic, or each group of its work in no epic, as a tile sized by
 * its open parts. The lens only colors the tiles. A tile's tip holds every
 * fact; pressing one zooms in. A label that does not fit drops its facts,
 * then its name. On a phone the regions stack, each as tall as its work.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { squarify } from '../../../hub/src/web/treemap.ts';
import type { ZoomTerrain } from '../../../hub/src/web/orchestrate-terrain.ts';
import { and, hrefTo, type Board } from './orchestrate-model.ts';
import { LENS_WORD, legendOf, terrainOf, type Fill, type Lens, type Region, type Tile } from './orchestrate-terrain-model.ts';

/** The strip a region's name takes above its tiles. */
const LABEL = 24;
/** Below this width the regions stack, as the page's narrow rules do. */
const PHONE = '(max-width:720px)';

const BAND_COLOR = { calm: 'var(--tile)', watch: 'var(--health-risk)', bad: 'var(--health-off)' } as const;
const colorOf = (f: Fill): string | undefined => ('group' in f ? `var(--group-${f.group})` : 'band' in f ? BAND_COLOR[f.band] : undefined);
const inked = (f: Fill): boolean => 'group' in f || ('band' in f && f.band !== 'calm');

function usePhone(): boolean {
  const [phone, set] = useState(() => matchMedia(PHONE).matches);
  useEffect(() => {
    const q = matchMedia(PHONE);
    const on = (): void => set(q.matches);
    q.addEventListener('change', on);
    return () => q.removeEventListener('change', on);
  }, []);
  return phone;
}

/** The map's box, as drawn now. */
function useBox(): [React.RefObject<HTMLDivElement | null>, { readonly w: number; readonly h: number }] {
  const ref = useRef<HTMLDivElement>(null);
  const [box, set] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = (): void => set((b) => (b.w === el.clientWidth && b.h === el.clientHeight ? b : { w: el.clientWidth, h: el.clientHeight }));
    read();
    const o = new ResizeObserver(read);
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return [ref, box];
}

const px = (x: number, y: number, w: number, h: number): CSSProperties => ({ left: x, top: y, width: w, height: h });

function TileBox({ t, i, at }: { readonly t: Tile; readonly i: number; readonly at: CSSProperties }) {
  const w = Number(at.width);
  const h = Number(at.height);
  const bg = colorOf(t.fill);
  const facts = t.loose ? [`${t.open} item${t.open === 1 ? '' : 's'}`, t.kept].filter(Boolean).join(' · ') : `${t.open} open · ${t.fact}`;
  const cls = ['oz-t', bg ? '' : 'hatch', t.loose && bg ? 'lo' : '', inked(t.fill) ? 'dk' : ''].filter(Boolean).join(' ');
  return (
    <a className={cls} data-i={i} href={t.href} aria-label={`${t.tip.head}: ${t.open} ${t.loose ? 'items' : 'open'}${t.loose ? (t.kept ? `, ${t.kept}` : '') : `, ${t.fact}`}`} style={{ ...at, ...(bg ? { backgroundColor: bg } : {}) }}>
      {w > 64 && h > 30 ? <span className="n">{t.name}</span> : null}
      {w > 90 && h > 52 ? <span className="f">{facts}</span> : null}
    </a>
  );
}

/** One region and its tiles, called in the map's own render so each tile's place in `all` is known before the tip reads it. */
function region(r: Region, w: number, h: number, style: CSSProperties, all: Tile[]) {
  const inner = Math.max(30, h - LABEL);
  const sub = [r.epics ? `${r.epics} epic${r.epics === 1 ? '' : 's'}` : '', r.loose ? `${r.loose} in no epic` : ''].filter(Boolean).join(' · ');
  return (
    <div key={r.id} className="oz-rg" style={style}>
      <div className="oz-rl">
        <b>{r.name}</b>
        <span>
          {r.open} open{sub ? ` · ${sub}` : ''}
        </span>
      </div>
      {squarify(r.tiles, (t) => t.open, w, inner).map((c) => (
        <TileBox key={c.item.key} t={c.item} i={all.push(c.item) - 1} at={px((c.x / 100) * w, LABEL + (c.y / 100) * inner, (c.w / 100) * w, (c.h / 100) * inner)} />
      ))}
    </div>
  );
}

/** The tip under the pointer, kept inside the window. */
function Tip({ t, x, y }: { readonly t: Tile; readonly x: number; readonly y: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.left = `${Math.min(x + 14, innerWidth - el.offsetWidth - 8)}px`;
    el.style.top = `${Math.min(y + 14, innerHeight - el.offsetHeight - 8)}px`;
  });
  return (
    <div ref={ref} className="oz-tip" role="tooltip">
      <b>{t.tip.head}</b>
      <div className="kv">
        {t.tip.rows.map(([k, v]) => (
          <span key={k} className="row">
            <span>{k}</span>
            <span>{v}</span>
          </span>
        ))}
      </div>
      <div className="faint">Press to zoom in.</div>
    </div>
  );
}

export function Terrain({ b, t }: { readonly b: Board; readonly t: ZoomTerrain }) {
  const lens: Lens = b.m.lens;
  const map = useMemo(() => terrainOf(b, t, lens, (at) => hrefTo(b.m, { at })), [b, t, lens]);
  const phone = usePhone();
  const [ref, box] = useBox();
  const [tip, setTip] = useState<{ readonly i: number; readonly x: number; readonly y: number } | null>(null);
  const tiles: Tile[] = [];
  const W = box.w;
  const regions = !W
    ? null
    : phone
      ? map.regions.map((r) => {
          const h = Math.max(70, Math.round(Math.sqrt(r.open) * 26));
          return region(r, W, h, { height: h }, tiles);
        })
      : squarify(map.regions, (r) => r.open, W, box.h).map((c) => {
          const w = (c.w / 100) * W;
          const h = (c.h / 100) * box.h;
          return region(c.item, w, h, px((c.x / 100) * W, (c.y / 100) * box.h, w, h), tiles);
        });
  // A label that does not fit drops its facts, then its name; a region's line drops its counts, then its name. The tip keeps them all.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const over = (x: HTMLElement): boolean => x.scrollHeight > x.clientHeight + 1 || x.scrollWidth > x.clientWidth + 1;
    for (const x of el.querySelectorAll<HTMLElement>('.oz-t, .oz-rl')) {
      x.classList.remove('cut1', 'cut2');
      if (over(x)) x.classList.add('cut1');
      if (over(x)) x.classList.add('cut2');
    }
  });
  const legend = legendOf(lens, t.days);
  const shown = tip ? tiles[tip.i] : undefined;
  return (
    <section className="oz-terrain" aria-label="Every program's work, sized by open parts">
      <div className="oz-lens">
        <span className="oz-seg" role="group" aria-label="Lens">
          {(Object.keys(LENS_WORD) as Lens[]).map((l) => (
            <a key={l} href={hrefTo(b.m, { lens: l })} {...(l === lens ? { 'aria-current': 'page' as const } : {})}>
              {LENS_WORD[l]}
            </a>
          ))}
        </span>
        <span className="lg">
          {legend.map((x) => (
            <span key={x.word}>
              <i className={`sw${colorOf(x.fill) ? '' : ' hatch'}`} style={colorOf(x.fill) ? { background: colorOf(x.fill) } : undefined} />
              {x.word}
            </span>
          ))}
        </span>
        <span className="sp" />
        <span>Size is open parts.</span>
      </div>
      <div
        ref={ref}
        className="oz-map"
        onMouseMove={(ev) => {
          const el = (ev.target as HTMLElement).closest<HTMLElement>('[data-i]');
          setTip(el ? { i: Number(el.dataset.i), x: ev.clientX, y: ev.clientY } : null);
        }}
        onMouseLeave={() => setTip(null)}
      >
        {regions}
      </div>
      {map.empty.length ? (
        <div className="oz-empty-note">
          {and(map.empty)} {map.empty.length === 1 ? 'has' : 'have'} no open roadmap work.
        </div>
      ) : null}
      {shown && tip ? <Tip t={shown} x={tip.x} y={tip.y} /> : null}
    </section>
  );
}
