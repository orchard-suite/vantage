/**
 * The views across the top of a space's Work tab (VAN-5044, VAN-5073,
 * VAN-5084): four the hub keeps (what can start, what came in this week,
 * the reader's own, and everything), each with a number, then the saved
 * views: the reader's own and those shared in the space. A view is a
 * query; opening one puts its query in the bar, and Save view keeps the
 * query in force as one, the reader's own or shared with the space. On a
 * phone the strip is one menu.
 */
import type { AccessibleWorkspace } from '../authz.ts';
import type { SavedQuery } from '../tracking/saved-query.ts';
import { viewHref } from './work-head.ts';
import type { ViewId } from './list/display.ts';

/** What came in this week. */
export const INCOMING = 'created: -7d';

/** Every piece of work not done, read by what can start (VAN-5084). */
export const WHAT_CAN_START = 'start: open';

/** The view a space's list opens on: what can start. */
export const OPENS_ON = WHAT_CAN_START;

/**
 * A list whose query names where work stands reads by what can start
 * (VAN-5084): grouped so, each row with its next step, and its choices
 * kept apart from the list's other views.
 */
export const readsByStart = (query: string | undefined): boolean => /(^|\s)-?start:/.test(query ?? '');

/** A view the hub keeps, by its words and its query; Everything has none. `counts` is the query its number counts, where that is not all it holds. */
export const BUILT_VIEWS: readonly { readonly id: string; readonly text: string; readonly query?: string; readonly counts?: string }[] = [
  { id: 'start', text: 'What can start', query: WHAT_CAN_START, counts: 'start: ready' },
  { id: 'incoming', text: 'Incoming', query: INCOMING },
  { id: 'mine', text: 'Mine', query: 'holder: me' },
  { id: 'all', text: 'Everything' },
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

/** The views list for a space's Work tab: the hub's four with their numbers, then the saved views, the one in force marked. */
export function workViews(ws: Pick<AccessibleWorkspace, 'slug' | 'name' | 'role'>, kind: string | undefined, view: ViewId | undefined, query: string | undefined, counts: Readonly<Record<string, number>>, saved: readonly SavedQuery[]): WorkViews {
  const at = (q: string | undefined): string => viewHref(ws, kind, view, { query: q });
  const now = query?.trim() ?? '';
  return {
    built: BUILT_VIEWS.map((b) => ({ text: b.text, href: at(b.query ?? ''), on: now === (b.query ?? ''), ...(counts[b.id] !== undefined ? { n: counts[b.id] } : {}) })),
    saved: saved.map((s) => ({ text: s.name, href: at(savedClause(s.slug)), on: now === savedClause(s.slug), ...(s.space ? { shared: true as const } : {}) })),
    ...(now && !BUILT_VIEWS.some((b) => b.query === now) && !saved.some((s) => now === savedClause(s.slug)) ? { save: { query: now, ...(ws.role === 'author' ? { space: { slug: ws.slug, name: ws.name } } : {}) } } : {}),
  };
}

export const WORK_SAVED_CSS = `
.wk{display:grid;grid-template-columns:220px minmax(0,1fr);gap:0 36px;align-items:start}
.wk-main{display:flex;flex-direction:column;gap:12px;min-width:0}
.wk-views{position:sticky;top:calc(var(--topbar) + 12px);display:flex;flex-direction:column;gap:18px;min-width:0}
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
.wv-at{display:flex;align-items:center;gap:8px;border-bottom:1px solid var(--line);min-width:0}
.wv{display:flex;gap:2px;overflow-x:auto;scrollbar-width:none;min-width:0;flex:1 1 auto}
.wv a{display:inline-flex;align-items:baseline;gap:7px;padding:8px 10px 10px;margin-bottom:-1px;border-bottom:2px solid transparent;color:var(--muted);font:var(--w-medium) var(--fs-s) var(--font);text-decoration:none;white-space:nowrap}
.wv a:hover{color:var(--ink)}
.wv a[aria-current=page]{color:var(--ink);border-bottom-color:var(--accent)}
.wv a i{font:normal var(--fs-xs) var(--font);color:var(--faint);font-variant-numeric:tabular-nums}
.wv a[aria-current=page] i{color:var(--muted)}
.wv a em{font-style:normal;font-size:var(--fs-xs);color:var(--faint)}
.wv-rule{flex:none;width:1px;margin:9px 6px 11px;background:var(--line2)}
.wv-ph{display:none}
.wv-at .wk-save,.wv-at>.btn{flex:none}
.wk-tools{display:flex;flex-wrap:wrap;align-items:center;gap:4px 6px;min-width:0}
.wk-tools .sp{flex:1}
.wk-facets,.lt{display:flex;flex-wrap:wrap;align-items:center;gap:4px}
.wk-tools .selbtn{border-color:transparent;background:none;color:var(--ink2)}
.wk-tools .selbtn:hover,.wk-tools .selbtn[aria-expanded=true]{background:var(--hover);color:var(--ink)}
.wk-tools .pop-at>.btn{border-color:transparent;background:none;color:var(--ink2);border-radius:var(--r-s)}
.wk-tools .pop-at>.btn:hover{background:var(--hover);color:var(--ink)}
.wk-facets .selbtn b{font-weight:var(--w-medium);color:var(--accent-ink)}
.wk-facets .lbl{display:inline-flex;align-items:center;gap:6px}
.wk-facets .lbl svg{color:var(--muted)}
.wk-facets .lbl:has(b) svg{color:var(--accent-ink)}
.wk-facets .menu [aria-current=true]{color:var(--ink);font-weight:var(--w-medium)}
.lt-size{margin-left:4px}
.wk-today{color:var(--accent-ink);text-decoration:none}
.wk-today:hover{text-decoration:underline;text-underline-offset:2px}
.wk-tally{display:flex;flex:none;align-items:center;gap:10px;margin:0 0 2px;color:var(--muted);font-size:var(--fs-s);white-space:nowrap}
.wk-bar{display:inline-flex;width:120px;height:6px;border-radius:var(--r-pill);overflow:hidden;background:var(--line);gap:1px}
.wk-bar i{display:block;height:100%}
/* The line under the views is the heading's line. */
.work-page>.phead{border-bottom:0}
@media (max-width:640px){
.work-page>.phead{grid-template-columns:28px minmax(0,1fr) auto}
.work-page>.phead>.pacts{grid-column:3;grid-row:1}
.work-page>.phead .vtabs{display:flex}
.work-page>.phead .vtabs-ph{display:none}
.work-page>.phead .vtab{width:44px;height:44px;padding:0;justify-content:center}
.work-page>.phead .vtab>svg{display:block}
.work-page>.phead .vtab-t{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.work-page:is(.qp,.gpl)>.phead{grid-template-columns:28px minmax(0,1fr)}
.work-page:is(.qp,.gpl)>.phead>.pacts{grid-column:1/-1;grid-row:auto}
.work-page.qp>.phead .vtabs{display:none}
.work-page.qp>.phead .vtabs-ph{display:flex}
}
@container main (max-width:640px){
.wk-tools{flex-wrap:nowrap}
.wk-tools .sp,.lt>.select,.lt .lt-size{display:none}
.wk-facets{flex:1 1 auto;min-width:0;flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;mask-image:linear-gradient(to right,var(--ink) calc(100% - 28px),transparent)}
.wk-facets>*{flex:none}
.wk-facets>.select:has(b){order:-1}
.wk-facets .selbtn{min-width:44px;max-width:none;padding:0 8px;background:var(--press);border-radius:var(--r-pill)}
.wk-facets .selbtn>svg,.wk-facets .lbl svg{display:none}
.lt .pop-at>.btn{width:44px;justify-content:center;position:relative}
.lt .pop-l{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.wk-facets .menu{position:fixed;left:8px;right:8px;top:auto;bottom:calc(72px + env(safe-area-inset-bottom));max-height:60vh}
.wv{display:none}
.wv-ph{display:flex;flex:1 1 auto;padding-bottom:8px}
.wv-ph .select,.wv-ph .selbtn{width:100%}
.wv-ph .selbtn{justify-content:space-between}
.wv-at{border-bottom:0}
}
@container main (max-width:900px){
.wv-at .wk-tally{display:none}
.wk{grid-template-columns:minmax(0,1fr)}
.wk-views{position:static;flex-direction:row;flex-wrap:wrap;gap:4px;padding-bottom:8px;margin-bottom:6px;border-bottom:1px solid var(--line)}
.wk-views>div{display:contents}
.wk-views h3{display:none}
.wk-views ul{display:contents}
.wk-views a{min-height:44px;align-items:center}
}
`;
