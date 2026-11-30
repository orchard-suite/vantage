/**
 * A saved query's page at /queries/<slug> (VAN-3042): its name, owner,
 * and text, then its items as the person who opened it may see them, a
 * page at a time. Every row opens the item in its own workspace.
 */
import type { QueryAnswer } from '../tracking/query-read.ts';
import type { SavedQuery } from '../tracking/saved-query.ts';
import { escapeHtml } from './html.ts';
import { itemRow } from './inbox.ts';

export function queryBody(q: SavedQuery, a: QueryAnswer, slug: string, board: string | undefined): string {
  const pager = a.pages > 1 ? `<nav class="reg-filters" aria-label="Pages">${a.page > 1 ? `<a class="chip" href="?page=${a.page - 1}">Earlier</a>` : ''}<span class="chip" aria-current="page">Page ${a.page} of ${a.pages}</span>${a.page < a.pages ? `<a class="chip" href="?page=${a.page + 1}">Later</a>` : ''}</nav>` : '';
  const rows = a.rows.length ? `<div class="ib-list-flat">${a.rows.map(itemRow).join('')}</div>` : '<p class="none-here">No item you may see matches it.</p>';
  const open = board ? `<a class="btn" href="${escapeHtml(board)}">Open on the Work tab</a>` : '';
  return `<section class="lib" aria-labelledby="q-head"><div class="lib-head"><h1 id="q-head">${escapeHtml(q.name)}</h1><span>${q.mine ? 'Your query' : `By ${escapeHtml(q.owner)}`} · ${a.total} item${a.total === 1 ? '' : 's'}</span></div>
<p class="none-here"><code>${escapeHtml(q.text)}</code> · read as you: you see only the items you may open. Agents read it as <code>queries/${escapeHtml(slug)}</code>.</p>${open}${pager}${rows}</section>`;
}
