/**
 * The views down the left of a space's Work tab (VAN-5044): four the hub
 * keeps (what moves now, what is next, the reader's own, and everything),
 * each with how many it holds, then the saved views: the reader's own and
 * those shared in the space. A view is a query; opening one puts its query
 * in the filter bar, and Save view keeps the query in force as one, the
 * reader's own or shared with the space. On a narrow page the views wrap
 * across the top.
 */
import type { AccessibleWorkspace } from '../authz.ts';
import type { SavedQuery } from '../tracking/saved-query.ts';
import { viewHref } from './work-head.ts';
import type { ViewId } from './list/display.ts';

/** A view the hub keeps, by its words and its query; Everything has none. */
export const BUILT_VIEWS: readonly { readonly id: string; readonly text: string; readonly query?: string; readonly count: boolean }[] = [
  { id: 'moving', text: 'Moving now', query: 'class: in-progress', count: true },
  { id: 'next', text: 'Next, in order', query: 'class: not-started', count: true },
  { id: 'mine', text: 'Mine', query: 'holder: me', count: false },
  { id: 'all', text: 'Everything', count: true },
];

/** One view in the list. */
export interface WorkViewLink {
  readonly text: string;
  readonly href: string;
  readonly on: boolean;
  readonly n?: number;
  /** A saved view shared in the space, not only the reader's. */
  readonly shared?: true;
}

/** The views list, and where Save view sends the query in force. */
export interface WorkViews {
  readonly built: readonly WorkViewLink[];
  readonly saved: readonly WorkViewLink[];
  /** The query in force, which Save view keeps; absent with none. */
  readonly save?: { readonly query: string; /** The space a person who writes it may share the view with. */ readonly space?: { readonly slug: string; readonly name: string } };
}

/** The query a saved view's link puts in the bar. */
export const savedClause = (slug: string): string => `saved: ${slug}`;

/** The views list for a space's Work tab: the hub's four with their counts, then the saved views, the one in force marked. */
export function workViews(ws: Pick<AccessibleWorkspace, 'slug' | 'name' | 'role'>, kind: string | undefined, view: ViewId | undefined, query: string | undefined, counts: Readonly<Record<string, number>>, saved: readonly SavedQuery[]): WorkViews {
  const at = (q: string | undefined): string => viewHref(ws, kind, view, { query: q });
  const now = query?.trim() ?? '';
  return {
    built: BUILT_VIEWS.map((b) => ({ text: b.text, href: at(b.query), on: now === (b.query ?? ''), ...(b.count && counts[b.id] !== undefined ? { n: counts[b.id] } : {}) })),
    saved: saved.map((s) => ({ text: s.name, href: at(savedClause(s.slug)), on: now === savedClause(s.slug), ...(s.space ? { shared: true as const } : {}) })),
    ...(now && !BUILT_VIEWS.some((b) => b.query === now) && !saved.some((s) => now === savedClause(s.slug)) ? { save: { query: now, ...(ws.role === 'author' ? { space: { slug: ws.slug, name: ws.name } } : {}) } } : {}),
  };
}

export const WORK_SAVED_CSS = `
.wk{display:grid;grid-template-columns:220px minmax(0,1fr);gap:0 36px;align-items:start}
.wk-main{display:flex;flex-direction:column;gap:12px;min-width:0}
.wk-views{position:sticky;top:12px;display:flex;flex-direction:column;gap:18px;min-width:0}
.wk-views h3{margin:0 0 6px;padding:0 10px;font:var(--w-medium) var(--fs-xs)/1.4 var(--font);letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
.wk-views ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:2px}
.wk-views a{display:flex;align-items:baseline;gap:8px;min-height:32px;padding:6px 10px;border-radius:var(--r-m);color:var(--ink2);text-decoration:none}
.wk-views a:hover{background:var(--hover);color:var(--ink)}
.wk-views a[aria-current=page]{background:var(--press);color:var(--ink);font-weight:var(--w-medium)}
.wk-views a span{flex:1 1 auto;min-width:0;overflow-wrap:anywhere}
.wk-views a i{flex:none;font:normal var(--fs-xs)/1 var(--mono);color:var(--faint)}
.wk-views a em{flex:none;font-style:normal;font-size:var(--fs-xs);color:var(--faint)}
.wk-meta{display:flex;flex-wrap:wrap;align-items:center;gap:6px 18px;font-size:var(--fs-s);color:var(--muted)}
.wk-meta .sp{flex:1}
.wk-save{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.wk-save .field{height:30px;min-width:160px}
@container main (max-width:900px){
.wk{grid-template-columns:minmax(0,1fr)}
.wk-views{position:static;flex-direction:row;flex-wrap:wrap;gap:4px;padding-bottom:8px;margin-bottom:6px;border-bottom:1px solid var(--line)}
.wk-views>div{display:contents}
.wk-views h3{display:none}
.wk-views ul{display:contents}
.wk-views a{min-height:44px;align-items:center}
}
`;
