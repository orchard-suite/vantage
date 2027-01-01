/**
 * The plan around an epic, wide (VAN-3181): epics side by side in the
 * order they run, and under each its parts by the area of the product they
 * change. Two epics that work in the same area share a row, so what relates
 * them is seen and never told. Neighbors names each part's feature; the
 * program shows every part as its square alone.
 */
import { lanesOf } from './lanes.ts';
import { isRun, keysOf, nearColumns, programColumns, roomOf, trunkOf } from './columns.ts';
import { el, link, place, ring, squaresOf, svg, type Plan, type Square } from './plan.ts';

/** A line between two columns, and how high it rises over what stands between them. */
interface Edge {
  readonly a: number;
  readonly b: number;
  waits: boolean;
  level: number;
}

const sum = (ns: readonly number[]): number => ns.reduce((a, b) => a + b, 0);

export function drawGrid(box: HTMLElement, p: Plan, w: number, near: boolean): void {
  const { g, here } = p;
  const label = near ? 112 : 92;
  const C = near ? nearColumns(p, w - label) : programColumns(p, w - label);
  const need = C.map((c) => (near ? (isRun(c) ? 90 : 150) : roomOf(p, c)));
  const spare = Math.max(0, w - label - sum(need)) / C.length;
  const cw = need.map((v) => v + spare);
  const x = cw.map((_, i) => label + sum(cw.slice(0, i)));
  const right = label + sum(cw);
  const at = new Map(C.flatMap((c, i) => keysOf(c).map((k) => [k, i] as const)));
  const hi = at.get(here)!;
  const mid = (i: number): number => x[i]! + cw[i]! / 2;
  const radius = (i: number): number => (i === hi ? 10.5 : isRun(C[i]!) ? 12 : 8);
  const lanes = lanesOf(p, C, near);
  const field = place(el('div', 'em-g'), { width: w });
  box.append(field);

  // The lines: straight between neighbors, over the top of what they pass.
  const trunk = trunkOf(p);
  const found = new Map<string, Edge>();
  for (const k of g.path)
    for (const on of g.afterOf(k)) {
      const [a, b] = [at.get(on), at.get(k)];
      if (a === undefined || b === undefined || a === b || !(on === here || k === here || (trunk.has(on) && trunk.has(k)))) continue;
      const id = `${a}>${b}`;
      const had = found.get(id);
      if (had) had.waits ||= g.held(k, on);
      else found.set(id, { a, b, waits: g.held(k, on), level: 0 });
    }
  const edges = [...found.values()].filter((e) => !near || e.a === hi || e.b === hi).sort((e, f) => Math.abs(e.b - e.a) - Math.abs(f.b - f.a));
  const over: { readonly level: number; readonly lo: number; readonly hi: number }[] = [];
  for (const e of edges) {
    const [lo, top] = [Math.min(e.a, e.b), Math.max(e.a, e.b)];
    if (top - lo === 1) continue;
    e.level = 1;
    while (over.some((t) => t.level === e.level && t.lo < top && t.hi > lo)) e.level++;
    over.push({ level: e.level, lo, hi: top });
  }
  const levels = Math.max(0, ...edges.map((e) => e.level));
  const ys = (levels ? levels * 13 + 8 : 0) + 22;

  const areas = lanes.some((l) => !l.away && l.name !== 'Parts') ? el('span', 'em-ar', 'Product area') : undefined;
  if (areas) field.append(areas);
  const heads = C.map((c, i) => {
    let a: HTMLElement;
    if (isRun(c)) {
      const words = [el('em', '', String(c.run.length)), el('b', '', c.label ?? (c.run.length === 1 ? 'more epic' : 'more epics'))];
      a = el(p.route.map ? 'a' : 'span', 'em-c run', ...words);
      if (p.route.map) (a as HTMLAnchorElement).href = p.route.map;
      a.title = c.run.map((k) => p.node(k).title).join('\n');
    } else {
      const n = p.node(c.k);
      const size = p.parts(c.k).length;
      const own = c.k === here;
      a = link(
        n,
        `em-c${own ? ' here' : ''}${g.path.has(c.k) ? ' on' : ''}`,
        ring(p, c.k),
        own && el('s', '', 'This epic'),
        el('b', '', n.name),
        near && n.name !== n.title && el('small', 'full', n.title),
        el('small', '', size ? `${p.count(c.k, 'shipped')} of ${size}` : 'No parts'),
        p.away(c.k) && el('small', '', n.program),
      );
    }
    place(a, { left: x[i]! + (near ? 10 : 3), width: cw[i]! - (near ? 20 : 6), top: ys - (i === hi ? 13 : isRun(c) ? 11 : 9) });
    field.append(a);
    return a;
  });

  // The biggest square that keeps every row short.
  const inLane = (i: number, l: (typeof lanes)[number]): Square[] => keysOf(C[i]!).flatMap((k) => p.parts(k).filter((s) => l.holds(s)));
  const tall = (s: number, between: number): number =>
    sum(lanes.map((l) => Math.max(26, ...C.map((c, i) => (near && !isRun(c) ? 0 : Math.ceil(inLane(i, l).length / Math.max(1, Math.floor((cw[i]! - 14 + between) / (s + between)))) * (s + between) + 12)))));
  const SIZES = [[11, 3], [9, 3], [7, 2], [6, 2], [5, 2]] as const;
  const [s, between] = SIZES.find(([a, b]) => tall(a, b) <= lanes.length * 26 + 90) ?? SIZES[4];
  field.style.setProperty('--s', `${s}px`);
  field.style.setProperty('--g', `${between}px`);
  field.style.setProperty('--r', `${Math.min(3, s / 4)}px`);

  const y0 = Math.max(...heads.map((a) => a.offsetTop + a.offsetHeight)) + 10;
  let y = y0;
  if (areas) place(areas, { top: y - 24 });
  for (const l of lanes) {
    const row = place(el('div', `em-r${l.own ? ' on' : ''}`, el('span', '', l.name)), { top: y, width: right });
    field.append(row);
    const cells = C.flatMap((c, i) => {
      const parts = inLane(i, l);
      if (!parts.length) return [];
      const named = near && !isRun(c);
      const cell = place(el('div', named ? 'em-q named' : 'em-q', ...(named ? byFeature(p, parts, l.away) : squaresOf(p, parts))), { left: x[i]!, width: cw[i]!, top: y });
      field.append(cell);
      return [cell];
    });
    const h = Math.max(24, (row.firstElementChild as HTMLElement).offsetHeight + 6, ...cells.map((c) => c.offsetHeight));
    for (const e of [row, ...cells]) place(e, { height: h });
    y += h;
  }
  const top = near || !levels ? ys - 20 : 0;
  field.prepend(place(el('div', 'em-me'), { left: x[hi]!, width: cw[hi]!, top, height: y + 4 - top }));
  place(field, { height: y + 4 });

  // Where several lines meet one ring, each has its own place on it.
  const fans = new Map<number, { readonly in: Edge[]; readonly out: Edge[] }>();
  const fan = (i: number) => fans.get(i) ?? fans.set(i, { in: [], out: [] }).get(i)!;
  for (const e of edges) if (e.level) fan(Math.min(e.a, e.b)).out.push(e), fan(Math.max(e.a, e.b)).in.push(e);
  const shift = (i: number, e: Edge): number => {
    const f = fan(i);
    const all = [...f.in.sort((a, b) => a.level - b.level), ...f.out.sort((a, b) => b.level - a.level)];
    return (all.indexOf(e) - (all.length - 1) / 2) * Math.min(5, 14 / all.length);
  };
  const rim = (i: number, d: number): number => ys - Math.sqrt(Math.max(0, radius(i) ** 2 - d * d)) - 1;
  const paths = edges.map((e) => {
    const dir = Math.sign(e.b - e.a) || 1;
    const cls = e.waits ? 'e wait' : 'e';
    if (!e.level) return `<path class="${cls}" d="M${mid(e.b) - dir * (radius(e.b) + 1)} ${ys}H${mid(e.a) + dir * (radius(e.a) + 1)}"/>`;
    const Y = ys - 14 - e.level * 13;
    const [da, db] = [shift(e.a, e), shift(e.b, e)];
    const [a, b] = [mid(e.a) + da, mid(e.b) + db];
    return `<path class="${cls}" d="M${b} ${rim(e.b, db)}V${Y + 9}Q${b} ${Y} ${b - dir * 9} ${Y}H${a + dir * 9}Q${a} ${Y} ${a} ${Y + 9}V${rim(e.a, da)}"/>`;
  });
  field.append(svg('em-l', w, y0, paths.join('')));
}

/** A cell of Neighbors: each feature with its parts' squares; one of another program has no features here to name. */
function byFeature(p: Plan, parts: readonly Square[], away: boolean): HTMLElement[] {
  const by = new Map<string, Square[]>();
  for (const x of parts) {
    const name = away ? '' : x.feature || (parts.length <= 4 ? x.title : '');
    by.set(name, [...(by.get(name) ?? []), x]);
  }
  return [...by].map(([name, v]) => el('div', '', el('u', '', ...squaresOf(p, v)), name ? el('span', '', name) : undefined));
}
