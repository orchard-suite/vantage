/**
 * The Inbox, the hub's front door (VAN-5010): one list of what waits on the
 * reader (records they decide, reviews, questions, role moves), what their
 * agents work now, and what reached them lately (mentions and notices).
 * The Inbox keeps nothing of its own: it draws My work (VAN-3024), the
 * mentions, and the notices. A record or an item opens in the pane beside
 * the list, from the same page its own link serves; every row is that link,
 * so the list works without a script and on a phone.
 */
import type { Mine } from '../tracking/mine.ts';
import type { Row } from '../tracking/read.ts';
import type { NotificationRow } from '../notify/notify.ts';
import type { MentionItem } from '../mentions.ts';
import type { WaitingRecord } from '../decisions/rule.ts';
import { changesOf } from '../decisions/rule.ts';
import { rowRuling } from './decisions-page.ts';
import { clockOf } from '../day.ts';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { plural, when } from './library.ts';
import { duePill, itemUrl } from './work-views.ts';
import { agentFace, ring } from './marks.ts';
import type { Approval, Elsewhere } from '../catalog/ask.ts';
import { approvalHref, approvalRow } from './approval-page.ts';

export interface InboxModel {
  readonly mine: Mine;
  readonly told: readonly NotificationRow[];
  readonly mentions: readonly MentionItem[];
}

/** How long a mention or a notice stays in the Inbox. */
const RECENT_MS = 7 * 86_400_000;

export interface Line {
  readonly href: string;
  /** Opens in the pane beside the list: a record or an item. */
  readonly pane: boolean;
  readonly lead: string;
  readonly key?: string;
  readonly title: string;
  readonly why: string;
  readonly side: string;
  /** What follows the row inside the list, such as the acts that rule on a record. */
  readonly after?: string;
}

function line(l: Line): string {
  return `<a class="ib-row" href="${escapeHtml(l.href)}"${l.pane ? ' data-pane' : ''}>${l.lead}<span class="ib-key">${l.key ? escapeHtml(l.key) : ''}</span><span class="ib-t"><b>${escapeHtml(l.title)}</b><span>${escapeHtml(l.why)}</span></span><span class="ib-side">${l.side}</span></a>${l.after ?? ''}`;
}

const time = (iso: string, label: string): string => `<time datetime="${escapeHtml(iso)}">${escapeHtml(label)}</time>`;

export function recordLine(r: WaitingRecord): Line {
  const changes = changesOf(r);
  return { href: r.url, pane: true, lead: ring('proposed'), key: r.ref, title: r.title, why: [`Proposed record in ${r.workspace}`, ...(changes ? [changes] : []), 'you decide it'].join(' · '), side: time(r.updated, r.updated), after: rowRuling(r.ref) };
}

/** An approval that waits on the reader in another system (VAN-5013): decided in its row, or opened in the pane, with the acts its system opens to them. */
export function approvalLine(a: Approval, now = Date.now()): Line {
  const why = [a.kind ?? 'Approval', ...(a.requester ? [`${a.requester} asked`] : []), ...(a.needed && a.needed > 1 ? [`${a.approvedBy.length} of ${a.needed} approvals`] : [])].join(' · ');
  const at = new Date(a.requestedAt);
  return { href: approvalHref(a.key), pane: true, lead: `<span class="ib-ico">${ico('key', 14)}</span>`, key: a.source, title: a.title, why, side: Number.isNaN(at.getTime()) ? '' : `<time datetime="${escapeHtml(at.toISOString())}" title="${escapeHtml(clockOf(at))}">${escapeHtml(when(at, now))}</time>`, after: approvalRow(a) };
}

/** The approvals from other systems as lines, and the line that says the catalog did not answer when it did not. */
export function elsewhereLines(e: Elsewhere | undefined, now = Date.now()): { lines: Line[]; more: number; note: string } {
  if (!e) return { lines: [], more: 0, note: '' };
  const note = e.error ? `<p class="ib-note" role="status">${ico('warn', 14)}<span>Approvals from other systems are not shown: ${escapeHtml(e.error)}.</span></p>` : '';
  return { lines: e.rows.map((a) => approvalLine(a, now)), more: e.total - e.rows.length, note };
}

export function itemLine(r: Row, why: string): Line {
  return { href: itemUrl(r.workspace, r.key), pane: true, lead: ring(r.class), key: r.key, title: r.title, why, side: `${duePill(r)}${time(r.updated, r.updated)}` };
}

/** One item as a row of the shared list, for lists drawn without groups, such as a saved query. */
export function itemRow(r: Row): string {
  return line(itemLine(r, [r.workspace, r.owner ? `owner ${r.owner}` : 'no owner', ...(r.run ? [`${r.run.split(' for ')[0]} is working on it`] : [])].join(' · ')));
}

export function group(id: string, title: string, lines: readonly Line[], more = 0, moreHref?: string, note = ''): string {
  if (!lines.length && !note) return '';
  return `<section class="ib-group" aria-labelledby="${id}"><h2 id="${id}">${escapeHtml(title)}<span>${lines.length + more}</span></h2>${lines.map(line).join('')}${more ? (moreHref ? `<a class="ib-more" href="${escapeHtml(moreHref)}">${more} more</a>` : `<p class="ib-more">${more} more not shown</p>`) : ''}${note}</section>`;
}

