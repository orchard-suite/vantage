/**
 * The Inbox, the hub's front door (VAN-5010): one list of what waits on the
 * reader (records they decide, reviews, questions, role moves), what their
 * agents work now, and what reached them lately (mentions and notices).
 * The Inbox keeps nothing of its own: it draws My work (VAN-3024), the
 * mentions, and the notices. A record or an item opens in the pane beside
 * the list, from the same page its own link serves; every row is that link,
 * so the list works without a script and on a phone.
 */
import type { Mine, StaleGroup } from '../tracking/mine.ts';
import { staleActs } from './insight-view.ts';
import type { Row } from '../tracking/read.ts';
import type { NotificationRow } from '../notify/notify.ts';
import type { MentionItem } from '../mentions.ts';
import type { WaitingRecord } from '../decisions/rule.ts';
import { conflictAsk, type WaitingConflict } from '../conflicts/waiting.ts';
import { changesOf } from '../decisions/rule.ts';
import { rowRuling } from './decisions-page.ts';
import { calendarDay, clockOf, dayOf } from '../day.ts';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { plural, when } from './library.ts';
import { duePill, itemUrl } from './work-views.ts';
import { agentFace, forWhom, named, noticeParts, ring, seal, spoken } from './marks.ts';
import type { Approval, Elsewhere } from '../catalog/ask.ts';
import { approvalHref, approvalRow } from './approval-page.ts';

export interface InboxModel {
  readonly mine: Mine;
  readonly told: readonly NotificationRow[];
  readonly mentions: readonly MentionItem[];
}

/** The notices the Inbox shows; the rest are on My work. */
const TOLD_SHOWN = 5;

/** How long a mention or a notice stays in the Inbox. */
const RECENT_MS = 7 * 86_400_000;

export interface Line {
  readonly href: string;
  /** Opens in the pane beside the list: a record or an item. */
  readonly pane: boolean;
  /** The mark before the title: a ring, a seal, or an icon. */
  readonly mark: string;
  readonly key?: string;
  readonly title: string;
  /** A second line under the title: a proposed record's name, under what it decides. */
  readonly lead?: string;
  readonly why: string;
  readonly side: string;
  /** What follows the row inside the list, such as the acts that rule on a record. */
  readonly after?: string;
}

/** One row: its mark, its title, what a record decides, then its key and why it is here; the acts that follow it share its hover. */
function line(l: Line): string {
  const lead = l.lead ? `<span class="ib-lead">${escapeHtml(l.lead)}</span>` : '';
  const meta = `<span class="ib-why">${l.key ? `<span class="ib-key">${escapeHtml(l.key)}</span>` : ''}<span>${escapeHtml(l.why)}</span></span>`;
  const row = `<a class="ib-row" href="${escapeHtml(l.href)}"${l.pane ? ' data-pane' : ''}>${l.mark}<span class="ib-t"><b>${escapeHtml(l.title)}</b>${lead}${meta}</span><span class="ib-side">${l.side}</span></a>`;
  return l.after ? `<div class="ib-item">${row}${l.after}</div>` : row;
}

const time = (iso: string, label: string): string => `<time datetime="${escapeHtml(iso)}">${escapeHtml(label)}</time>`;

/** A space's name for its slug, as the sidebar shows it; a slug it does not know reads as itself. */
export type SpaceNames = (slug: string) => string;
const asIs: SpaceNames = (slug) => slug;

export function recordLine(r: WaitingRecord, names: SpaceNames = asIs): Line {
  const changes = changesOf(r);
  // What accepting it means leads the row; the record's name follows it.
  return { href: r.url, pane: true, mark: seal('proposed'), key: r.ref, title: r.lead || r.title, ...(r.lead ? { lead: r.title } : {}), why: [names(r.workspace), ...(changes ? [changes] : []), 'you decide it'].join(' · '), side: time(r.updated, calendarDay(r.updated)), after: rowRuling(r.ref) };
}

