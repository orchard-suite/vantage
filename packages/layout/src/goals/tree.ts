/**
 * Places a goal tree (VAN-5054): the top goals at the head, each goal under
 * the first goal it is part of, each branch as wide as its share. The first
 * levels run across the page and the rest hang under them as rows, so a
 * tree of three goals and one of three hundred both fit a page: the tree
 * tries every count of levels across and keeps the one that fits best. On
 * a page as narrow as a phone every level hangs and the titles take less
 * room, so the tree is read down the page at its own type sizes.
 */
import type { Rect } from '../geometry.ts';
import { fit } from '../roadmap/common.ts';
import type { Label } from '../roadmap/types.ts';
import { RULES } from '../style.ts';
import { wrapText } from '../text/measure.ts';
import type { GoalDensity, GoalMark, GoalNode, GoalTreeData, GoalTreeLayout } from './types.ts';

const G = RULES.goals;
type Sizes = { readonly [K in keyof (typeof G.density)[GoalDensity]]: number };

/** The density a tree of this many goals draws at. */
export const densityOf = (count: number): GoalDensity => (count <= G.roomyMax ? 'roomy' : count <= G.regularMax ? 'regular' : 'dense');

/** One goal in the tree, with the room its card takes and where its block puts it. */
interface Twig {
  readonly node: GoalNode;
  readonly depth: number;
  readonly kids: Twig[];
  /** Its share of the goal it is drawn under. */
  readonly share?: number;
  readonly r: number;
  readonly card: { readonly w: number; readonly h: number };
  /** Set by `measure`: its block, the card's left edge in it, each kid's corner in it, and whether its kids hang. */
  bw: number;
  bh: number;
  cardX: number;
  at: { x: number; y: number }[];
  hang: boolean;
}

const cardOf = (s: Sizes, top: boolean): { w: number; h: number; r: number } => {
  const r = top ? s.top : s.r;
  const words = s.lines * s.title * G.lineHeight + (s.small ? s.small * G.lineHeight : 0);
  return { r, w: 2 * r + G.textGap + s.text, h: Math.ceil(Math.max(2 * r, words)) };
};

/** The trees of a set of goals: each goal under the first goal it is part of that the set holds. A goal that leads back to itself stands at the head. */
function grow(goals: readonly GoalNode[], s: Sizes): { tops: Twig[]; apart: Twig[]; depth: number } {
  const held = new Map(goals.map((g) => [g.key, g]));
  const under = new Map<string, GoalNode[]>();
  const first = (g: GoalNode): GoalNode['parents'][number] | undefined => g.parents.find((p) => p.key !== g.key && held.has(p.key));
  for (const g of goals) {
    const up = first(g)?.key ?? '';
    under.set(up, [...(under.get(up) ?? []), g]);
  }
  const seen = new Set<string>();
  let deepest = 0;
  const twig = (node: GoalNode, depth: number): Twig => {
    seen.add(node.key);
    deepest = Math.max(deepest, depth);
    const { r, w, h } = cardOf(s, depth === 0);
    const share = first(node)?.share;
    const kids = (under.get(node.key) ?? []).filter((k) => !seen.has(k.key)).map((k) => twig(k, depth + 1));
    return { node, depth, kids, ...(share !== undefined ? { share } : {}), r, card: { w, h }, bw: w, bh: h, cardX: 0, at: [], hang: false };
  };
  const heads = (under.get('') ?? []).map((g) => twig(g, 0));
  // A ring of goals, each part of the next, has no head of its own: each one not yet placed stands at the head.
  for (const g of goals) if (!seen.has(g.key)) heads.push(twig(g, 0));
  return { tops: heads.filter((t) => !(t.node.apart && !t.kids.length)), apart: heads.filter((t) => t.node.apart && !t.kids.length), depth: deepest };
}

