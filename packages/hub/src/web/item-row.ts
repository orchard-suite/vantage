/**
 * One item as a row of a flat list, for lists drawn without groups, such as
 * a saved query or a kind's list: its ring, its title, its key and why it is
 * there, and its due pill and day. Styles are look-rows.ts.
 */
import type { Row } from '../tracking/read.ts';
import { calendarDay } from '../day.ts';
import { escapeHtml } from './html.ts';
import { duePill, itemUrl } from './work-views.ts';
import { named, ring } from './marks.ts';

export function itemRow(r: Row): string {
  const why = [r.workspace, r.owner ? `owner ${named(r.owner)}` : 'no owner', ...(r.run ? [`${r.agent ?? 'an agent'} is working on it${r.beats ? ' now' : ''}`] : [])].join(' · ');
  return `<a class="ib-row" href="${escapeHtml(itemUrl(r.workspace, r.key))}">${ring(r.class)}<span class="ib-t"><b>${escapeHtml(r.title)}</b><span class="ib-why"><span class="ib-key">${escapeHtml(r.key)}</span><span>${escapeHtml(why)}</span></span></span><span class="ib-side">${duePill(r)}<time datetime="${escapeHtml(r.updated)}">${escapeHtml(calendarDay(r.updated))}</time></span></a>`;
}