/** A conflict between records that waits on the reader to settle it (VAN-3072); it opens its compare view. */
export function conflictLine(c: WaitingConflict): Line {
  return { href: c.url, pane: false, mark: `<span class="ib-ico">${ico('warn', 14)}</span>`, key: `conflicts/${c.number}`, title: `${c.records.join(' and ')} clash`, why: `Conflict between records · ${conflictAsk(c)}`, side: time(c.filed, calendarDay(c.filed)) };
}

/** An approval that waits on the reader in another system (VAN-5013): decided in its row, or opened in the pane, with the acts its system opens to them. */
export function approvalLine(a: Approval, now = Date.now()): Line {
  const why = [a.kind ?? 'Approval', ...(a.requester ? [`${a.requester} asked`] : []), ...(a.needed && a.needed > 1 ? [`${a.approvedBy.length} of ${a.needed} approvals`] : [])].join(' · ');
  const at = new Date(a.requestedAt);
  return { href: approvalHref(a.key), pane: true, mark: `<span class="ib-ico">${ico('key', 14)}</span>`, key: a.source, title: a.title, why, side: Number.isNaN(at.getTime()) ? '' : `<time datetime="${escapeHtml(at.toISOString())}" title="${escapeHtml(clockOf(at))}">${escapeHtml(when(at, now))}</time>`, after: approvalRow(a) };
}

/** The approvals from other systems as lines, and the line that says the catalog did not answer when it did not. */
export function elsewhereLines(e: Elsewhere | undefined, now = Date.now()): { lines: Line[]; more: number; note: string } {
  if (!e) return { lines: [], more: 0, note: '' };
  const note = e.error ? `<p class="ib-note" role="status">${ico('warn', 14)}<span>Approvals from other systems are not shown: ${escapeHtml(e.error)}.</span></p>` : '';
  return { lines: e.rows.map((a) => approvalLine(a, now)), more: e.total - e.rows.length, note };
}

export function itemLine(r: Row, why: string): Line {
  return { href: itemUrl(r.workspace, r.key), pane: true, mark: ring(r.class), key: r.key, title: r.title, why, side: `${duePill(r)}${time(r.updated, calendarDay(r.updated))}` };
}

/** Stale-reference cards (VAN-3072) as one row per workspace that opens them one by one in the pane; a workspace with one card shows it, with its two acts on the row. */
export function staleLines(groups: readonly StaleGroup[], names: SpaceNames = asIs): Line[] {
  return groups.map((g): Line =>
    g.total === 1
      ? { ...itemLine(g.first, `${names(g.workspace)} · an old link in a record`), after: staleActs(g.first.key, String(g.first.labels['subject'] ?? ''), undefined, true) }
      : { href: itemUrl(g.workspace, g.first.key), pane: true, mark: `<span class="ib-ico">${ico('link', 14)}</span>`, title: `${g.total} old links in records`, why: `${names(g.workspace)} · opens them one by one`, side: '' },
  );
}

/** One item as a row of the shared list, for lists drawn without groups, such as a saved query. */
export function itemRow(r: Row): string {
  return line(itemLine(r, [r.workspace, r.owner ? `owner ${named(r.owner)}` : 'no owner', ...(r.run ? [`${r.agent ?? 'an agent'} is working on it${r.beats ? ' now' : ''}`] : [])].join(' · ')));
}

/** What the reader's agents work now, and what one stopped on before it finished, as rows (VAN-3080). `names` gives each workspace its name, `day` the side's time. */
export function runLines(running: readonly Row[], stopped: readonly Row[], names: SpaceNames, side: (r: Row, live: boolean) => string): Line[] {
  return [
    ...running.map((r): Line => ({ ...itemLine(r, `${names(r.workspace)} · ${r.agent ?? 'an agent'} ${r.beats ? 'is working on it now' : 'is working on it, with no bridge to say it is alive'}`), side: side(r, !!r.beats) })),
    ...stopped.map((r): Line => ({ ...itemLine(r, `${names(r.workspace)} · stopped before it finished; ${r.resume ?? 'held for its agent to resume'}`), side: side(r, false) })),
  ];
}