/** Sizes every block for a count of levels across: a goal at a level short of it sets its kids side by side, and any deeper hangs them as rows. */
function measure(t: Twig, across: number, s: Sizes): void {
  for (const k of t.kids) measure(k, across, s);
  t.hang = t.depth + 1 >= across;
  t.cardX = 0;
  t.at = [];
  if (!t.kids.length) {
    t.bw = t.card.w;
    t.bh = t.card.h;
    return;
  }
  if (t.hang) {
    const x = t.r + s.trunk / 2 + G.spineGap;
    let y = t.card.h;
    for (const k of t.kids) {
      y += s.row;
      t.at.push({ x, y });
      y += k.bh;
    }
    t.bw = Math.max(t.card.w, ...t.kids.map((k) => x + k.bw));
    t.bh = y;
    return;
  }
  let x = 0;
  for (const k of t.kids) {
    t.at.push({ x, y: t.card.h + s.gapY });
    x += k.bw + s.gapX;
  }
  const ring = (i: number): number => t.at[i]!.x + t.kids[i]!.cardX + t.kids[i]!.r;
  // The goal's ring stands over the middle of the rings under it.
  const left = (ring(0) + ring(t.kids.length - 1)) / 2 - t.r;
  if (left < 0) for (const p of t.at) p.x -= left;
  t.cardX = Math.max(0, left);
  t.bw = Math.max(x - s.gapX - Math.min(0, left), t.cardX + t.card.w);
  t.bh = t.card.h + s.gapY + Math.max(...t.kids.map((k) => k.bh));
}

/** The page a tree is fit to: its room inside the padding. A page with no height is as tall as the tree needs. */
interface Page {
  readonly w: number;
  readonly h: number;
}

/** What a caller may say of the page: its whole width, padding and all, and its height when it has one. */
export interface GoalTreeOptions {
  readonly page?: { readonly w: number; readonly h?: number };
}

const pageOf = (o: GoalTreeOptions): Page => (o.page ? { w: Math.max(1, o.page.w - G.pad * 2), h: o.page.h !== undefined ? Math.max(1, o.page.h - G.pad * 2) : Infinity } : G.page);

/** The tops in rows no wider than the page, and the room they take. */
function rows(tops: readonly Twig[], s: Sizes, page: Page): { at: { x: number; y: number }[]; w: number; h: number } {
  const at: { x: number; y: number }[] = [];
  let x = 0;
  let y = 0;
  let tall = 0;
  let wide = 0;
  for (const t of tops) {
    if (x > 0 && x + t.bw > page.w) {
      y += tall + s.gapY;
      x = 0;
      tall = 0;
    }
    at.push({ x, y });
    x += t.bw + s.gapX;
    tall = Math.max(tall, t.bh);
    wide = Math.max(wide, x - s.gapX);
  }
  return { at, w: wide, h: y + tall };
}

/** How much of its own size a picture keeps when it is fit to the page. */
const fitOf = (w: number, h: number, page: Page): number => Math.min(1, page.w / Math.max(1, w), page.h / Math.max(1, h));

const weightOf = (share: number | undefined, kids: number, s: Sizes): number => Math.max(G.thin, (share ?? 1 / Math.max(1, kids)) * s.trunk);

/** The widths of a goal's branches, cut down together when their shares add up to more than the whole. */
function widths(t: Twig, s: Sizes): number[] {
  const raw = t.kids.map((k) => weightOf(k.share, t.kids.length, s));
  const sum = raw.reduce((a, b) => a + b, 0);
  return sum > s.trunk ? raw.map((w) => Math.max(G.thin, (w * s.trunk) / sum)) : raw;
}

const pctOf = (g: GoalNode): number | undefined => (g.attributed === undefined && g.attested === undefined ? undefined : Math.min(1, (g.attributed ?? 0) + (g.attested ?? 0)));

/**
 * The sizes a tree draws at on its page, and the tree grown at them. A page
 * too narrow for the tree with every level hanging gives its titles less
 * room, down to a least; a roomy tree that is still too wide draws at the
 * regular sizes. A tree no squeeze fits keeps the least room and runs past
 * the page.
 */
