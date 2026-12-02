/**
 * The Work tab's timeline and path: the same surface a roadmap view
 * stands on in a document (VAN-3036), mounted here by the roadmap bundle
 * and narrowed by the tab's filters, from one read of the kind's items.
 * The list engine draws every other view on the server.
 */
import type { RoadmapLook } from '@vantage/model';
import type { AccessibleWorkspace } from '../authz.ts';
import { escapeHtml } from './html.ts';
import { HUB_VERSION } from '../version.ts';
import type { KindRow } from '../tracking/kinds.ts';
import type { Row } from '../tracking/read.ts';

export const itemUrl = (ws: string, key: string): string => `/w/${encodeURIComponent(ws)}/work/${encodeURIComponent(key)}`;

/** A pill for an item overdue or due soon, and nothing for one that is neither. */
export const duePill = (r: Pick<Row, 'due'>): string => (r.due?.overdue ? `<span class="pill bad" title="Due ${escapeHtml(r.due.date)}">Overdue</span>` : r.due?.soon ? `<span class="pill warn" title="Due ${escapeHtml(r.due.date)}">Due soon</span>` : '');

/** Where the roadmap bundle mounts: the kind, the look it opens on, the tab's filters, and the live stream of the kind's document. A fixed mount keeps its look: the page's own view tabs pick it. */
export function roadmapMount(ws: Pick<AccessibleWorkspace, 'slug'>, k: Pick<KindRow, 'prefix' | 'name'>, look: RoadmapLook, query: Readonly<Record<string, string>>, events: string | undefined, pick: boolean, fixed = false): string {
  const attrs = {
    'data-kind': k.prefix,
    'data-title': k.name,
    'data-look': look,
    'data-query': JSON.stringify(query),
    'data-memory': `vantage.roadmap.look.work.${ws.slug}.${k.prefix || 'all'}`,
    ...(events ? { 'data-events': events } : {}),
    ...(pick ? { 'data-pick': '1' } : {}),
    ...(fixed ? { 'data-fixed': '1' } : {}),
  };
  return `<div class="rm-mount" ${Object.entries(attrs).map(([a, v]) => `${a}="${escapeHtml(v)}"`).join(' ')}><noscript><p class="none-here">The roadmap needs JavaScript; the List shows the same items.</p></noscript></div>`;
}

/** Loads the roadmap bundle when the tab shows a roadmap, under this page's nonce. */
export const ROADMAP_LOADER = `
(() => {
  if (!document.querySelector('.rm-mount')) return;
  const s = document.createElement('script');
  s.src = '/roadmap.js?v=${HUB_VERSION}';
  s.nonce = document.currentScript ? document.currentScript.nonce : '';
  document.head.appendChild(s);
})();
`;

export const WORK_VIEWS_CSS = `
.rm-mount{height:calc(100vh - 240px);min-height:520px;border:1px solid var(--line);border-radius:var(--r-l);overflow:hidden}
@media (max-width:720px){.rm-mount{height:calc(100vh - 160px);min-height:420px;margin:0 -12px;border-radius:0;border-width:1px 0}}
`;
