/**
 * My work as one list (the approved site plan, VAN-5044 point 4): the same
 * work the lenses lay out (mine-model.ts), drawn by the list engine with
 * the row every list shares. Each lens is a grouping, its columns the
 * groups, so the lens switch only regroups the rows. Work in review rises
 * as a sentence on its group with one act, and Later says what its pile
 * lacks the same way. By when's Now and Next split: each sprint, the
 * reader's asks, and work started by hand are groups of their own under
 * the column's heading. Over the list, three small cards: how much is the
 * reader's move, how much is coming up, and the orders that move.
 */
import { MINE_LENSES, LENS_WORD, type MineLens } from '../prefs/mine.ts';
import type { Display, DisplayOptions } from './list/display.ts';
import type { Cell, Group, Grouping, ListRow, ListSource, Prop, SayPart } from './list/model.ts';
import { ITEM_KEY } from '../tracking/access.ts';
import { layOut, type MineCluster, type MineColumn, type MineGroup, type MineInput, type MineRow } from './mine-model.ts';

/** How many held items each card counts, and how many in all, for its bar. */
export interface MineCards {
  /** Items the reader acts on next. */
  readonly move: number;
  /** Items ready now, due soon, or up next that neither the reader nor their agents move yet. */
  readonly coming: number;
  /** Every item the list holds. */
  readonly all: number;
}

export interface MineList {
  readonly source: ListSource;
  readonly display: Display;
  readonly cards: MineCards;
}

const PROPS: readonly Prop[] = [
  { id: 'state', text: 'Where it stands', track: 'minmax(96px,auto)' },
  { id: 'where', text: 'Program', track: 'minmax(80px,auto)' },
  { id: 'size', text: 'Size', track: 'minmax(32px,auto)' },
  { id: 'who', text: 'Working on it', track: 'minmax(28px,auto)' },
];

/** What a row's tone says in its state cell: the reader's ask stands out in the accent, a stopped run as late. */
const TONE: Partial<Record<NonNullable<MineRow['tone']>, 'ask' | 'late'>> = { ask: 'ask', stopped: 'late' };

function cellsOf(r: MineRow): Record<string, Cell> {
  const tone = r.tone ? TONE[r.tone] : undefined;
  return {
    state: r.act ? { kind: 'act', ...r.act } : { kind: 'text', text: r.state, ...(tone ? { tone } : {}) },
    where: { kind: 'text', text: r.where },
    ...(r.size ? { size: { kind: 'text', text: r.size, tone: 'size' } } : {}),
    ...(r.agent ? { who: { kind: 'face', mark: { kind: 'agent', who: r.agent, live: r.tone === 'agent' } } } : r.holder ? { who: { kind: 'face', mark: { kind: 'person', who: r.holder } } } : {}),
  };
}

function listRowOf(r: MineRow, groups: Record<string, string>): ListRow {
  return {
    key: r.key,
    title: r.title,
    href: r.href,
    cls: r.cls,
    ...(r.tone === 'agent' ? { look: 'building' as const } : r.cls === 'in-progress' ? { look: 'paused' as const } : {}),
    line: r.state,
    cells: cellsOf(r),
    groups,
    // An ask about a document or a challenge is no item, so the bar's acts never reach it.
    ...(ITEM_KEY.test(r.key) ? {} : { unpicked: true }),
  };
}

/** A count in words: one item, 3 items. */
const items = (n: number): string => `${n} item${n === 1 ? '' : 's'}`;

const reviewSay = (c: MineCluster): SayPart[] => [{ text: `${items(c.n)} sit in review: ${c.keys.join(', ')}. ` }, { text: 'Review them as a set', ask: c.ask }];

/** The sentence a column's group says: its work in review as one act, or Later's pile and what it lacks. */
function sayOf(c: MineColumn): SayPart[] | undefined {
  if (c.cluster) return reviewSay(c.cluster);
  const p = c.pile;
  if (!p?.total) return undefined;
  const weeks = p.perWeek > 0 ? Math.round(p.total / p.perWeek) : null;
  const pace = weeks === null ? '' : weeks < 1 ? ' At your pace you finish them in under a week.' : ` At your pace you finish them in about ${weeks} week${weeks === 1 ? '' : 's'}.`;
  const of = p.sample < p.total ? `Of the newest ${p.sample}` : 'Of these';
  return [{ text: `${items(p.total)} not started. ${of}, ${p.lacks.horizon} say no when, ${p.lacks.size} no size, and ${p.lacks.area} no area.${pace} ` }, { text: 'Sort them with Sprout', ask: p.ask }];
}