function sized(goals: readonly GoalNode[], page: Page): { density: GoalDensity; s: Sizes } & ReturnType<typeof grow> {
  const first = densityOf(goals.length);
  let last: ReturnType<typeof sized> | undefined;
  for (const density of first === 'roomy' ? (['roomy', 'regular'] as const) : [first]) {
    const full: Sizes = G.density[density];
    const grown = grow(goals, full);
    // The tree at its narrowest: the count of levels across that leaves its widest block least wide.
    let narrowest = Infinity;
    for (let across = 1; across <= grown.depth + 1; across++) {
      for (const t of grown.tops) measure(t, across, full);
      narrowest = Math.min(narrowest, Math.max(0, ...[...grown.tops, ...grown.apart].map((t) => t.bw)));
    }
    const over = narrowest - page.w;
    if (over <= 0) return { density, s: full, ...grown };
    const s = { ...full, text: Math.max(G.textMin, full.text - over) };
    last = { density, s, ...grow(goals, s) };
    if (full.text - over >= G.textMin) return last;
  }
  return last!;
}

/** The goals of a data set, placed. */
export function layoutGoals(data: GoalTreeData, opts: GoalTreeOptions = {}): GoalTreeLayout {
  const page = pageOf(opts);
  const marks: GoalMark[] = [];
  const boxes: ({ id: string; name: string } & Rect)[] = [];
  if (!data.goals.length) {
    const label: Label = { x: G.pad, y: G.pad + G.empty.base, text: 'No goals to draw.' };
    return { density: densityOf(0), across: 1, width: G.pad * 2 + G.empty.w, height: G.pad * 2 + G.empty.h, marks: [{ t: 'note', label }], boxes };
  }
  const { density, s, tops, apart, depth } = sized(data.goals, page);
  // Every count of levels across, and the one whose picture keeps the most of its size on the page; a tie goes to more levels across.
  let best = { across: 1, fit: -1 };
  for (let across = 1; across <= depth + 1; across++) {
    for (const t of tops) measure(t, across, s);
    const r = rows(tops, s, page);
    const f = fitOf(r.w, r.h, page);
    if (f >= best.fit) best = { across, fit: f };
  }
  for (const t of tops) measure(t, best.across, s);
  const forest = rows(tops, s, page);
  const centers = new Map<string, { x: number; y: number; r: number; quiet: boolean }>();

  const card = (t: Twig, x: number, y: number): void => {
    const g = t.node;
    const cx = x + t.r;
    const cy = y + t.card.h / 2;
    const quiet = g.quiet === true;
    centers.set(g.key, { x: cx, y: cy, r: t.r, quiet });
    const tx = x + 2 * t.r + G.textGap;
    const weight = t.depth === 0 ? 'semibold' : 'medium';
    const wrapped = s.lines > 1 ? wrapText(g.title, s.title, weight, s.text, s.lines, G.lineHeight).lines : [fit(g.title, s.title, weight, s.text)];
    const share = t.share !== undefined ? `${Math.round(t.share * 100)}% share` : undefined;
    // The share stands before the owner, so a long name is what a narrow goal cuts short.
    const facts = s.small ? [g.key, share, g.owner].filter((p): p is string => Boolean(p)).join(' · ') : '';
    const high = wrapped.length * s.title * G.lineHeight + (facts ? s.small * G.lineHeight : 0);
    const top = cy - high / 2;
    const lines = wrapped.map((text, k): Label => ({ x: tx, y: top + (k + 1) * s.title * G.lineHeight - s.title * 0.3, text }));
    const p = pctOf(g);
    marks.push({
      t: 'goal',
      key: g.key,
      ...(g.url ? { url: g.url } : {}),
      cx,
      cy,
      r: t.r,
      band: s.band,
      ...(p !== undefined ? { parts: { attributed: Math.min(1, g.attributed ?? 0), attested: Math.min(1, g.attested ?? 0) } } : {}),
      ...(g.pace !== undefined ? { pace: g.pace } : {}),
      behind: g.behind === true,
      ...(g.confidence ? { confidence: g.confidence } : {}),
      quiet,
      top: t.depth === 0,
      ...(s.pct ? { pct: { x: cx, y: cy + s.pct * 0.36, text: p === undefined ? '–' : density === 'roomy' ? `${Math.round(p * 100)}%` : String(Math.round(p * 100)), anchor: 'middle' as const } } : {}),
      lines,
      ...(facts ? { facts: { x: tx, y: top + high - s.small * 0.3, text: fit(facts, s.small, 'regular', s.text) } } : {}),
      x,
      y,
      w: t.card.w,
      h: t.card.h,
    });
    boxes.push({ id: g.key, name: g.title, x, y, w: t.card.w, h: t.card.h });
  };

  const place = (t: Twig, x: number, y: number): void => {
    card(t, x + t.cardX, y);
    const cx = x + t.cardX + t.r;
    const foot = y + t.card.h / 2 + t.r + G.clear;
    const wide = widths(t, s);
    const all = wide.reduce((a, b) => a + b, 0);
    let used = 0;
    t.kids.forEach((k, i) => {
      const at = t.at[i]!;
      place(k, x + at.x, y + at.y);
      const to = centers.get(k.node.key)!;
      const w = wide[i]!;
      // Side by side, the lines leave in the order of the goals under them; on a spine, the nearest goal takes the lane nearest it, so no line crosses another.
      const lane = t.hang ? cx + all / 2 - used - w / 2 : cx - all / 2 + used + w / 2;
      used += w;
      marks.push(t.hang ? { t: 'branch', from: t.node.key, to: k.node.key, bend: 'hang', x1: lane, y1: foot, x2: to.x - to.r - G.clear, y2: to.y, w, quiet: to.quiet } : { t: 'branch', from: t.node.key, to: k.node.key, bend: 'fan', x1: lane, y1: foot, x2: to.x, y2: to.y - to.r - G.clear, w, quiet: to.quiet });
    });
  };

  tops.forEach((t, i) => place(t, G.pad + forest.at[i]!.x, G.pad + forest.at[i]!.y));
  let width = forest.w;
  let height = forest.h;

  if (apart.length) {
    const cell = apart[0]!.card;
    const room = Math.max(width, Math.min(page.w, apart.length * (cell.w + s.gapX) - s.gapX));
    const cols = Math.max(1, Math.floor((room + s.gapX) / (cell.w + s.gapX)));
    const y0 = (tops.length ? height + G.apart.above : 0) + G.pad;
    marks.push({ t: 'head', label: { x: G.pad, y: y0 + G.apart.base, text: 'Part of nothing' }, note: { x: G.pad + G.apart.note, y: y0 + G.apart.base, text: `${apart.length} · no goal above ${apart.length === 1 ? 'it' : 'them'} and none under ${apart.length === 1 ? 'it' : 'them'}` }, x1: G.pad, x2: G.pad + room, y: y0 + G.apart.head });
    apart.forEach((t, i) => card(t, G.pad + (i % cols) * (cell.w + s.gapX), y0 + G.apart.head + G.apart.under + Math.floor(i / cols) * (cell.h + s.row)));
    width = Math.max(width, room);
    height = y0 - G.pad + G.apart.head + G.apart.under + Math.ceil(apart.length / cols) * (cell.h + s.row) - s.row;
  }

  // A line to each further goal a goal is part of, once every goal has its place.
  for (const g of data.goals) {
    const to = centers.get(g.key);
    const ups = g.parents.filter((p) => p.key !== g.key && centers.has(p.key));
    if (!to || ups.length < 2) continue;
    for (const up of ups.slice(1)) {
      const from = centers.get(up.key)!;
      const kids = data.goals.filter((k) => k.parents.some((p) => p.key === up.key)).length;
      const below = to.y > from.y;
      marks.push({ t: 'branch', from: up.key, to: g.key, bend: 'extra', x1: from.x, y1: from.y + (below ? from.r + G.clear : -from.r - G.clear), x2: to.x, y2: to.y + (below ? -to.r - G.clear : to.r + G.clear), w: weightOf(up.share, kids, s), quiet: to.quiet });
    }
  }
  return { density, across: best.across, width: Math.ceil(width + G.pad * 2), height: Math.ceil(height + G.pad * 2), marks, boxes };
}
