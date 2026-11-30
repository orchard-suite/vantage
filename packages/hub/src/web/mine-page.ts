/**
 * A person's own work page at /work, linked from the sidebar on every page:
 * what waits on them (items and proposed records), what their agents work now, what they own, what of
 * theirs is overdue or due soon, what they watch, and the notices the hub
 * sent them. Every row opens the item in its own workspace.
 */
import type { Mine, MineList } from '../tracking/mine.ts';
import type { Row } from '../tracking/read.ts';
import type { NotificationRow } from '../notify/notify.ts';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { plural, when } from './library.ts';
import { duePill, itemUrl } from './work-views.ts';
import { clockOf } from '../day.ts';
import { changesOf, type WaitingRecord } from '../decisions/rule.ts';
import { rowRuling } from './decisions-page.ts';

const PILL: Record<Row['class'], string> = { 'not-started': '', 'in-progress': 'warn', done: 'ok', parked: '' };

export function row(r: Row, why?: readonly string[]): string {
  const sub = [`in ${r.workspace}`, r.owner ? `owner ${r.owner}` : 'no owner', ...(r.run ? [`working now: ${r.run}`] : []), ...(why?.length ? [`waits for you to ${why.join(' or ')}`] : [])].join(' · ');
  return `<a class="dec-row${r.due?.overdue ? ' overdue' : ''}" href="${escapeHtml(itemUrl(r.workspace, r.key))}"><span class="ref">${escapeHtml(r.key)}</span><span class="t"><b>${escapeHtml(r.title)}</b><span>${escapeHtml(sub)}</span></span>${duePill(r)}<span class="pill ${PILL[r.class]}">${escapeHtml(r.state)}</span><time datetime="${escapeHtml(r.updated)}" title="Last changed">${escapeHtml(r.updated)}</time></a>`;
}

function recordRow(r: WaitingRecord): string {
  const sub = [`in ${r.workspace}`, ...(changesOf(r) ? [changesOf(r)] : []), 'waits for you to accept or decline it'].join(' · ');
  return `<a class="dec-row" href="${escapeHtml(r.url)}"><span class="ref">${escapeHtml(r.ref)}</span><span class="t"><b>${escapeHtml(r.title)}</b><span>${escapeHtml(sub)}</span></span><span class="pill warn">Proposed</span><time datetime="${escapeHtml(r.updated)}" title="Last updated">${escapeHtml(r.updated)}</time></a>${rowRuling(r.ref)}`;
}

function section(id: string, title: string, blurb: string, l: MineList, none: string, why?: Readonly<Record<string, readonly string[]>>, records?: Mine['waiting']['records']): string {
  const total = l.total + (records?.total ?? 0);
  const more = total > l.rows.length + (records?.rows.length ?? 0) ? `<p class="none-here">${total - l.rows.length - (records?.rows.length ?? 0)} more.</p>` : '';
  const rows = [...(records?.rows ?? []).map(recordRow), ...l.rows.map((r) => row(r, why?.[r.key]))];
  const body = rows.length ? `<div class="rows">${rows.join('')}</div>${more}` : `<p class="none-here">${none}</p>`;
  return `<section class="lib mine-sec" aria-labelledby="${id}"><div class="lib-head"><h2 id="${id}">${title}</h2><span>${escapeHtml(blurb)}${total ? ` · ${total}` : ''}</span></div>${body}</section>`;
}

function notices(rows: readonly NotificationRow[], now: number): string {
  if (!rows.length) return '';
  const items = rows.map((n) => `<li><span class="name">${escapeHtml(n.title)}</span><span class="where" title="${escapeHtml(clockOf(n.created_at))}">${escapeHtml(when(n.created_at, now))}</span></li>`).join('');
  return `<section class="lib mine-sec" aria-labelledby="mine-told"><div class="lib-head"><h2 id="mine-told">What the hub told you</h2><span>${plural(rows.length, 'notice')} · pick the kinds on your <a class="link" href="/account">account</a></span></div><ul class="results">${items}</ul></section>`;
}

/** The page body; the route wraps it in the app frame. */
export function mineBody(m: Mine, told: readonly NotificationRow[], now = Date.now()): string {
  const head = `<nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a>${ico('right', 12)}<span aria-current="page">My work</span></nav><section class="hello"><h1>My work</h1><p>Your items across every workspace. An agent reads the same list with <code>vantage_outline @me</code>.</p></section>`;
  return [
    head,
    section('mine-wait', 'Waits on you', 'records to rule on, reviews, questions, and moves a role of yours makes', m.waiting, 'Nothing waits on you.', m.waiting.why, m.waiting.records),
    section('mine-run', 'Your agents work now', 'live runs under a claim', m.running, 'No agent of yours holds a claim now.'),
    section('mine-own', 'You own', 'not done', m.owned, 'You own no open item.'),
    section('mine-due', 'Overdue or due soon', 'of the items you own, hold, or watch', m.due, 'Nothing of yours is overdue or due soon.'),
    section('mine-watch', 'You watch', 'heard about without holding', m.watched, 'You watch no item. Watch one from its page.'),
    notices(told, now),
  ].join('');
}
