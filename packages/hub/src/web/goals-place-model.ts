/**
 * The Goals place as its page draws it (VAN-5054): the scope switch, the
 * year, and two lenses on the cut's goals. The first is one picture, the
 * tree the layout engine draws: a person's own lines of sight, or a
 * scope's whole tree with the line above it. The second is a table the
 * list engine lays out (VAN-5017), nested under the goals they are part
 * of. The table is the
 * item query over goals: its filter is the query every list reads, and a
 * saved view is that query, saved. A goal that is part of nothing sits in
 * a group of its own. A goal reads as its kind's word for its shape: one
 * with child goals, one with a measure and none.
 */
import type { AppContext } from '../context.ts';
import { reviewOf, type GoalsReview } from './goals-review.ts';
import type { Principal } from '../auth/principal.ts';
import { dayOf } from '../day.ts';
import { GOALS_PLACE, mineAt } from '../prefs/display.ts';
import { readPrefs } from '../prefs/repo.ts';
import { valueText, type GoalView } from '../tracking/goal.ts';
import { totalOf } from '../tracking/goal-parts.ts';
import { goalStatus, paceIn, paceMark, paceText, STATUS_WORDS, type GoalStatus, type Past } from '../tracking/goal-pace.ts';
import { cutNamed, cutsFor, MINE_CUT, placeGoals, shapeBadge, shapeOf, shapeWord, standsApart, teamsOf, wordOf, type AboveGoal, type Cut, type PlaceGoal } from '../tracking/goals-place.ts';
import { kindNamed, stateOf, type KindDef } from '../tracking/kinds.ts';
import { goalsHeat, type PlaceHeat } from './goals-heat-model.ts';
import { allOf, parseQuery } from '../tracking/query.ts';
import { ownSaved, type SavedQuery } from '../tracking/saved-query.ts';
import { isView, resolveDisplay, VIEW_TEXT, type Display, type DisplayOptions, type Source, type ViewId } from './list/display.ts';
import { hueOf, type Cell, type Grouping, type ListRow, type ListSource, type Prop } from './list/model.ts';
import { barAt, type FilterBar } from './work-bulk.ts';
import type { WorkPop } from './work-page.ts';
import { savedClause, type WorkViewLink, type WorkViews } from './work-saved.ts';
import { shortDay } from './work-source.ts';
import type { ViewTab } from './view-tabs.ts';

/** Where the place is. */
export const GOALS = '/goals';

/** Where the hub draws a cut's picture for the reader who asks, and where it makes a deck of it. */
const PICTURE_AT = '/api/v1/goals/picture';
const DECK_AT = '/api/v1/goals/deck';

/** The grouping the nested table lays its top rows out in: a line of goals, or a goal that is part of nothing. */
const TREE_GROUP = 'line';
const APART = 'apart';

/** The query a saved view of the place keeps before the reader's own: it names goals. */
const GOAL_QUERY = 'base: goal';

/** The picture's lens; the place opens on it. */
const PICTURE: ViewId = 'picture';

/** The heat map's lens: scopes down, months across. */
const HEAT: ViewId = 'heat';

const VIEWS: readonly ViewId[] = [PICTURE, 'tree', 'table', HEAT];

const VIEW_ICONS = { picture: 'target', tree: 'tree', table: 'table', heat: 'grid' } as const;

const PROPS: readonly Prop[] = [
  { id: 'shape', text: 'Shape', track: 'max-content' },
  { id: 'team', text: 'Team', track: 'max-content', line: 'minmax(190px,max-content)' },
  { id: 'progress', text: 'Progress', head: 'Progress against its own pace', track: 'minmax(170px,1fr)', line: '300px' },
  { id: 'pace', text: 'Pace', track: 'max-content' },
  { id: 'confidence', text: 'Confidence', track: 'max-content' },
  { id: 'owner', text: 'Owner', track: 'max-content', line: 'minmax(150px,max-content)' },
  { id: 'state', text: 'State', track: 'max-content' },
  { id: 'weight', text: 'Weight', track: 'max-content' },
  { id: 'share', text: 'Share', track: 'max-content' },
  { id: 'measure', text: 'Measure', track: 'max-content' },
  { id: 'period', text: 'Period', track: 'max-content' },
  { id: 'where', text: 'Space', track: 'max-content' },
  { id: 'updated', text: 'Updated', track: 'max-content' },
];

