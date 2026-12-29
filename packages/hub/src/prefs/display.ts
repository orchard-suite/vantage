/**
 * The shapes a list's display is kept in (VAN-5017): one view's choices
 * (grouping, ordering, properties, density), the view a place opens on,
 * and a place's whole display. A person's are preferences, one name per
 * view (`display.board`, `display.table`, ...) plus `display.view`, each
 * keyed by place; a space's default for everyone is a place's whole
 * display, kept in the space's settings.
 */
import { z } from 'zod';
import { DENSITIES, VIEWS, type ViewId } from './views.ts';

export { VIEWS, isView, DENSITIES, type ViewId, type Density } from './views.ts';

const Id = z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/);

/** One view's choices. Each is optional: what is not set falls to the next layer. */
export const ViewDisplaySchema = z
  .object({
    group: Id.optional(),
    /** A board's swimlanes: a second grouping across its columns. */
    lanes: Id.optional(),
    order: Id.optional(),
    props: z.array(Id).max(24).optional(),
    density: z.enum(DENSITIES).optional(),
  })
  .strict();
export type ViewDisplay = z.output<typeof ViewDisplaySchema>;

/**
 * Where a display is kept: a space's slug and the list in it, `<space>/<kind's slug there>`, or `<space>/*` for all its work, or `goals` for the Goals place.
 * Each view of the work list keeps its choices apart, after an `@` (VAN-5084): `<space>/*@bugs` on a space's Work page, `orchestrate@bugs` on Orchestrate's.
 * A place kept under a kind's old prefix still reads, and no list answers to it.
 */
export const PlaceSchema = z.string().regex(/^(goals|(orchestrate|[a-z0-9][a-z0-9-]{0,79}\/(\*|[A-Z][A-Z0-9]{1,11}|[a-z0-9][a-z0-9-]{0,79}))(@[a-z0-9][a-z0-9-]{0,79})?)$/);

/** The place key of the Goals place (VAN-5054), which is in no space. */
export const GOALS_PLACE = 'goals';

/** The place key of Orchestrate's Work, which is a person's own list wherever they open it. */
export const ORCHESTRATE_PLACE = 'orchestrate';

/** The place key of a space's list: a kind by its address, or all the space's work. */
export const placeOf = (space: string, kind: string | undefined): string => `${space}/${kind ? kind.slice(kind.indexOf('/') + 1) : '*'}`;

/** A place's choices: the view it opens on, and each view's own. */
export const PlaceDisplaySchema = z
  .object({
    view: z.enum(VIEWS).optional(),
    views: z.partialRecord(z.enum(VIEWS), ViewDisplaySchema).optional(),
  })
  .strict();
export type PlaceDisplay = z.output<typeof PlaceDisplaySchema>;

const MAX_PLACES = 400;
const placed = <T extends z.ZodType>(value: T) => z.record(PlaceSchema, value).refine((r) => Object.keys(r).length <= MAX_PLACES, `at most ${MAX_PLACES} places keep a display`);

/** The view each place opens on: what `display.view` holds. */
export const PlacedViewsSchema = placed(z.enum(VIEWS));

/** The shared board view each place opened on last, by its id, or `all` for the whole board (VAN-3101): what `board.view` holds. */
export const PlacedBoardViewsSchema = placed(z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/));

/** One view's choices at every place a person set them: what each `display.<view>` holds. */
export const PlacedDisplaysSchema = placed(ViewDisplaySchema);

/** The preference that keeps a view's choices. */
export const prefOf = (view: ViewId): `display.${ViewId}` => `display.${view}`;

/** A person's display at a place, gathered from the preferences that keep it. */
export function mineAt(prefs: Readonly<Record<string, unknown>>, place: string): PlaceDisplay {
  const views: Partial<Record<ViewId, ViewDisplay>> = {};
  for (const v of VIEWS) {
    const kept = (prefs[prefOf(v)] as Readonly<Record<string, ViewDisplay>> | undefined)?.[place];
    if (kept) views[v] = kept;
  }
  const view = (prefs['display.view'] as Readonly<Record<string, ViewId>> | undefined)?.[place];
  return { ...(view ? { view } : {}), ...(Object.keys(views).length ? { views } : {}) };
}

/** What a person kept of each view of a list, by the view's id, from the places that begin with the list's own. */
export function viewsKept(displays: unknown, place: string): Readonly<Record<string, ViewDisplay>> {
  const at = `${place}@`;
  return Object.fromEntries(Object.entries((displays as Readonly<Record<string, ViewDisplay>> | undefined) ?? {}).flatMap(([k, d]) => (k.startsWith(at) ? [[k.slice(at.length), d]] : [])));
}

/** A space's defaults for everyone, by place, as its settings keep them. */
export const SpaceDisplaysSchema = z.record(PlaceSchema, PlaceDisplaySchema);

/** The default a space set for one of its places, when it set one that still fits. */
export function sharedAt(settings: Readonly<Record<string, unknown>>, place: string): PlaceDisplay | undefined {
  const parsed = SpaceDisplaysSchema.safeParse(settings['displays'] ?? {});
  return parsed.success ? parsed.data[place] : undefined;
}

/** What a space set for everyone of each view of a list, by the view's id. */
export function viewsShared(settings: Readonly<Record<string, unknown>>, place: string): Readonly<Record<string, ViewDisplay>> {
  const parsed = SpaceDisplaysSchema.safeParse(settings['displays'] ?? {});
  return parsed.success ? viewsKept(Object.fromEntries(Object.entries(parsed.data).flatMap(([k, d]) => (d.views?.list ? [[k, d.views.list]] : []))), place) : {};
}
