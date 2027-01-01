/**
 * Every program at once (VAN-3181): a row for each, and in it one square
 * for each epic, as big as the work in it. The epic in view is ringed and
 * named, and what links to it in another program is pulled out by name at
 * the row's end, with the line that joins the two.
 */
import { el, link, place, svg, type Plan } from './plan.ts';

/** How many linked epics of one program are named before the rest are counted; one more than the limit is named too. */
const NAMED = 3;

export function drawFar(box: HTMLElement, p: Plan, w: number, phone: boolean): void {
  const { g, here } = p;
  const by = new Map<string, string[]>();
  for (const k of g.all) by.set(p.node(k).space, [...(by.get(p.node(k).space) ?? []), k]);
  const linked = new Set(p.foreign.map((k) => p.node(k).space));
  const order = [...by.keys()].sort((a, b) => Number(b === p.space) - Number(a === p.space) || Number(linked.has(b)) - Number(linked.has(a)) || p.sum(by.get(b)!) - p.sum(by.get(a)!) || a.localeCompare(b));
  const label = phone ? 0 : 152;
  const room = linked.size && !phone ? Math.min(300, w * 0.34) : 0;
  const wide = w - label - room - (room ? 28 : 6);
  const field = place(el('div', 'em-g far'), { width: w });
  box.append(field);
  const side = (k: string): number => Math.max(5, Math.round(3.6 * Math.sqrt(p.parts(k).length || 1)));
  const beside = (k: string): boolean => g.beforeOf(here).includes(k) || g.afterOf(here).includes(k);
  const square = (e: HTMLElement, k: string): HTMLElement => {
    const s = side(k);
    place(e, { width: s, height: s });
    e.style.borderRadius = `${s < 9 ? 1.5 : 3}px`;
    return e;
  };
  const pulled = new Map<string, { readonly x: number; readonly y: number }>();
  let own = { x: 0, y: 0, base: 0 };
  let y = 0;
  for (const space of order) {
    const ks = by.get(space)!;
    const home = space === p.space;
    const parts = p.sum(ks);
    const row = place(
      el('div', `em-r${home ? ' on' : linked.has(space) ? ' rel' : ''}`, el('span', '', p.node(ks[0]!).program, el('small', '', `${ks.length} epic${ks.length > 1 ? 's' : ''}, ${parts} part${parts === 1 ? '' : 's'}`))),
      { top: y, width: w },
    );
    field.append(row);
    const top = y + (phone ? 24 : 0);
    const pull = p.foreign.filter((k) => p.node(k).space === space).sort((a, b) => Number(beside(b)) - Number(beside(a)) || g.byPlan(a, b));
    const named = pull.slice(0, pull.length === NAMED + 1 ? NAMED + 1 : NAMED);
    const rest = [...ks].sort(g.byPlan).filter((k) => !named.includes(k));
    const wrap = place(
      el(
        'div',
        'em-e',
        ...rest.map((k) => square(link(p.node(k), `em-sq ${p.node(k).state}${k === here ? ' here' : ''}${g.path.has(k) ? ' lit' : ''}`, el('span', 'sr-only', p.node(k).name)), k)),
      ),
      { left: label, top: top + (home ? 24 : 0), width: wide },
    );
    field.append(wrap);
    let h = wrap.offsetHeight + (phone ? 24 : 0) + (home ? (phone ? 24 : 40) : 0);
    if (home) {
      const q = wrap.querySelector<HTMLElement>('.here')!;
      const name = el('b', 'em-nm', p.node(here).name);
      field.append(name);
      const x = label + q.offsetLeft + q.offsetWidth / 2;
      place(name, { top: top + 6, left: Math.max(label, Math.min(w - name.offsetWidth, x - name.offsetWidth / 2)) });
      own = { x, y: top + 24 + q.offsetTop + q.offsetHeight, base: 0 };
    }
    if (pull.length) {
      const list = el(
        'div',
        'em-x',
        ...named.map((k) => link(p.node(k), '', square(el('i', `em-sq lit ${p.node(k).state}`), k), el('b', '', p.node(k).name), el('small', '', howLinked(p, k)))),
        pull.length > named.length ? el('small', '', `${pull.length - named.length} more`) : undefined,
      );
      place(list, phone ? { left: 0, width: w, top: y + h } : { left: w - room, width: room, top: y });
      field.append(list);
      h = phone ? h + list.offsetHeight : Math.max(h, list.offsetHeight);
      for (const [i, a] of [...list.querySelectorAll('a')].entries()) {
        const q = a.querySelector<HTMLElement>('.em-sq')!;
        pulled.set(named[i]!, { x: w - room + q.offsetLeft, y: y + q.offsetTop + q.offsetHeight / 2 });
      }
    }
    h = Math.max(h, phone ? 0 : (row.firstElementChild as HTMLElement).offsetHeight);
    place(row, { height: h });
    y += h;
    if (home) own = { ...own, base: y - 9 };
  }
  place(field, { height: y });
  if (room) field.append(svg('em-l', w, y, joins(p, pulled, own, w - room - 16)));
}

/** How an epic of another program stands to the one in view. */
function howLinked(p: Plan, k: string): string {
  const { g, here } = p;
  if (g.beforeOf(here).includes(k)) return g.held(k, here) ? 'Waits on this epic' : 'Comes right after this epic';
  if (g.afterOf(here).includes(k)) return g.held(here, k) ? 'This epic waits on it' : 'Comes right before this epic';
  return g.down.has(k) ? 'Further on' : 'Further back';
}

/** The lines from each named epic to the one in view, in two lanes where some waits stand and some are over, so they never cross. */
function joins(p: Plan, pulled: ReadonlyMap<string, { readonly x: number; readonly y: number }>, own: { readonly x: number; readonly y: number; readonly base: number }, gutter: number): string {
  const { g, here } = p;
  const waits = (k: string): boolean => {
    if (g.beforeOf(here).includes(k)) return g.held(k, here);
    if (g.afterOf(here).includes(k)) return g.held(here, k);
    return g.down.has(k) ? g.open(here) && g.open(k) : g.open(k);
  };
  const low = (still: boolean): number => Math.max(0, ...[...pulled].filter(([k]) => waits(k) === still).map(([, at]) => at.y));
  const both = low(true) > 0 && low(false) > 0;
  const draw = ([k, at]: readonly [string, { readonly x: number; readonly y: number }]): string => {
    const still = waits(k);
    const inner = low(still) >= low(!still);
    const X = gutter - (both && inner ? 7 : 0);
    const H = own.x + (both ? (inner ? -3 : 3) : 0);
    const B = own.base - (both && !inner ? 6 : 0);
    return `<path class="${still ? 'e wait' : 'e'}" d="M${at.x - 4} ${at.y}H${X + 7}Q${X} ${at.y} ${X} ${at.y - 7}V${B + 7}Q${X} ${B} ${X - 7} ${B}H${H + 7}Q${H} ${B} ${H} ${Math.max(own.y + 5, B - 7)}V${own.y + 5}"/>`;
  };
  const all = [...pulled];
  return [...all.filter(([k]) => !waits(k)), ...all.filter(([k]) => waits(k))].map(draw).join('');
}