function groupOf(c: MineColumn): Group {
  const say = sayOf(c);
  return { id: c.id, text: c.title, count: c.n, note: c.hint, ...(say ? { say } : {}) };
}

/** A group of a column that splits, as a group of its own under the column's heading. */
function subOf(c: MineColumn, g: MineGroup): Group {
  const { id = c.id, note, aside, open, cap, bare, tone, kept, cluster } = g;
  return { id, text: g.title, count: g.n, under: { id: c.id, text: c.title, note: c.hint, count: c.n }, ...(note ? { note } : {}), ...(aside ? { aside } : {}), ...(open ? { open } : {}), ...(cap ? { cap } : {}), ...(bare ? { bare } : {}), ...(tone ? { tone } : {}), ...(kept ? { kept } : {}), ...(cluster ? { say: reviewSay(cluster) } : {}) };
}

/** The groups a column draws: itself, or each of its groups under its heading. */
const groupsOf = (c: MineColumn): Group[] => (c.split ? c.groups.map((g) => subOf(c, g)) : [groupOf(c)]);

/** Each row once, in the order By when lists it, and the column it sits in under each lens. */
export function mineList(i: MineInput, lens: MineLens): MineList {
  const lenses = Object.fromEntries(MINE_LENSES.map((l) => [l, layOut(i, l)])) as Record<MineLens, MineColumn[]>;
  const rows = new Map<string, MineRow>();
  const at = new Map<string, Record<string, string>>();
  for (const l of MINE_LENSES)
    for (const c of lenses[l]) {
      const put = (r: MineRow, id: string = c.id): void => {
        if (!rows.has(r.key)) rows.set(r.key, r);
        at.set(r.key, { ...at.get(r.key), [l]: id });
      };
      for (const g of c.groups) for (const r of g.rows) put(r, c.split ? (g.id ?? c.id) : c.id);
      for (const r of c.cluster?.rows ?? []) put(r);
      for (const r of c.pile?.rows ?? []) put(r);
    }
  // A lens that never placed a row puts it where it plainly belongs: its program by name, else the lens's last column.
  for (const r of rows.values())
    for (const l of MINE_LENSES) {
      if (at.get(r.key)?.[l]) continue;
      const cols = lenses[l];
      let id = cols[cols.length - 1]?.id ?? '';
      if (l === 'program') {
        id = `program:${r.where}`;
        if (!cols.some((c) => c.id === id)) cols.push({ id, title: r.where, n: 0, hint: 'open', groups: [] });
        const c = cols.find((x) => x.id === id)!;
        cols[cols.indexOf(c)] = { ...c, n: c.n + 1 };
      }
      at.set(r.key, { ...at.get(r.key), [l]: id });
    }
  const list = [...rows.values()].map((r) => listRowOf(r, at.get(r.key) ?? {}));
  const groupings: Grouping[] = MINE_LENSES.map((l) => ({ id: l, text: LENS_WORD[l], groups: lenses[l].flatMap(groupsOf) }));
  // A group of a column that splits is named by the column first: next:BCN-81 is in Next.
  const where = (l: MineLens, ids: readonly string[]) => list.filter((r) => ids.includes((r.groups[l] ?? '').split(':')[0] ?? '')).map((r) => r.key);
  const move = new Set(where('move', ['yours']));
  // Coming up is what waits to start: work the reader or their agents already move is not coming, it is here.
  const moving = new Set([...move, ...where('move', ['agents'])]);
  const options: DisplayOptions = {
    views: ['list'],
    groups: groupings.map((g) => ({ id: g.id, text: g.text })),
    orders: [{ id: 'mine', text: 'By when it lands' }],
    props: PROPS.map((p) => ({ id: p.id, text: p.text })),
    columns: 'when',
    fallback: { view: 'list', base: { group: 'when', order: 'mine', props: PROPS.map((p) => p.id), density: 'compact' } },
  };
  return {
    source: { label: 'My work', rows: list, total: list.length, props: PROPS, groupings, options, author: false, pick: true, ranked: false, empty: { html: 'Nothing you hold matches.' } },
    display: { view: 'list', group: lens, lanes: 'none', order: 'mine', props: PROPS.map((p) => p.id), density: 'compact' },
    cards: { move: move.size, coming: where('when', ['week', 'next']).filter((k) => !moving.has(k)).length, all: list.length },
  };
}