const ORDERS = [
  { id: 'weight', text: 'Heaviest first' },
  { id: 'progress', text: 'Least progress first' },
  { id: 'behind', text: 'Furthest behind its pace' },
  { id: 'updated', text: 'Updated' },
  { id: 'key', text: 'Key' },
] as const;

const OPTIONS: DisplayOptions = {
  views: VIEWS,
  groups: [{ id: 'none', text: 'None' }],
  orders: ORDERS,
  props: PROPS,
  columns: 'none',
  fallback: { view: PICTURE, base: { group: 'none', order: 'weight', props: ['team', 'owner', 'progress'], density: 'comfortable' } },
};

/** One choice of the switch, as a link. */
export interface CutLink {
  readonly id: string;
  readonly text: string;
  readonly href: string;
  readonly on: boolean;
  /** The scope's level in the estate's own word, for the link's title. */
  readonly level?: string;
}

/** The picture of a cut: where the page reads it at its own width and theme, and where the same picture leaves the place. */
export interface PlacePicture {
  /** What the picture shows, in words, for a reader who cannot see it. */
  readonly label: string;
  /** The picture as an SVG; the page adds its width, its theme, and ground=none. */
  readonly svg: string;
  /** The picture as a PNG, as this reader sees the cut now. */
  readonly png: string;
  /** Where the page posts, and what, to make a deck of one slide that shows it. */
  readonly deck: { readonly at: string; readonly body: { readonly cut: string; readonly year: number } };
  /** Nothing to draw: the cut holds no goal this year. */
  readonly empty: boolean;
}

export interface GoalsPlaceModel {
  /** The reader may see no goal at all this year: the page says what Goals holds and how it fills, in place of its views (VAN-5066). */
  readonly fresh?: true;
  readonly year: number;
  readonly years: readonly { readonly year: number; readonly href: string; readonly on: boolean }[];
  readonly cuts: readonly CutLink[];
  /** What the page shows, in words: how many goals, of which cut and year. */
  readonly words: string;
  readonly tabs: { readonly label: string; readonly tabs: readonly ViewTab[] };
  readonly filter: FilterBar;
  readonly views: WorkViews;
  readonly pop: WorkPop;
  readonly list: { readonly source: ListSource; readonly display: Display & { readonly source: Source } };
  /** The picture, when it is the lens on show. */
  readonly picture?: PlacePicture;
  /** The heat map, when it is the lens on show. */
  readonly heat?: PlaceHeat;
  /** A view the address named that the reader does not open on yet: the page remembers it. */
  readonly remember?: ViewId;
  /** The line above the tree: how many of its rows stand at each status, at risk first, and how much of the year has passed. */
  readonly tally?: Tally;
  /** On Mine: the reader's review weights, checkpoints with their packs, and reports. */
  readonly review?: GoalsReview;
}

export interface Tally {
  readonly counts: readonly { readonly status: GoalStatus; readonly n: number; readonly text: string }[];
  /** How much of this year has passed, in words; only for the year it is now. */
  readonly pace?: string;
}

const TALLY: readonly GoalStatus[] = ['risk', 'track', 'met'];

/** How many rows stand at each status, at risk first, and the year's pace today; nothing when no row has a status. */
function tallyOf(rows: readonly ListRow[], year: number, now: number): Tally | undefined {
  const n = new Map<GoalStatus, number>();
  for (const r of rows) {
    const c = r.cells['progress'];
    const total = c?.kind === 'progress' ? totalOf(c.parts) : undefined;
    const s = c?.kind === 'progress' && total !== undefined ? goalStatus(total, c.pace) : undefined;
    if (s) n.set(s, (n.get(s) ?? 0) + 1);
  }
  if (!n.size) return undefined;
  const pace = year === now ? paceIn({ start: `${year}-01-01`, end: `${year}-12-31` }, dayOf()) : undefined;
  return { counts: TALLY.map((s) => ({ status: s, n: n.get(s) ?? 0, text: STATUS_WORDS[s].toLowerCase() })), ...(pace !== undefined ? { pace: `Pace today: ${Math.round(pace * 100)}% of the year` } : {}) };
}

