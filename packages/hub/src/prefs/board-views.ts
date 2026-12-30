/**
 * A board's shared named views (VAN-3101). A space has one board per list,
 * and its columns are the lifecycle; a view belongs to the space, not to a
 * person, and sets only the slice and the look: its query, its swimlanes,
 * the fields its cards show, its order and density, and it may fold several
 * states into one named column. It never adds a column the lifecycle lacks,
 * splits a state, or hides one: every state of the kind sits in exactly one
 * of its columns. The space's settings keep them under `boards`, by place.
 */
import { z } from 'zod';
import type { Db } from '../db/db.ts';
import type { KindDef } from '../tracking/kinds.ts';
import { DENSITIES, PlaceSchema } from './display.ts';

const Id = z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/);

/** The most views one board keeps, and the most columns one view folds its states into. */
export const BOARD_VIEWS_MAX = 30;
export const VIEW_COLUMNS_MAX = 30;

/** A view's id: lower case words joined by dashes, as its address names it. */
export const ViewIdSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/, 'a view id is lower case letters, digits, and dashes');

/** One column of a view that folds states: its name and the states it holds. */
export const ViewColumnSchema = z.object({ name: z.string().trim().min(1).max(40), states: z.array(z.string().min(1).max(64)).min(1).max(100), limit: z.number().int().min(1).max(10000).optional().describe('Work in flight the column holds across its states; past it the column is marked') }).strict();
export type ViewColumn = z.output<typeof ViewColumnSchema>;

/** What a person sends to make or change a view. */
export const BoardViewInputSchema = z
  .object({
    name: z.string().trim().min(1).max(60),
    query: z.string().trim().max(500).optional().describe('The items it shows, in the query language; empty shows every item of the board'),
    lanes: Id.optional().describe('A swimlane grouping: owner, holder, plan (a lane for each sprint), epic, or l-<label>'),
    props: z.array(Id).max(24).optional().describe('The fields its cards show'),
    order: Id.optional(),
    density: z.enum(DENSITIES).optional(),
    columns: z.array(ViewColumnSchema).max(VIEW_COLUMNS_MAX).optional().describe('States folded into named columns; together they hold every state once'),
    done: z.string().trim().min(1).max(500).optional().describe('The query its done columns hold, such as moved: -30d; with none, what finished this week'),
  })
  .strict();
export type BoardViewInput = z.output<typeof BoardViewInputSchema>;

/** The most a query a mirror wrote may hold: a filter that names many people is longer than one a person types, and a reader's own clauses join it on the board. */
const KEPT_QUERY_MAX = 1500;

/**
 * What a view shows beyond its own kind (VAN-3101): a tracker's board that
 * spans projects shows the items of several, each a kind of its own space.
 * `columns` are the board's, in its order, whichever kinds fill them, and
 * `parts` the other kinds, each with its own query and the states it puts
 * in each column, by the column's name. The kind's own states stay in the
 * view's `columns`. Only a mirror writes one.
 */
export const ViewSpanSchema = z
  .object({
    columns: z.array(z.object({ name: z.string().min(1).max(40), limit: z.number().int().min(1).max(10000).optional() }).strict()).min(1).max(VIEW_COLUMNS_MAX),
    parts: z.array(z.object({ kind: z.string().min(1).max(200), query: z.string().max(KEPT_QUERY_MAX).optional(), columns: z.record(z.string(), z.array(z.string().min(1).max(64)).min(1).max(100)) }).strict()).min(1).max(200),
  })
  .strict();
export type ViewSpan = z.output<typeof ViewSpanSchema>;

/** The most a view's note holds. */
export const VIEW_NOTE_MAX = 600;

/** A view as the space keeps it: what was sent, its id, who made it, when, and the day it was last opened; from a tracker's board, also the other kinds it shows, and a note of what of the board did not come across. */
export const BoardViewSchema = BoardViewInputSchema.extend({ query: z.string().trim().max(KEPT_QUERY_MAX).optional(), id: ViewIdSchema, by: z.string().min(1), made: z.string(), opened: z.string().optional(), span: ViewSpanSchema.optional(), note: z.string().min(1).max(VIEW_NOTE_MAX).optional() });
export type BoardView = z.output<typeof BoardViewSchema>;

