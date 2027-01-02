/**
 * The route on an epic's card (VAN-3181): what comes before it, its own
 * parts, and what comes after it, all in one size of square, so how far
 * along the work is and how big it is read in one look. A solid line is a
 * wait that is over and a dotted one still stands. It holds as many epics
 * as the card has room for, nearest first, and counts the rest.
 */
import { COUNTED, SIDES, STANDS, el, link, svg, type Plan } from './plan.ts';

interface Stop {
  /** The epics side by side at this step. */
  readonly ks: string[];
}
interface Laid {
  readonly before: Stop[];
  readonly after: Stop[];
  /** How many more there are on each side. */
  moreBefore: number;
  moreAfter: number;
  readonly use: number;
}

/** One side of the epic while it is laid out. */
interface Side {
  stops: Stop[];
  /** How many of its epics are not placed yet. */
  left: number;
  full: boolean;
}

/** How many squares wide an epic's brick is. */
const across = (n: number): number => Math.ceil(Math.max(n, 1) / (n <= 5 ? 1 : n <= 10 ? 2 : n <= 24 ? 3 : 5));
/** How far apart the dots of a line that waits are (`.er-l.wait`), in pixels. */
const DOT = 7;
/** A phone has room for about this much of a name; its hover card and its own page say the rest. */
const PHONE_NAME = 38;