/** What the address names: the cut, the year, the view, and the filter. */
export interface PlaceAsk {
  readonly cut?: string | undefined;
  readonly year?: number | undefined;
  readonly view?: string | undefined;
  readonly query?: string | undefined;
}

/** The place's address for a cut, a year, a view, and a filter; what is absent is the place's own choice. */
export function placeHref(a: PlaceAsk, at: string = GOALS): string {
  const p = new URLSearchParams();
  if (a.cut) p.set('cut', a.cut);
  if (a.year !== undefined) p.set('year', String(a.year));
  if (a.view) p.set('view', a.view);
  if (a.query?.trim()) p.set('query', a.query.trim());
  const q = p.toString();
  return q ? `${at}?${q}` : at;
}

const text = (t: string, more: Omit<Extract<Cell, { kind: 'text' }>, 'kind' | 'text'> = {}): Cell => ({ kind: 'text', text: t, ...more });
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
/** How far a goal is behind its own pace, in points; none for a goal with no period. */
const gap = (g: GoalView): number => (g.pace === undefined ? -Infinity : g.pace - (g.progress ?? 0));

const SORTS: Readonly<Record<string, (a: PlaceGoal, b: PlaceGoal) => number>> = {
  weight: (a, b) => Number(b.row.labels['weight'] ?? -1) - Number(a.row.labels['weight'] ?? -1),
  progress: (a, b) => (a.goal.progress ?? -1) - (b.goal.progress ?? -1),
  behind: (a, b) => gap(b.goal) - gap(a.goal),
  updated: (a, b) => b.row.updated.localeCompare(a.row.updated),
  key: () => 0,
};

/** The team a goal serves, by name, with its scope's own color. */
type Teams = ReadonlyMap<string, { readonly id: string; readonly name: string }>;
const teamCell = (teams: Teams, key: string): Record<string, Cell> => {
  const t = teams.get(key);
  return t ? { team: text(t.name, { hue: hueOf(t.id), title: 'The team it serves' }) } : {};
};

/** Its shape's badge, an Objective's violet and a Key Result's amber, and an Objective drawn a shade stronger. */
const shapeMarks = (word: string, parent: boolean): Pick<ListRow, 'badge' | 'strong'> => ({ badge: { text: shapeBadge(word), title: word, tone: parent ? 'violet' : 'amber' }, ...(parent ? { strong: true } : {}) });

/** The goals it is part of past the first, which the tree nests it under, as a pill after its title. */
function alsoIn(parents: readonly { readonly key: string }[], def: KindDef | undefined): Pick<ListRow, 'tag'> {
  const more = parents.slice(1).map((x) => x.key);
  if (!more.length) return {};
  const word = wordOf('parent', def).toLowerCase();
  return { tag: { text: `+${more.length} more ${more.length === 1 ? word : `${word}s`}`, title: `Also part of ${more.join(', ')}` } };
}

/** A measure gone past its target: how far, and in words; nothing while it has not. */
function pastTarget(m: GoalView['measure']): Past | undefined {
  const base = m.baseline ?? 0;
  if (m.target === undefined || m.current === undefined || m.target === base) return undefined;
  const share = (m.current - base) / (m.target - base);
  return share > 1 ? { share, words: `${valueText(m.current, m.unit)} of ${valueText(m.target, m.unit)}` } : undefined;
}

