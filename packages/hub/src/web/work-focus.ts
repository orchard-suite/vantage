/**
 * The Work tab's Focus view: what needs the reader first, then what moves,
 * then what is up and not started, each a short section that says how many
 * it holds and links to the list of all of them. The rest of the work is a
 * shelf of counts, each a link to its list, so the page never draws
 * hundreds of rows to say where the work stands. What waits on the reader
 * is their Desk's rows in this space, so the two never disagree (VAN-3145).
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import type { KindLabel } from '@vantage/model';
import type { KindRow } from '../tracking/kinds.ts';
import type { FindQuery } from '../tracking/where.ts';
import type { Row } from '../tracking/read.ts';
import { deskOf } from '../desk/held.ts';
import { ITEM_FORMS } from '../desk/queue.ts';
import { viewHref } from './work-head.ts';

/** How many rows each section draws before it links to the rest. */
export const FOCUS_ROWS = 5;

/** One section: what it holds, its first rows by key, how many in all, and the list of all of them. */
export interface FocusSection {
  readonly id: 'yours' | 'moving' | 'up';
  readonly title: string;
  readonly keys: readonly string[];
  readonly total: number;
  readonly all?: string;
  /** For a row that waits on the reader: what it asks, in a few words. */
  readonly asks?: Readonly<Record<string, string>>;
}

/** One count on the shelf, and the list it opens. */
export interface FocusShelf {
  readonly text: string;
  readonly n: number;
  readonly href: string;
  readonly done?: true;
}

export interface Focus {
  readonly sections: readonly FocusSection[];
  readonly shelf: readonly FocusShelf[];
}

/** The read the Work tab narrows: the filters in force, its query, and its order. */
export type FocusRead = (extra: FindQuery, limit: number) => Promise<{ rows: readonly Row[]; total: number }>;

/** The horizon label the work is planned by, when its kinds have one. */
function horizonOf(current: KindRow | undefined, kinds: readonly KindRow[]): KindLabel | undefined {
  const labels = current ? current.definition.labels : kinds.flatMap((k) => k.definition.labels);
  return labels.find((l) => l.name === 'horizon' && l.type === 'choice' && !!l.choices?.length);
}

/** The Focus view's sections and shelf, and every row its sections draw. */
export async function focusOf(ctx: AppContext, p: Principal, ws: AccessibleWorkspace, current: KindRow | undefined, kinds: readonly KindRow[], read: FocusRead): Promise<{ focus: Focus; rows: Row[] }> {
  const k = current?.address;
  const list = (query: string): string => viewHref(ws, k, 'list', { query });
  const horizon = horizonOf(current, kinds);
  const first = horizon?.choices?.[0];
  const later = horizon?.choices?.slice(1) ?? [];
  // What waits on the reader here is their Desk's item rows in this space, in the Desk's order.
  const desk = (await deskOf(ctx, p, (s) => s)).desk.rows.filter((r) => ITEM_FORMS.has(r.form) && r.space === ws.slug);
  const [yours, moving, up, ...counts] = await Promise.all([
    desk.length ? read({ keys: desk.map((r) => r.key) }, desk.length) : Promise.resolve({ rows: [], total: 0 }),
    read({ classes: ['in-progress'] }, FOCUS_ROWS + desk.length),
    read({ classes: ['not-started'], ...(first ? { labels: { horizon: first } } : {}) }, FOCUS_ROWS + desk.length),
    ...later.map((c) => read({ classes: ['not-started'], labels: { horizon: c } }, 1)),
    ...(horizon ? [read({ classes: ['not-started'], labelSet: { horizon: false } }, 1)] : []),
    read({ classes: ['done'] }, 1),
    read({ classes: ['parked'] }, 1),
  ]);
  const order = new Map(desk.map((r, i) => [r.key, i]));
  const mine = [...yours.rows].sort((a, b) => (order.get(a.key) ?? 0) - (order.get(b.key) ?? 0));
  const shown = mine.slice(0, FOCUS_ROWS);
  const asks = Object.fromEntries(desk.filter((r) => shown.some((x) => x.key === r.key)).map((r) => [r.key, r.asks ?? r.what]));
  // An item that waits on the reader shows there alone: Moving now and Up leave it out, and their counts with it.
  const held = new Set(mine.map((r) => r.key));
  const others = (got: { rows: readonly Row[]; total: number }, has: (r: Row) => boolean): { rows: Row[]; total: number } => ({ rows: got.rows.filter((r) => !held.has(r.key)).slice(0, FOCUS_ROWS), total: Math.max(0, got.total - mine.filter(has).length) });
  const movingOnly = others(moving, (r) => r.class === 'in-progress');
  const upOnly = others(up, (r) => r.class === 'not-started' && (!first || r.labels['horizon'] === first));
  const upText = first ? `Up ${first}, not started` : 'Not started';
  const sections: FocusSection[] = [
    { id: 'yours', title: 'Waiting on you', keys: shown.map((r) => r.key), total: mine.length, ...(mine.length > FOCUS_ROWS ? { all: '/' } : {}), asks },
    { id: 'moving', title: 'Moving now', keys: movingOnly.rows.map((r) => r.key), total: movingOnly.total, all: list('class: in-progress') },
    { id: 'up', title: upText, keys: upOnly.rows.map((r) => r.key), total: upOnly.total, all: list(first ? `class: not-started label: horizon=${first}` : 'class: not-started') },
  ];
  const n = (i: number): number => counts[i]?.total ?? 0;
  const shelf: FocusShelf[] = [
    ...later.map((c, i) => ({ text: c, n: n(i), href: list(`class: not-started label: horizon=${c}`) })),
    ...(horizon ? [{ text: `no ${horizon.title?.toLowerCase() ?? 'horizon'}`, n: n(later.length), href: list('class: not-started label: horizon=') }] : []),
    { text: 'done', n: n(counts.length - 2), href: list('class: done'), done: true as const },
    { text: 'set aside', n: n(counts.length - 1), href: list('class: parked') },
  ].filter((s) => s.n > 0);
  const seen = new Set<string>();
  const rows = [...shown, ...movingOnly.rows, ...upOnly.rows].filter((r) => !seen.has(r.key) && !!seen.add(r.key));
  return { focus: { sections, shelf }, rows };
}