export function drawStrip(road: HTMLElement, p: Plan, programStep: () => void): void {
  const { g, here } = p;
  const w = road.clientWidth;
  if (!w) return;
  const phone = w < 430;
  const B = g.steps('before');
  const A = g.steps('after');
  const size = (k: string): number => p.parts(k).length;
  const pitch = (k: string): number => (size(k) > 24 ? (phone ? 6 : 8) : size(k) > 15 ? 10 : 14);
  const gap = phone ? 14 : 26;
  const fold = phone ? 30 : 58;
  const own = Math.max(phone ? 92 : 128, across(size(here)) * pitch(here) + 14);

  const widthAt =
    (long: number) =>
    (k: string): number => {
      const n = p.node(k).name.length;
      return Math.max(phone ? 60 : 62, p.wordy(k) + (phone ? 4 : 10), across(size(k)) * pitch(k) + (phone ? 4 : 12), Math.min(long, n > 60 ? 204 : n > 30 ? 140 : n > 20 ? 110 : 0));
    };

  /** Nearest first, a side at a time, while there is room for the count of the rest. */
  const layAt = (long: number): Laid => {
    const width = widthAt(long);
    const sides: [Side, Side] = [
      { stops: [], left: g.up.size, full: false },
      { stops: [], left: g.down.size, full: false },
    ];
    let use = own + (B.length ? gap : 0) + (A.length ? gap : 0);
    for (let i = 0; i < Math.max(B.length, A.length); i++)
      for (const [at, steps] of [B, A].entries()) {
        const side = sides[at]!;
        const step = steps[i];
        if (!step || side.full) continue;
        const show: string[] = [];
        for (const k of step) {
          const rest = side.left - show.length - 1;
          const other = sides[1 - at]!.left > 0 ? fold + gap : 0;
          if (use + width(k) + gap + (rest ? fold + gap : 0) + other > w && (side.stops.length || show.length)) break;
          show.push(k);
          use += width(k) + 8;
        }
        if (!show.length) {
          side.full = true;
          continue;
        }
        use += gap - 8 + (show.length > 1 ? 16 : 0);
        side.stops.push({ ks: show });
        side.left -= show.length;
        if (show.length < step.length) side.full = true;
      }
    for (const s of sides) if (s.left) use += fold + gap;
    return { before: sides[0].stops, after: sides[1].stops, moreBefore: sides[0].left, moreAfter: sides[1].left, use };
  };

  let width = widthAt(0);
  let laid: Laid | undefined;
  for (const long of phone ? [84] : [204, 160, 120]) {
    width = widthAt(long);
    laid = layAt(long);
    if (laid.use <= w) break;
  }
  const { before, after } = laid!;

  const stop = (k: string, s: number, between: number): HTMLElement => {
    const n = p.node(k);
    const brick = el('u', '', ...(size(k) ? p.parts(k).map((x) => el('i', x.at)) : [el('i', n.state)]));
    brick.style.width = `${across(size(k)) * (s + between) - between}px`;
    const mark = el('span', 'er-sqs', brick);
    const words =
      k === here
        ? [
            el('s', '', 'This epic'),
            el('span', 'er-wds', ...SIDES.filter((at) => p.count(k, at)).map((at) => el('span', '', el('i', at), `${p.count(k, at)} ${COUNTED[at]}`))),
          ]
        : [
            el('b', '', phone && n.name.length > PHONE_NAME ? `${n.name.slice(0, PHONE_NAME - 2).replace(/\s+\S*$/, '')}…` : n.name),
            el('small', '', [p.away(k) ? n.program : '', !size(k) ? STANDS[n.state] : g.open(k) ? `${p.count(k, 'shipped')} of ${size(k)}` : ''].filter(Boolean).join(', ')),
          ];
    const a = link(n, `er-s ${n.state}${k === here ? ' here' : ''}`, mark, ...words);
    if (k === here) a.setAttribute('aria-current', 'page');
    a.style.width = `${k === here ? own : width(k)}px`;
    return a;
  };
  const line = (waits: boolean): HTMLElement => (waits ? el('span', 'er-l wait') : el('span', 'er-l', svg('', '100%', 4, '<path d="M1 2H400" class="e"/>')));
  const more = (n: number, words: string): HTMLElement => {
    const b = el('button', 'er-n', el('em', '', String(n)), el('small', '', words)) as HTMLButtonElement;
    b.type = 'button';
    b.title = `See them in ${g.here.program}`;
    b.addEventListener('click', programStep);
    return b;
  };

  const paint = (): void => {
    const shown = [here, ...before.flatMap((x) => x.ks), ...after.flatMap((x) => x.ks)];
    const most = Math.max(...shown.map(size));
    const s = most > 24 ? (phone ? 4 : 6) : most > 15 ? 8 : 11;
    const between = s > 8 ? 3 : 2;
    road.style.setProperty('--s', `${s}px`);
    road.style.setProperty('--g', `${between}px`);
    road.style.setProperty('--r', `${s / 4}px`);
    const step = (x: Stop): HTMLElement => el('span', x.ks.length > 1 ? 'er-g many' : 'er-g', ...x.ks.map((k) => stop(k, s, between)));
    const rest = (set: ReadonlySet<string>, stops: readonly Stop[]): string[] => [...set].filter((k) => !stops.some((x) => x.ks.includes(k)));
    // A count stands for every epic it holds, so its line is dotted while any of them still waits across it, on this epic too.
    const out: HTMLElement[] = [];
    if (laid!.moreBefore) out.push(more(laid!.moreBefore, before.length ? 'more before' : 'before'), line(p.waits(rest(g.up, before), [here, ...before.flatMap((x) => x.ks)])));
    for (let i = before.length - 1; i >= 0; i--) out.push(step(before[i]!), line(p.waits(before[i]!.ks, i ? before[i - 1]!.ks : [here])));
    out.push(stop(here, s, between));
    for (const [i, x] of after.entries()) out.push(line(p.waits(i ? after[i - 1]!.ks : [here], x.ks)), step(x));
    if (laid!.moreAfter) out.push(line(p.waits([here, ...after.flatMap((x) => x.ks)], rest(g.down, after))), more(laid!.moreAfter, after.length ? 'more after' : 'after'));
    if (g.path.size === 1) out.push(el('p', '', 'No other epic comes before or after it.'));
    road.replaceChildren(...out);
    reachSquares(road);
  };
  paint();
  // Still too wide once it is drawn: the outermost stop joins the count on its side, a shipped one first.
  const right = (): number => Math.max(...[...road.children].map((e) => e.getBoundingClientRect().right));
  while ((before.length || after.length) && right() > road.getBoundingClientRect().right + 1) {
    const a = before.at(-1)?.ks.at(-1);
    const b = after.at(-1)?.ks.at(-1);
    const back = b === undefined || (a !== undefined && (!g.open(a) || width(a) > width(b)));
    const side = back ? before : after;
    side.at(-1)!.ks.pop();
    if (!side.at(-1)!.ks.length) side.pop();
    if (back) laid!.moreBefore++;
    else laid!.moreAfter++;
    paint();
  }
}

/** A line between two stops runs on to their squares, past the room their names take. */
function reachSquares(road: HTMLElement): void {
  const marks = (x: Element | null): Element | null => (x?.matches('.er-g:not(.many)') ? x.querySelector('.er-sqs') : null);
  for (const l of road.querySelectorAll('.er-l')) {
    const look = l.classList.contains('wait') ? 'er-arm wait' : 'er-arm';
    marks(l.previousElementSibling)?.append(el('em', look));
    marks(l.nextElementSibling)?.prepend(el('em', look));
  }
  // With a line on one side alone, the squares stay in the middle over the name.
  for (const q of road.querySelectorAll('.er-g:not(.many) .er-sqs')) {
    if (!q.lastElementChild!.matches('.er-arm')) q.append(el('em', 'er-arm no'));
    if (!q.firstElementChild!.matches('.er-arm')) q.prepend(el('em', 'er-arm no'));
  }
  // The dots of a line and of what carries it on keep one beat, so they meet as one line.
  const from = road.getBoundingClientRect().left;
  for (const l of road.querySelectorAll<HTMLElement>('.wait')) l.style.backgroundPositionX = `${(from - l.getBoundingClientRect().left) % DOT}px`;
}