function rowOf(g: PlaceGoal, def: KindDef | undefined, teams: Teams): ListRow {
  const { row: r, goal } = g;
  const pace = paceMark(goal);
  const weight = r.labels['weight'];
  const share = goal.parents[0]?.share;
  const m = goal.measure;
  const state = (def ? stateOf(def, r.state)?.text : undefined) ?? cap(r.state);
  const past = pastTarget(m);
  const cells: Record<string, Cell> = {
    shape: text(shapeWord(goal, def)),
    ...teamCell(teams, r.key),
    progress: { kind: 'progress', parts: { ...(goal.attributed !== undefined ? { attributed: goal.attributed } : {}), attested: goal.attested }, label: r.key, ...(pace ? { pace } : {}), ...(past ? { past } : {}) },
    owner: r.owner ? { kind: 'person', who: r.owner } : { kind: 'nobody' },
    state: text(state),
    where: text(r.workspace, { title: 'The space that keeps it' }),
    updated: text(shortDay(r.updated)),
    ...(pace ? { pace: pace.behind ? { kind: 'pill', tone: 'warn', text: 'Behind', title: cap(paceText(pace.at, true)) } : text('On pace', { title: cap(paceText(pace.at, false)) }) } : {}),
    ...(goal.confidence ? { confidence: goal.confidence.level === 'low' ? { kind: 'pill', tone: 'bad', text: 'Low confidence', title: `Its owner said so on ${goal.confidence.at.slice(0, 10)}` } : text(`${cap(goal.confidence.level)} confidence`, { title: `Its owner said so on ${goal.confidence.at.slice(0, 10)}` }) } : {}),
    ...(typeof weight === 'number' ? { weight: text(`${weight}%`, { title: "Its owner's review weight" }) } : {}),
    ...(share !== undefined ? { share: text(`${share}%`, { title: `Its share of ${goal.parents[0]!.key}` }) } : {}),
    ...(m.target !== undefined ? { measure: text(`${m.current !== undefined ? valueText(m.current, undefined) : 'No value'} of ${valueText(m.target, m.unit)}`) } : {}),
    ...(goal.period ? { period: text(`${shortDay(goal.period.start)} to ${shortDay(goal.period.end)}`) } : {}),
  };
  const total = totalOf({ ...(goal.attributed !== undefined ? { attributed: goal.attributed } : {}), attested: goal.attested });
  return {
    key: r.key,
    title: r.title,
    href: `/w/${encodeURIComponent(r.workspace)}/work/${encodeURIComponent(r.key)}`,
    cls: r.class,
    ...shapeMarks(shapeWord(goal, def), shapeOf(goal) === 'parent'),
    line: `${state}${total !== undefined ? `, ${Math.round(total * 100)}%` : ''}`,
    ...alsoIn(goal.parents, def),
    cells,
    groups: { [TREE_GROUP]: standsApart(goal) ? APART : '' },
    ...(g.parent ? { parent: g.parent } : {}),
    ...(r.class === 'done' || r.class === 'parked' ? { quiet: true } : {}),
  };
}

/** A goal above the cut, as the line of a goal in it shows it: the little any reader of that goal sees, drawn quieter. */
function aboveRow(a: AboveGoal, def: KindDef | undefined, teams: Teams): ListRow {
  const g = a.goal;
  const pace = paceMark(g);
  const state = (def ? stateOf(def, g.state)?.text : undefined) ?? cap(g.state);
  const parts = { ...(g.attributed !== undefined ? { attributed: g.attributed } : {}), attested: g.attested };
  return {
    key: g.key,
    title: g.title,
    href: `/w/${encodeURIComponent(g.workspace)}/work/${encodeURIComponent(g.key)}`,
    cls: g.class,
    ...shapeMarks(wordOf('parent', def), true),
    line: `${state}${g.progress !== undefined ? `, ${Math.round(g.progress * 100)}%` : ''}, above this cut${g.closed ? '; you may not open it' : ''}`,
    ...alsoIn(a.parents, def),
    cells: {
      shape: text(wordOf('parent', def), { title: g.closed ? 'Above this cut; you may not open it' : 'Above this cut' }),
      ...teamCell(teams, g.key),
      progress: { kind: 'progress', parts, label: g.key, ...(pace ? { pace } : {}) },
      owner: g.owner ? { kind: 'person', who: g.owner } : { kind: 'nobody' },
      state: text(state),
      where: text(g.workspace, { title: 'The space that keeps it' }),
      ...(pace ? { pace: pace.behind ? { kind: 'pill', tone: 'warn', text: 'Behind', title: cap(paceText(pace.at, true)) } : text('On pace', { title: cap(paceText(pace.at, false)) }) } : {}),
      ...(g.period ? { period: text(`${shortDay(g.period.start)} to ${shortDay(g.period.end)}`) } : {}),
    },
    groups: { [TREE_GROUP]: '' },
    ...(a.parent ? { parent: a.parent } : {}),
    quiet: true,
    ...(g.closed ? { closed: true } : {}),
  };
}