export const SpaceBoardsSchema = z.record(PlaceSchema, z.array(BoardViewSchema).max(BOARD_VIEWS_MAX));

/** Writes one board's views in one statement, so two people changing two boards never undo each other. */
export async function keepBoardViews(db: Db, workspaceId: string, place: string, views: readonly BoardView[]): Promise<void> {
  await db.query(`update workspaces set settings = jsonb_set(coalesce(settings, '{}'::jsonb) || jsonb_build_object('boards', coalesce(settings -> 'boards', '{}'::jsonb)), array['boards', $2::text], $3::jsonb) where id = $1`, [workspaceId, place, JSON.stringify(views)]);
}

/** The views a space keeps for one of its boards, in the order they were made. */
export function boardViewsAt(settings: Readonly<Record<string, unknown>>, place: string): BoardView[] {
  const parsed = SpaceBoardsSchema.safeParse(settings['boards'] ?? {});
  return parsed.success ? [...(parsed.data[place] ?? [])] : [];
}

/**
 * Why a view's columns cannot stand on this lifecycle, or undefined when
 * they can: every state the kind has sits in exactly one column, and no
 * column names a state it lacks.
 */
export function columnsProblem(def: KindDef | undefined, columns: readonly ViewColumn[] | undefined): string | undefined {
  if (!columns?.length) return undefined;
  if (!def) return 'columns fold one kind\'s states; a board of all the work has no states to fold';
  const known = new Set(def.states.map((s) => s.id));
  const seen = new Map<string, string>();
  for (const c of columns) {
    for (const s of c.states) {
      if (!known.has(s)) return `${c.name} names ${s}, which is not a state of this kind (${def.states.map((x) => x.id).join(', ')})`;
      const other = seen.get(s);
      if (other !== undefined) return `${s} sits in both ${other} and ${c.name}; a state sits in one column`;
      seen.set(s, c.name);
    }
  }
  const missing = def.states.filter((s) => !seen.has(s.id)).map((s) => s.id);
  return missing.length ? `every state sits in a column; ${missing.join(', ')} ${missing.length === 1 ? 'sits' : 'sit'} in none` : undefined;
}

/** The column that holds the states a tracker's board shows in none of its own. */
export const OFF_BOARD = 'Not on the board';

/** What a board's done columns hold when a view says nothing else: what finished this week (VAN-3060). */
export const DONE_WINDOW = 'moved: -7d';

/** The view every board of a kind ships with, first (VAN-3060): its states folded by class into To do, In progress, and Done. A space changes it by saving a view of the same id. */
export const CLASS_VIEW = 'to-do-in-progress-done';
export const SHIPPED_BY = 'vantage';

const CLASS_NAMES: Readonly<Record<string, string>> = { 'not-started': 'To do', 'in-progress': 'In progress', done: 'Done', parked: 'Set aside' };

export function classView(def: Pick<KindDef, 'states'>): BoardView {
  const columns = Object.entries(CLASS_NAMES).flatMap(([cls, name]) => {
    const states = def.states.filter((s) => s.class === cls).map((s) => s.id);
    return states.length ? [{ name, states }] : [];
  });
  return { id: CLASS_VIEW, name: 'To do, in progress, done', columns, by: SHIPPED_BY, made: '' };
}

/** A view's id from its name: lower case, dashes between words. */
export const viewIdOf = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'view';

/**
 * A view's columns in the lifecycle's order, each named and holding its
 * states in that order; a column sits where its first state does.
 */
export function orderedColumns(def: KindDef, columns: readonly ViewColumn[]): ViewColumn[] {
  const at = new Map(def.states.map((s, i) => [s.id, i]));
  const pos = (s: string): number => at.get(s) ?? Number.MAX_SAFE_INTEGER;
  return columns.map((c) => ({ ...c, states: [...c.states].sort((a, b) => pos(a) - pos(b)) })).sort((a, b) => pos(a.states[0]!) - pos(b.states[0]!));
}
