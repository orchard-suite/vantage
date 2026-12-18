/**
 * A saved query's page at /queries/<slug> (VAN-3042), laid out as the Work
 * list (VAN-5073): its name, whose it is, how many it holds, and the space
 * it is shared in; the looks List, Board, Timeline, and Flow (VAN-3068);
 * its text as the bar's chips, which its owner changes and saves; the
 * facets, the Display popover, and the rows in the look the display names.
 * Under the list, the address agents read it at. The app draws it.
 */
import type { SavedQuery } from '../tracking/saved-query.ts';
import { barAt, type FilterBar } from './work-bulk.ts';
import { facetsOf, type Facet } from './work-facets.ts';
import { tallyOf, tokenWords, type WorkPop, type WorkTabModel, type WorkTally } from './work-page.ts';
import type { WorkViews } from './work-saved.ts';
import type { ViewTab } from './view-tabs.ts';
import { nameOf } from './people.ts';
import { VIEW_TEXT, type Display, type ViewId } from './list/display.ts';
import type { ListSource } from './list/model.ts';
import { QUERY_VIEWS, queryHref } from './query-source.ts';

export interface QueryPage {
  readonly slug: string;
  readonly title: string;
  /** The words under the title: whose it is, and how many it holds. */
  readonly words: readonly string[];
  /** The space it is shared in. */
  readonly space?: { readonly name: string; readonly href: string };
  readonly tabs: { readonly label: string; readonly tabs: readonly ViewTab[] };
  readonly views: WorkViews;
  readonly tally?: WorkTally;
  readonly filter: FilterBar;
  readonly facets: readonly Facet[];
  readonly pop?: WorkPop;
  readonly list?: { readonly source: ListSource; readonly display: Display };
  readonly remember?: ViewId;
  /** The bar's query differs from the saved text and the reader owns it: Save changes writes it as the query. */
  readonly save?: { readonly name: string; readonly query: string; readonly space?: string };
  /** The kind's Work tab, for a query of one kind. */
  readonly board?: string;
}

const ICONS = { list: 'list', board: 'board', timeline: 'timeline', flow: 'flow' } as const;

export function queryPage(sq: SavedQuery, m: WorkTabModel, at: { readonly space?: { readonly name: string; readonly href: string }; readonly board?: string } = {}): QueryPage {
  const view = m.display?.view;
  const now = m.filters.query ?? '';
  const edited = now !== sq.text;
  // A link keeps the bar's query only while it differs from the saved text.
  const href = (v: ViewId | undefined, query: string): string => queryHref(sq.slug, v, query === sq.text ? undefined : query);
  const tabs = QUERY_VIEWS.map((v): ViewTab => ({ label: VIEW_TEXT[v], href: href(v, now), icon: ICONS[v as keyof typeof ICONS], current: view === v, view: v }));
  const bar = barAt(`/queries/${encodeURIComponent(sq.slug)}`, { view }, now, 'Filter, or type a field like state:', [], { error: m.error });
  const n = (x: number): string => `${x.toLocaleString('en-US')} ${x === 1 ? 'item' : 'items'}`;
  const tally = tallyOf(m);
  return {
    slug: sq.slug,
    title: sq.name,
    words: [sq.mine ? 'Your saved search' : `${nameOf(sq.owner)}'s saved search`, n(m.all_items)],
    ...(at.space ? { space: at.space } : {}),
    tabs: { label: `Views of ${sq.name}`, tabs },
    views: { built: [{ text: 'All', href: href(view, sq.text), on: !edited, n: m.all_items }], saved: [] },
    ...(tally ? { tally } : {}),
    filter: { ...bar, tokens: bar.tokens.map((t) => ({ ...t, ...tokenWords(m, t.field, t.value) })) },
    facets: m.facetCounts ? facetsOf({ kinds: m.kinds, current: m.current, query: now, counts: m.facetCounts, who: m.who, me: m.me, href: (q) => href(view, q) }) : [],
    ...(m.display ? { pop: { place: m.place, display: m.display, sharedWords: m.sharedWords } } : {}),
    ...(m.source && m.display ? { list: { source: m.source, display: m.display } } : {}),
    ...(m.remember ? { remember: m.remember } : {}),
    ...(sq.mine && edited && now.trim() ? { save: { name: sq.name, query: now, ...(sq.space ? { space: sq.space } : {}) } } : {}),
    ...(at.board ? { board: at.board } : {}),
  };
}