export function group(id: string, title: string, lines: readonly Line[], more = 0, moreHref?: string, note = '', mark = ''): string {
  if (!lines.length && !note) return '';
  return `<section class="ib-group${mark ? ' marked' : ''}" aria-labelledby="${id}"><h2 id="${id}">${mark}${escapeHtml(title)}<span>${lines.length + more}</span></h2>${lines.map(line).join('')}${more ? (moreHref ? `<a class="ib-more" href="${escapeHtml(moreHref)}">${more} more</a>` : `<p class="ib-more">${more} more not shown</p>`) : ''}${note}</section>`;
}

/** True when nothing waits, runs, or reached the reader lately: the first run shows instead. */
export function inboxEmpty(m: InboxModel, now = Date.now()): boolean {
  const recent = (d: Date): boolean => now - d.getTime() < RECENT_MS;
  return !m.mine.waiting.total && !m.mine.waiting.stale.length && !m.mine.waiting.records.total && !m.mine.waiting.conflicts.total && !m.mine.elsewhere?.total && !m.mine.elsewhere?.error && !m.mine.running.total && !m.mine.stopped.total && !m.mentions.some((x) => recent(x.createdAt)) && !m.told.some((x) => recent(x.created_at));
}

export function inboxBody(m: InboxModel, now = Date.now(), names: SpaceNames = asIs): string {
  const w = m.mine.waiting;
  const away = elsewhereLines(m.mine.elsewhere, now);
  const waits = [...w.conflicts.rows.map(conflictLine), ...w.records.rows.map((r) => recordLine(r, names)), ...away.lines, ...w.rows.map((r) => itemLine(r, `${names(r.workspace)} · waits for you to ${(w.why[r.key] ?? ['look']).join(' or ')}`)), ...staleLines(w.stale, names)];
  const waitMore = w.total + w.records.total - w.records.rows.length + w.conflicts.total - w.conflicts.rows.length - w.rows.length + away.more;
  const running = runLines(m.mine.running.rows, m.mine.stopped.rows, names, (r, live) => `${agentFace(r.agent ?? 'An agent', live)}${time(r.updated, calendarDay(r.updated))}`);
  const recent = (d: Date): boolean => now - d.getTime() < RECENT_MS;
  const mentions = m.mentions.filter((x) => !x.resolved && recent(x.createdAt)).map((x): Line => ({ href: x.link, pane: false, mark: `<span class="ib-ico">${ico('at', 14)}</span>`, title: x.text, why: `${x.authorLabel ?? 'Someone'} in ${x.documentName}`, side: time(x.createdAt.toISOString(), when(x.createdAt, now)) }));
  // Each notice leads with its outcome; who said what and the key it is about sit under it, and notices about one thing fold into its newest.
  const folded = new Map<string, { readonly x: NotificationRow; readonly n: ReturnType<typeof noticeParts>; count: number }>();
  for (const x of m.told.filter((t) => recent(t.created_at))) {
    const n = noticeParts(spoken(forWhom(x.title)));
    const id = n.key || x.title;
    const had = folded.get(id);
    if (had) had.count++;
    else folded.set(id, { x, n, count: 1 });
  }
  const told = [...folded.values()].map(({ x, n, count }): Line => ({
    href: '/work',
    pane: false,
    mark: `<span class="ib-ico">${ico('chat', 14)}</span>`,
    title: n.outcome,
    why: `${n.key ? `${n.said ? `${n.said} ` : ''}${n.key}` : n.said || spoken(forWhom(x.body.split('\n')[0] ?? ''))}${count > 1 ? ` · ${count} notices` : ''}`,
    side: `<time datetime="${x.created_at.toISOString()}" title="${escapeHtml(clockOf(x.created_at))}">${escapeHtml(calendarDay(dayOf(x.created_at)))}</time>`,
  }));
  const count = waits.length + waitMore;
  const head = `<header class="ib-head"><h1>Inbox</h1><p>${count ? `${plural(count, 'thing')} ${count === 1 ? 'waits' : 'wait'} on you` : 'Nothing waits on you'}${m.mine.running.rows.length ? ` · ${plural(m.mine.running.rows.length, 'agent')} at work` : ''}</p></header>`;
  const list = [group('ib-wait', 'Waiting on you', waits, waitMore, '/work', away.note, seal('proposed')), group('ib-run', 'Agents at work', running), group('ib-said', 'Mentions', mentions), group('ib-told', 'From the hub', told.slice(0, TOLD_SHOWN), Math.max(0, told.length - TOLD_SHOWN), '/work')].join('');
  const empty = list ? '' : `<p class="none-here"><b>All clear.</b> Nothing waits on you, and no agent of yours is working now.</p>`;
  return listPage('Inbox', head, list || empty);
}