/** The reader's saved views of the place: their own saved queries that name goals. */
function goalViews(saved: readonly SavedQuery[]): SavedQuery[] {
  return saved.filter((s) => {
    try {
      return parseQuery(s.text).clauses.some((c) => c.field === 'base' && c.value === 'goal' && !c.not);
    } catch {
      return false;
    }
  });
}

/** The views down the left: the three the place keeps, then the reader's saved ones; Save view keeps the filter in force as a query over goals. */
function viewsOf(at: (query: string | undefined) => string, query: string | undefined, saved: readonly SavedQuery[]): WorkViews {
  const now = query?.trim() ?? '';
  const built: readonly { readonly text: string; readonly query?: string }[] = [{ text: 'All goals' }, { text: 'Open', query: 'state: open' }, { text: 'Done', query: 'class: done' }];
  const link = (t: string, q: string | undefined): WorkViewLink => ({ text: t, href: at(q), on: now === (q ?? '') });
  return {
    built: built.map((b) => link(b.text, b.query)),
    saved: saved.map((s) => link(s.name, savedClause(s.slug))),
    ...(now && !built.some((b) => b.query === now) && !saved.some((s) => now === savedClause(s.slug)) ? { save: { query: allOf(GOAL_QUERY, now) } } : {}),
  };
}

const countWords = (n: number): string => `${n} goal${n === 1 ? '' : 's'}`;

/** What the page says when a cut holds no goal. */
function emptyText(cut: Cut, year: number, filtered: boolean): string {
  if (filtered) return 'No goal you may see matches the filter.';
  if (cut.kind === 'mine') return `You own no goal for ${year}.`;
  return cut.kind === 'scope' || cut.kind === 'space' ? `${cut.name} has no goal for ${year} that you may see.` : `No goal for ${year} that you may see.`;
}

