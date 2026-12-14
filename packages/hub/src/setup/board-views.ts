/**
 * A board's shared views as setup (VAN-3101, VAN-3179): a view breaks when
 * the kind it folds no longer fits its columns, or loses a field its
 * swimlanes, its cards, or its query name. A view is unused when nobody
 * opened it in the window; the board keeps the day each was last opened.
 */
import { columnsProblem, SpaceBoardsSchema, type BoardView } from '../prefs/board-views.ts';
import { placeOf } from '../prefs/display.ts';
import { viewHref } from '../web/work-head.ts';
import { dayOf } from '../day.ts';
import { queryBreak, queryNames } from './query-names.ts';
import { fieldOf, takenFrom, type Broken, type SetupReader, type Unused } from './readers.ts';

/** Why a view no longer stands, given what the kind lost; undefined when it still does. */
function viewBreak(v: BoardView, broke: string | undefined, taken: { readonly states: readonly string[]; readonly labels: readonly string[] }): string | undefined {
  if (broke) return `its columns no longer fit: ${broke}`;
  const lanes = fieldOf(v.lanes);
  if (lanes && taken.labels.includes(lanes)) return `its swimlanes group by field ${lanes}`;
  const cards = (v.props ?? []).map(fieldOf).filter((f): f is string => !!f && taken.labels.includes(f));
  if (cards.length) return `its cards show field ${cards.join(', ')}`;
  return v.query ? queryBreak(queryNames(v.query), taken) : undefined;
}

export const boardViewsReader: SetupReader = {
  what: 'board view',
  async breaks(_db, save) {
    const boards = SpaceBoardsSchema.safeParse(save.space.settings['boards'] ?? {});
    if (!boards.success) return [];
    const place = placeOf(save.space.slug, save.kind.address);
    const taken = takenFrom(save.before, save.after);
    const out: Broken[] = [];
    for (const v of boards.data[place] ?? []) {
      // A view that did not fit before this save is not this save's to answer for.
      const before = columnsProblem(save.before, v.columns);
      const after = before ? undefined : columnsProblem(save.after, v.columns);
      const why = viewBreak(v, after, taken);
      if (why) out.push({ what: 'board view', name: v.name, href: viewHref(save.space, save.kind.address, 'board', { bv: v.id }), kind: save.kind.address, why });
    }
    return out;
  },
  async unused(_db, _orgId, space, since) {
    const boards = SpaceBoardsSchema.safeParse(space.settings['boards'] ?? {});
    if (!boards.success) return [];
    const day = dayOf(since);
    const out: Unused[] = [];
    for (const [place, views] of Object.entries(boards.data)) {
      const slug = place.slice(place.indexOf('/') + 1);
      const kind = slug === '*' ? undefined : `${space.slug}/${slug}`;
      for (const v of views) {
        if ((v.opened ?? v.made) >= day) continue;
        out.push({ what: 'board view', name: v.name, href: viewHref(space, kind, 'board', { bv: v.id }), ...(kind ? { kind } : {}), ...(v.opened ? { last: v.opened } : {}), remove: { boardView: v.id, place } });
      }
    }
    return out;
  },
};