/** A list of groups with the pane beside it, as the Inbox and My work draw it. */
export function listPage(label: string, head: string, groups: string): string {
  return `<div class="inbox"><section class="ib-list" aria-label="${escapeHtml(label)}" data-live="list">${head}${groups}</section><section class="ib-pane" id="ib-pane" aria-live="polite" hidden></section></div>`;
}

/** Opens a record or an item in the pane on a wide screen, keeps the address in the bar, walks the list with j and k, and accepts or declines the open record with a and d. A link in the pane marked data-pane-link opens there too, and an item the list does not show (the next card of a group) opens from the address. */
export const INBOX_SCRIPT = `(function(){var pane=document.getElementById('ib-pane');if(!pane)return;var wide=matchMedia('(min-width:1080px)');
function rows(){return [].slice.call(document.querySelectorAll('.ib-row'))}
function open(a,push){if(!a||!wide.matches)return false;rows().forEach(function(r){r.removeAttribute('aria-current')});a.setAttribute('aria-current','true');pane.hidden=false;pane.setAttribute('aria-busy','true');var u=a.getAttribute('href');
fetch(u+(u.indexOf('?')<0?'?':'&')+'pane=1',{credentials:'same-origin'}).then(function(r){if(!r.ok)throw 0;return r.text()}).then(function(h){pane.innerHTML=h;pane.removeAttribute('aria-busy');pane.scrollTop=0;if(push)history.replaceState(null,'',location.pathname+'?open='+encodeURIComponent(u))}).catch(function(){location.href=u});return true}
document.addEventListener('click',function(e){var a=e.target.closest('.ib-row[data-pane],#ib-pane a[data-pane-link]');if(!a||e.metaKey||e.ctrlKey||e.shiftKey)return;if(open(a,true))e.preventDefault()});
document.addEventListener('keydown',function(e){if(e.metaKey||e.ctrlKey||e.altKey)return;var t=e.target;if(t&&(t.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)))return;if(e.key==='a'||e.key==='d'){var on=document.querySelector('.ib-row[aria-current]'),it=on&&on.parentElement.classList.contains('ib-item')?on.parentElement:null,b=it&&it.querySelector('[data-act='+(e.key==='a'?'accept':'decline')+']');if(b){e.preventDefault();b.click()}return}if(e.key!=='j'&&e.key!=='k')return;var l=rows().filter(function(r){return r.hasAttribute('data-pane')}),i=l.indexOf(document.querySelector('.ib-row[aria-current]'));var n=l[Math.max(0,Math.min(l.length-1,i+(e.key==='j'?1:-1)))];if(n){n.focus();open(n,true)}});
var want=new URLSearchParams(location.search).get('open'),first=want?rows().filter(function(r){return r.getAttribute('href')===want})[0]:document.querySelector('.ib-row[data-pane]');
if(!first&&want&&/^\\/w\\//.test(want)){first=document.createElement('a');first.setAttribute('href',want)}open(first,false)})();`;