export async function goalsPlaceModel(ctx: AppContext, p: Principal, ask: PlaceAsk): Promise<GoalsPlaceModel> {
  const now = Number(dayOf().slice(0, 4));
  const year = ask.year ?? now;
  const cs = await cutsFor(ctx, p, year, ask.cut);
  const cut = cutNamed(cs, ask.cut);
  const query = ask.query?.trim() || undefined;
  const [prefs, saved] = await Promise.all([readPrefs(ctx.dbRead, p.userId), ownSaved(ctx, p)]);
  const mine = mineAt(prefs, GOALS_PLACE);
  const display = resolveDisplay(OPTIONS, { view: ask.view, mine });
  // The picture and the heat map lay out no rows: the picture is drawn at its own address, for the page's width, and the map from each goal's history.
  const drawn = display.view === PICTURE || display.view === HEAT;
  const [read, review] = await Promise.all([placeGoals(ctx, p, cut, year, query), cut.kind === 'mine' ? reviewOf(ctx, p, year) : undefined]);
  const remember = isView(ask.view) && VIEWS.includes(ask.view) && ask.view !== (mine.view ?? OPTIONS.fallback.view) ? ask.view : undefined;

  const defs = new Map<string, KindDef | undefined>();
  for (const address of new Set([...read.goals.map((g) => g.row.kind), ...read.above.flatMap((a) => (a.kind ? [a.kind] : []))])) defs.set(address, (await kindNamed(ctx.dbRead, p.orgId, address))?.definition);
  const order = SORTS[display.order] ?? SORTS['weight']!;
  const byKey = (a: string, b: string): number => a.localeCompare(b, undefined, { numeric: true });
  const shown = [...read.goals].sort((a, b) => order(a, b) || byKey(a.row.key, b.row.key));
  // The flat table is the cut alone; the nested one leads with the line above it.
  const lineAbove = display.view === 'tree' ? [...read.above].sort((a, b) => byKey(a.goal.key, b.goal.key)) : [];
  const teams = drawn ? new Map() : await teamsOf(ctx, p, [...lineAbove.map((a) => a.goal.key), ...shown.map((g) => g.row.key)]);
  const rows = drawn ? [] : [...lineAbove.map((a) => aboveRow(a, a.kind ? defs.get(a.kind) : undefined, teams)), ...shown.map((g) => rowOf(g, defs.get(g.row.kind), teams))];
  const tally = display.view === 'tree' ? tallyOf(rows, year, now) : undefined;
  const inCut = read.goals.length;
  const apart = rows.filter((r) => r.groups[TREE_GROUP] === APART).length;
  const grouping: Grouping = { id: TREE_GROUP, text: 'Line', groups: [{ id: '', text: 'Lines of goals' }, { id: APART, text: 'Part of nothing', note: 'No goal above them and none under them.', count: apart }] };

  const keep = { cut: cut.id === cs.opens ? undefined : cut.id, year: year === now ? undefined : year };
  const at = (q: string | undefined, view: string | undefined = ask.view): string => placeHref({ ...keep, view, query: q });
  const cutWords = cut.kind === 'mine' ? 'yours' : cut.kind === 'scope' || cut.kind === 'space' ? `in ${cut.name}` : cut.level ? `across ${cut.name}` : 'everyone may see';
  const words = `${query ? `${countWords(read.total)} match the filter` : countWords(read.total)} for ${year}, ${cutWords}${read.total > inCut ? `; the first ${inCut} shown` : ''}${lineAbove.length ? `, with the ${lineAbove.length} above them` : ''}`;
  const source: ListSource = {
    label: 'Views of the goals',
    rows,
    total: read.total,
    props: PROPS,
    groupings: [grouping],
    options: OPTIONS,
    author: false,
    pick: false,
    ranked: false,
    tree: { group: TREE_GROUP, line: true, head: 'Goal' },
    empty: { html: emptyText(cut, year, Boolean(query)) },
    ...(read.total > inCut ? { more: `${read.total - inCut} more; narrow it with the filter.` } : {}),
  };
  const fresh = read.total === 0 && !query && !ask.cut && year === now && cs.opens === MINE_CUT;
  return {
    ...(fresh ? { fresh } : {}),
    year,
    years: [...new Set([year - 1, year, now, now + 1])].sort((a, b) => a - b).map((y) => ({ year: y, href: placeHref({ ...keep, year: y === now ? undefined : y, view: ask.view, query }), on: y === year })),
    cuts: cs.cuts.map((c) => ({ id: c.id, text: c.name, href: placeHref({ cut: c.id === cs.opens ? undefined : c.id, year: keep.year, view: ask.view, query }), on: c.id === cut.id, ...(c.level ? { level: c.level } : {}) })),
    words,
    tabs: { label: 'Views of the goals', tabs: VIEWS.map((v) => ({ label: VIEW_TEXT[v], href: at(query, v), icon: VIEW_ICONS[v as keyof typeof VIEW_ICONS], current: display.view === v, view: v })) },
    filter: barAt(GOALS, { cut: keep.cut, year: keep.year !== undefined ? String(keep.year) : undefined, view: ask.view }, query, 'Add a filter: owner:, state:, label:', [], { clear: query ? at(undefined) : undefined, error: read.error }),
    views: viewsOf(at, query, goalViews(saved)),
    pop: { place: GOALS_PLACE, display, sharedWords: VIEW_TEXT[OPTIONS.fallback.view] },
    list: { source, display },
    ...(display.view === PICTURE ? { picture: { label: `${words}, as a tree: the top goals at the head, each goal under the goals it is part of`, svg: placeHref({ cut: cut.id, year, query }, PICTURE_AT), png: `${placeHref({ cut: cut.id, year, query }, PICTURE_AT)}&format=png`, deck: { at: DECK_AT, body: { cut: cut.id, year } }, empty: inCut === 0 } } : {}),
    ...(display.view === HEAT ? { heat: await goalsHeat(ctx, p, read.goals, year, (scope) => placeHref({ cut: keep.cut, year: keep.year, view: 'table', query: `scope: ${scope}` })) } : {}),
    ...(remember ? { remember } : {}),
    ...(tally ? { tally } : {}),
    ...(review ? { review } : {}),
  };
}
