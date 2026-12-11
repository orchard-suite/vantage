/**
 * A saved query's page at /queries/<slug> (VAN-3042): its name, owner,
 * and text, then its items as the person who opened it may see them: as
 * the roadmap surface (timeline, flow, path) across their kinds, or as a
 * list a page at a time (VAN-3068). Every row opens the item in its own
 * workspace.
 */
import type { QueryAnswer } from '../tracking/query-read.ts';
import type { SavedQuery } from '../tracking/saved-query.ts';
import type { RoadmapMount } from './list/model.ts';
import { flatRowOf, type FlatRow } from './item-row.ts';

/** The timeline, the flow of what waits on what, or a list. */
export type QueryLook = 'roadmap' | 'flow' | 'list';

export interface QueryModel {
  readonly slug: string;
  readonly name: string;
  /** Its owner's address; none when it is the reader's own. */
  readonly owner?: string;
  readonly text: string;
  readonly total: number;
  readonly look: QueryLook;
  /** The kind's Work tab, when the query names one kind. */
  readonly board?: string;
  /** The list's page, and how many there are. */
  readonly page: number;
  readonly pages: number;
  readonly rows: readonly FlatRow[];
  readonly mount: RoadmapMount;
}

export function queryModel(q: SavedQuery, a: QueryAnswer, slug: string, board: string | undefined, look: QueryLook): QueryModel {
  return {
    slug,
    name: q.name,
    ...(q.mine ? {} : { owner: q.owner }),
    text: q.text,
    total: a.total,
    look,
    ...(board ? { board } : {}),
    page: a.page,
    pages: a.pages,
    rows: look === 'list' ? a.rows.map(flatRowOf) : [],
    mount: { kind: '', title: q.name, look: look === 'flow' ? 'flow' : 'timeline', query: { query: `saved: ${slug}`, title: q.name }, pick: false },
  };
}
