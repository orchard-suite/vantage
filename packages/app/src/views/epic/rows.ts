/**
 * The plan around an epic on a phone (VAN-3181): the same order, top to
 * bottom, with each epic's parts under its name by area. The line runs down
 * through what is linked; the rest stand beside it.
 */
import { isRun, keysOf, nearColumns, phoneColumns, trunkOf } from './columns.ts';
import { NO_AREA } from './lanes.ts';
import { el, link, ring, squaresOf, svg, type Plan, type Square } from './plan.ts';

/** As many neighbors as a phone shows, in the room a wide page would give them. */
const NEAR_ROOM = 500;

export function drawRows(box: HTMLElement, p: Plan, near: boolean): void {
  const { g, here } = p;
  const C = near ? nearColumns(p, NEAR_ROOM) : phoneColumns(p);
  const areas = p.mine.some((k) => p.parts(k).some((x) => x.area));
  const mine = p.areasOf([here]);
  const at = C.findIndex((c) => !isRun(c) && c.k === here);
  const trunk = trunkOf(p);
  const one = (i: number): string | undefined => {
    const c = C[i];
    return c && !isRun(c) ? c.k : undefined;
  };
  const rail = (near ? [at - 1, at, at + 1] : C.map((_, i) => i)).filter((i) => {
    const k = one(i);
    return k !== undefined && (near ? g.path.has(k) : trunk.has(k));
  });
  const list = el('ol', 'em-t');
  for (const [i, c] of C.entries()) {
    const k = one(i);
    const lit = isRun(c) ? !!c.on : g.path.has(c.k);
    const on = rail.includes(i);
    const by = new Map<string, Square[]>();
    for (const x of keysOf(c).flatMap((e) => p.parts(e))) {
      const name = p.away(x.epic) ? '' : x.area || (areas ? NO_AREA : '');
      by.set(name, [...(by.get(name) ?? []), x]);
    }
    const lines = [...by].map(([name, v]) => el('div', '', el('u', '', ...squaresOf(p, v)), name ? el('span', mine.has(name) ? 'on' : '', name) : undefined));
    const what =
      k === undefined ? '' : k === here ? 'This epic' : p.away(k) ? p.node(k).program : g.held(here, k) ? 'This epic waits on it' : lit && !on ? (g.up.has(k) ? 'Comes before this epic' : 'Comes after this epic') : '';
    const name = el('b', '', k === undefined ? ((isRun(c) && c.label) || 'more epics') : near ? p.node(k).title : p.node(k).name);
    const head =
      k !== undefined
        ? link(p.node(k), '', ring(p, k), name, what ? el('small', '', what) : undefined)
        : el(p.route.map ? 'a' : 'span', 'em-many', el('em', '', String(keysOf(c).length)), name);
    if (k === undefined && p.route.map) (head as HTMLAnchorElement).href = p.route.map;
    list.append(el('li', `${k === here ? 'here ' : ''}${lit ? 'on ' : ''}${on ? '' : 'side'}`.trim(), head, k === undefined ? undefined : el('div', 'em-p', ...(lines.length ? lines : [el('div', '', 'No parts yet')]))));
  }
  box.append(list);
  const o = list.getBoundingClientRect();
  const dot = (i: number): { readonly x: number; readonly y: number; readonly r: number } => {
    const r = list.children[i]!.querySelector('.em-ring')!.getBoundingClientRect();
    return { x: r.x + r.width / 2 - o.x, y: r.y + r.height / 2 - o.y, r: one(i) === here ? 11.5 : 8 };
  };
  const paths = rail.slice(1).map((i, n) => {
    const [a, b] = [dot(rail[n]!), dot(i)];
    return `<path class="${g.held(one(i)!, one(rail[n]!)!) ? 'e wait' : 'e'}" d="M${b.x} ${b.y - b.r}V${a.y + a.r}"/>`;
  });
  list.append(svg('em-l', o.width, o.height, paths.join('')));
}
