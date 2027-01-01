/**
 * A chart on the page (VAN-5072): the chart engine lays it out at the
 * width it is given (`render/src/chart`), and this draws the scene as SVG
 * elements with hover. A chart along an axis shows every series at the
 * column under the pointer; a slice, a bar, or a cell shows its own tip.
 * Its legend is text under it, so a name never shrinks with the picture.
 */
import { useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { drawChart, type ChartData, type ChartKind, type Light, type Scene, type Shape, type Tip } from '../../../render/src/chart/index.ts';

/** Where the reader points: the tip it shows, and where, in the chart's own units. */
interface Pointed {
  readonly tip: Tip;
  readonly x: number;
  readonly y: number;
  /** The column's x, where a line runs down the plot. */
  readonly column?: number;
}

/** The width of the box a chart sits in, kept as the box changes. */
export function useWidth(): [React.RefObject<HTMLDivElement | null>, number] {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    setWidth(Math.floor(el.clientWidth));
    const seen = new ResizeObserver(([e]) => setWidth(Math.floor(e!.contentRect.width)));
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  return [box, width];
}

function Mark({ s, point }: { readonly s: Shape; readonly point: (tip: Tip | undefined, e: MouseEvent<SVGElement>) => void }) {
  const hover = 'tip' in s && s.tip ? { onMouseMove: (e: MouseEvent<SVGElement>) => point(s.tip, e), onMouseLeave: (e: MouseEvent<SVGElement>) => point(undefined, e) } : {};
  if (s.kind === 'rect') return <rect x={s.x} y={s.y} width={s.w} height={s.h} rx={s.rx} fill={s.fill} fillOpacity={s.opacity} {...hover} />;
  if (s.kind === 'path') return <path d={s.d} fill={s.fill ?? 'none'} stroke={s.stroke} strokeWidth={s.width} strokeLinejoin="round" strokeLinecap="round" strokeDasharray={s.dash ? '5 4' : undefined} fillOpacity={s.opacity} {...hover} />;
  if (s.kind === 'line') return <line x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} stroke={s.stroke} strokeWidth={s.width ?? 1} strokeDasharray={s.dash ? '4 3' : undefined} />;
  return (
    <text x={s.x} y={s.y} fontSize={s.size} fill={s.fill} textAnchor={s.anchor} fontWeight={s.weight}>
      {s.text}
    </text>
  );
}

/** The sign beside what a light means, so a color is never the only thing that says it. */
const SIGN: Readonly<Record<Light, string>> = { ok: '✓', look: '!', off: '✕', info: '' };

/** The mark of a part's color beside its name: a striped part's is striped, and one that means good, worth a look, or bad carries its sign. */
export const Swatch = ({ paint, hatch, light }: { readonly paint: string; readonly hatch?: boolean | undefined; readonly light?: Light | undefined }) =>
  hatch ? (
    <i className="ch-sw pn-hatch" style={{ color: paint }} />
  ) : (
    <i className="ch-sw" style={{ background: paint }} aria-hidden>
      {light ? SIGN[light] : null}
    </i>
  );

/** One laid-out scene, with hover. */
export function SceneView({ scene, label }: { readonly scene: Scene; readonly label: string }) {
  const [at, setAt] = useState<Pointed | undefined>(undefined);
  const local = (e: MouseEvent<SVGElement>): { x: number; y: number } => {
    const r = (e.currentTarget.ownerSVGElement ?? (e.currentTarget as SVGSVGElement)).getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * scene.width, y: ((e.clientY - r.top) / r.height) * scene.height };
  };
  const point = (tip: Tip | undefined, e: MouseEvent<SVGElement>): void => setAt(tip ? { tip, ...local(e) } : undefined);
  const columns = scene.columns;
  const along = (e: MouseEvent<SVGSVGElement>): void => {
    if (!columns?.length) return;
    const { x, y } = local(e);
    const near = columns.reduce((best, c) => (Math.abs(c.x - x) < Math.abs(best.x - x) ? c : best), columns[0]!);
    setAt({ tip: near.tip, x: near.x, y, column: near.x });
  };
  const right = at ? at.x > scene.width * 0.6 : false;
  return (
    <div className="ch-scene">
      <svg viewBox={`0 0 ${scene.width} ${scene.height}`} width={scene.width} height={scene.height} role="img" aria-label={label} onMouseMove={columns ? along : undefined} onMouseLeave={() => setAt(undefined)}>
        {scene.shapes.map((s, i) => (
          <Mark key={i} s={s} point={point} />
        ))}
        {at?.column !== undefined && scene.plot ? <line className="ch-at" x1={at.column} x2={at.column} y1={scene.plot.top} y2={scene.plot.bottom} /> : null}
      </svg>
      {at ? (
        <div className="ch-tip" style={{ left: right ? undefined : at.x + 12, right: right ? scene.width - at.x + 12 : undefined, top: Math.max(0, at.y - 12) }}>
          <b>{at.tip.title}</b>
          {at.tip.rows.map((r) => (
            <span key={r.name}>
              <Swatch paint={r.paint} hatch={r.hatch} light={r.light} />
              {r.name}
              <em>{r.value}</em>
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** A chart of `kind`, as wide as its box and `height` tall, with its legend under it when it has more than one series. */
export function Chart({ kind, data, height, label }: { readonly kind: ChartKind; readonly data: ChartData; readonly height: number; readonly label: string }) {
  const [box, width] = useWidth();
  const scene = useMemo(() => (width > 0 ? drawChart(kind, data, width, height) : undefined), [kind, data, width, height]);
  return (
    <div className={`ch ch-${kind}`} ref={box}>
      {scene ? <SceneView scene={scene} label={label} /> : <div style={{ height }} />}
      {scene && scene.legend.length > 1 ? (
        <ul className="ch-legend">
          {scene.legend.map((l) => (
            <li key={l.name}>
              <Swatch paint={l.paint} hatch={l.hatch} light={l.light} />
              {l.name}
              {l.value ? <em>{l.value}</em> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
