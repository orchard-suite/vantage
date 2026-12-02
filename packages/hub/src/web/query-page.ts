/**
 * A saved query's page at /queries/<slug> (VAN-3042): its name, owner,
 * and text, then its items as the person who opened it may see them: as
 * the roadmap surface (lanes, timeline, path) across their kinds, or as a
 * list a page at a time (VAN-3068). Every row opens the item in its own
 * workspace.
 */
import type { QueryAnswer } from '../tracking/query-read.ts';
import type { SavedQuery } from '../tracking/saved-query.ts';
import { escapeHtml } from './html.ts';
import { itemRow } from './item-row.ts';
import { who } from './people.ts';

export type QueryLook = 'roadmap' | 'list';

export function queryBody(q: SavedQuery, a: QueryAnswer, slug: string, board: string | undefined, look: QueryLook): string {
  const looks = `<div class="reg-filters" role="group" aria-label="Show as">${(['roadmap', 'list'] as const).map((l) => `<a class="chip" href="?look=${l}"${look === l ? ' aria-pressed="true"' : ''}>${l === 'roadmap' ? 'Roadmap' : 'List'}</a>`).join('')}</div>`;
  const pager = a.pages > 1 ? `<nav class="reg-filters" aria-label="Pages">${a.page > 1 ? `<a class="chip" href="?look=list&amp;page=${a.page - 1}">Earlier</a>` : ''}<span class="chip" aria-current="page">Page ${a.page} of ${a.pages}</span>${a.page < a.pages ? `<a class="chip" href="?look=list&amp;page=${a.page + 1}">Later</a>` : ''}</nav>` : '';
  const mount = `<div class="rm-mount" data-kind="" data-title="${escapeHtml(q.name)}" data-look="lanes" data-query="${escapeHtml(JSON.stringify({ query: `saved: ${slug}`, title: q.name }))}" data-memory="vantage.roadmap.look.query.${escapeHtml(slug)}"><noscript><p class="none-here">The roadmap needs JavaScript; the List shows the same items.</p></noscript></div>`;
  const rows = a.rows.length ? `<div class="ib-list-flat">${a.rows.map(itemRow).join('')}</div>` : '<p class="none-here">No item you may see matches it.</p>';
  const open = board ? `<a class="btn" href="${escapeHtml(board)}">Open on the Work tab</a>` : '';
  return `<section class="lib" aria-labelledby="q-head"><div class="lib-head"><h1 id="q-head">${escapeHtml(q.name)}</h1><span>${q.mine ? 'Your query' : `By ${who(q.owner)}`} · ${a.total} item${a.total === 1 ? '' : 's'}</span></div>
<p class="none-here"><code>${escapeHtml(q.text)}</code> · read as you: you see only the items you may open. Agents read it as <code>queries/${escapeHtml(slug)}</code>.</p>${open}${looks}${look === 'roadmap' ? mount : `${pager}${rows}`}</section>`;
}