/** True when nothing waits, runs, or reached the reader lately: the first run shows instead. */
export function inboxEmpty(m: InboxModel, now = Date.now()): boolean {
  const recent = (d: Date): boolean => now - d.getTime() < RECENT_MS;
  return !m.mine.waiting.total && !m.mine.waiting.records.total && !m.mine.elsewhere?.total && !m.mine.elsewhere?.error && !m.mine.running.total && !m.mentions.some((x) => recent(x.createdAt)) && !m.told.some((x) => recent(x.created_at));
}

export function inboxBody(m: InboxModel, now = Date.now()): string {
  const w = m.mine.waiting;
  const away = elsewhereLines(m.mine.elsewhere, now);
  const waits = [...w.records.rows.map(recordLine), ...away.lines, ...w.rows.map((r) => itemLine(r, `${r.workspace} · waits for you to ${(w.why[r.key] ?? ['look']).join(' or ')}`))];
  const waitMore = w.total + w.records.total - w.records.rows.length - w.rows.length + away.more;
  const running = m.mine.running.rows.map((r): Line => ({ ...itemLine(r, `${r.workspace} · ${r.run ? `${r.run.split(' for ')[0]} is working on it` : 'an agent is working on it'}`), side: `${agentFace(r.run ?? 'An agent', true)}${time(r.updated, r.updated)}` }));
  const recent = (d: Date): boolean => now - d.getTime() < RECENT_MS;
  const mentions = m.mentions.filter((x) => !x.resolved && recent(x.createdAt)).map((x): Line => ({ href: x.link, pane: false, lead: `<span class="ib-ico">${ico('at', 14)}</span>`, title: x.text, why: `${x.authorLabel ?? 'Someone'} in ${x.documentName}`, side: time(x.createdAt.toISOString(), when(x.createdAt, now)) }));
  const told = m.told.filter((x) => recent(x.created_at)).map((x): Line => ({ href: '/work', pane: false, lead: `<span class="ib-ico">${ico('chat', 14)}</span>`, title: x.title, why: x.body.split('\n')[0] ?? '', side: `<time datetime="${x.created_at.toISOString()}" title="${escapeHtml(clockOf(x.created_at))}">${escapeHtml(when(x.created_at, now))}</time>` }));
  const count = waits.length + waitMore;
  const head = `<header class="ib-head"><h1>Inbox</h1><p>${count ? `${plural(count, 'thing')} ${count === 1 ? 'waits' : 'wait'} on you` : 'Nothing waits on you'}${running.length ? ` · ${plural(running.length, 'agent')} at work` : ''}</p></header>`;
  const list = [group('ib-wait', 'Waiting on you', waits, waitMore, '/work', away.note), group('ib-run', 'Agents at work', running), group('ib-said', 'Mentions', mentions), group('ib-told', 'From the hub', told)].join('');
  const empty = list ? '' : `<p class="none-here"><b>All clear.</b> Nothing waits on you, and no agent of yours is working now.</p>`;
  return listPage('Inbox', head, list || empty);
}

/** A list of groups with the pane beside it, as the Inbox and My work draw it. */
export function listPage(label: string, head: string, groups: string): string {
  return `<div class="inbox"><section class="ib-list" aria-label="${escapeHtml(label)}">${head}${groups}</section><section class="ib-pane" id="ib-pane" aria-live="polite" hidden></section></div>`;
}

/** Opens a record or an item in the pane on a wide screen, keeps the address in the bar, and walks the list with j and k. */
export const INBOX_SCRIPT = `(function(){var pane=document.getElementById('ib-pane');if(!pane)return;var wide=matchMedia('(min-width:1080px)');
function rows(){return [].slice.call(document.querySelectorAll('.ib-row'))}
function open(a,push){if(!a||!wide.matches)return false;rows().forEach(function(r){r.removeAttribute('aria-current')});a.setAttribute('aria-current','true');pane.hidden=false;pane.setAttribute('aria-busy','true');var u=a.getAttribute('href');
fetch(u+(u.indexOf('?')<0?'?':'&')+'pane=1',{credentials:'same-origin'}).then(function(r){if(!r.ok)throw 0;return r.text()}).then(function(h){pane.innerHTML=h;pane.removeAttribute('aria-busy');pane.scrollTop=0;if(push)history.replaceState(null,'',location.pathname+'?open='+encodeURIComponent(u))}).catch(function(){location.href=u});return true}
document.addEventListener('click',function(e){var a=e.target.closest('.ib-row[data-pane]');if(!a||e.metaKey||e.ctrlKey||e.shiftKey)return;if(open(a,true))e.preventDefault()});
document.addEventListener('keydown',function(e){if(e.key!=='j'&&e.key!=='k')return;var t=e.target;if(t&&(t.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)))return;var l=rows().filter(function(r){return r.hasAttribute('data-pane')}),i=l.indexOf(document.querySelector('.ib-row[aria-current]'));var n=l[Math.max(0,Math.min(l.length-1,i+(e.key==='j'?1:-1)))];if(n){n.focus();open(n,true)}});
var want=new URLSearchParams(location.search).get('open'),first=want?rows().filter(function(r){return r.getAttribute('href')===want})[0]:document.querySelector('.ib-row[data-pane]');open(first,false)})();`;
