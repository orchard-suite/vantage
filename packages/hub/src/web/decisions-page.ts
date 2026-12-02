/**
 * Decision records in the browser: the Decisions tab of a workspace (each
 * registry it holds, filtered by category, status, and words), and what a
 * record's page (record-view.ts) shares with it: Markdown bodies rendered
 * with raw HTML shown as text, where a citation or a key becomes a link to
 * its thing (VAN-0005), and the controls that rule on a proposal.
 */
import { renderDoc } from '@vantage/render';
import { splitKeys, type KeyLinks } from '@vantage/model';
import type { AccessibleWorkspace } from '../authz.ts';
import { escapeHtml } from './html.ts';
import { seal } from './marks.ts';
import { calendarDay } from '../day.ts';
import { leadOf } from '../decisions/lead.ts';
import { ico } from './icons.ts';
import { recordUrl } from '../decisions/read.ts';
import { STATUSES, STATUS_LABEL, type Decision, type DecisionStatus, type Registry } from '../decisions/types.ts';

export interface DecisionFilter {
  readonly registry?: string | undefined;
  readonly category?: number | undefined;
  readonly status?: DecisionStatus | undefined;
  readonly q?: string | undefined;
}

export interface DecisionsTabModel {
  readonly registries: readonly Registry[];
  /** The registry shown; absent when the workspace holds none. */
  readonly current?: Registry;
  /** Every record of the current registry, for the counts on the filters. */
  readonly all: readonly Decision[];
  /** The records the filter keeps. */
  readonly shown: readonly Decision[];
  readonly filter: DecisionFilter;
  /** The shown records the reader may accept or decline, by id. */
  readonly ruleable?: ReadonlySet<string>;
}

const PILL: Record<DecisionStatus, string> = { proposed: 'warn', accepted: 'ok', declined: '', deprecated: '', superseded: '' };

export function statusPill(s: DecisionStatus): string {
  return `<span class="pill ${PILL[s]}">${STATUS_LABEL[s]}</span>`;
}

export function tabHref(ws: AccessibleWorkspace, f: DecisionFilter): string {
  const p = new URLSearchParams({ tab: 'decisions' });
  if (f.registry) p.set('registry', f.registry);
  if (f.category !== undefined) p.set('category', String(f.category));
  if (f.status) p.set('status', f.status);
  if (f.q) p.set('q', f.q);
  return `/w/${encodeURIComponent(ws.slug)}?${p.toString()}`;
}

export function decisionsTab(ws: AccessibleWorkspace, m: DecisionsTabModel): string {
  const intro = `<div class="tab-intro"><h2 id="t-head">Records</h2><p>What this workspace decided, one record per decision. A record that governs a box shows on that box in the viewer.</p></div>`;
  const cur = m.current;
  if (!cur) return `<section aria-labelledby="t-head">${intro}<p class="none-here"><b>No decision registry here yet.</b> An author makes one with <code>vantage_registries</code> or <code>POST /api/v1/workspaces/${escapeHtml(ws.slug)}/registries</code>.</p></section>`;
  const f = { ...m.filter, registry: cur.prefix };
  const chip = (href: string, label: string, n: number | undefined, on: boolean): string => `<a class="chip" href="${escapeHtml(href)}"${on ? ' aria-pressed="true"' : ''}>${label}${n !== undefined ? `<span class="n">${n}</span>` : ''}</a>`;
  const registries = m.registries.length > 1 ? `<div class="reg-filters" role="group" aria-label="Registries">${m.registries.map((r) => chip(tabHref(ws, { registry: r.prefix }), `${ico('book', 13)}${escapeHtml(r.prefix)} ${escapeHtml(r.name)}`, undefined, r.prefix === cur.prefix)).join('')}</div>` : '';
  const cats = cur.categories.filter((c) => f.category === c.digit || m.all.some((d) => d.category === c.digit)).map((c) => chip(tabHref(ws, { ...f, category: f.category === c.digit ? undefined : c.digit }), escapeHtml(c.name), m.all.filter((d) => d.category === c.digit).length, f.category === c.digit));
  const statuses = STATUSES.filter((s) => f.status === s || m.all.some((d) => d.status === s)).map((s) => chip(tabHref(ws, { ...f, status: f.status === s ? undefined : s }), STATUS_LABEL[s], m.all.filter((d) => d.status === s).length, f.status === s));
  const all = chip(tabHref(ws, { registry: cur.prefix }), 'All', m.all.length, f.category === undefined && !f.status && !f.q);
  const search = `<form class="reg-search" method="get" action="/w/${encodeURIComponent(ws.slug)}"><input type="hidden" name="tab" value="decisions"><input type="hidden" name="registry" value="${escapeHtml(cur.prefix)}"><label class="sr-only" for="dec-q">Search records</label><input class="field" id="dec-q" name="q" type="search" data-filter=".rows" placeholder="Search ${escapeHtml(cur.prefix)} records" value="${escapeHtml(f.q ?? '')}"></form>`;
  const bar = `<div class="reg-bar">${registries}<div class="reg-filters" role="group" aria-label="Filter by category"><span class="reg-label">Category</span>${all}${cats.join('')}</div><div class="reg-filters" role="group" aria-label="Filter by status"><span class="reg-label">Status</span>${statuses.join('')}</div>${search}</div>`;
  const rows = m.shown.map((d) => {
    const lead = d.status === 'superseded' || d.status === 'declined' ? '' : leadOf(d.decision);
    const sub = [STATUS_LABEL[d.status], d.categoryName, ...(d.status === 'superseded' && d.supersededBy ? [`superseded by ${d.supersededBy.ref}`] : d.deciders.length ? [d.deciders.join(', ')] : [])].map(escapeHtml).join(' · ');
    const row = `<a class="dec-row${d.status === 'superseded' || d.status === 'deprecated' || d.status === 'declined' ? ' gone' : ''}" href="${escapeHtml(recordUrl(ws.slug, d.ref))}">${seal(d.status)}<span class="ib-key">${escapeHtml(d.ref)}</span><span class="t"><b>${escapeHtml(d.title)}</b>${lead ? `<span class="dec-lead">${escapeHtml(lead)}</span>` : ''}<span>${sub}</span></span><time datetime="${escapeHtml(d.decidedOn ?? d.updatedOn)}" title="${d.decidedOn ? 'Decided' : 'Last updated'}">${escapeHtml(calendarDay(d.decidedOn ?? d.updatedOn))}</time></a>`;
    return m.ruleable?.has(d.id) ? row + rowRuling(d.ref) : row;
  });
  const list = rows.length ? `<div class="rows">${rows.join('')}</div>` : `<p class="none-here">${m.all.length ? 'No record matches this filter.' : `<b>${escapeHtml(cur.prefix)} has no records yet.</b> Agents write one with <code>vantage_write</code> to <code>${escapeHtml(cur.prefix)}</code>, or bring a repository's records in with <code>vantage_decision_import</code>.`}</p>`;
  return `<section aria-labelledby="t-head">${intro}${bar}${list}</section>`;
}

/** Markdown to HTML, with each citation and key a link to its thing, or plain text when it names nothing the reader may open. */
export function bodyHtml(id: string, markdown: string, links: KeyLinks): string {
  if (!markdown.trim()) return '<p class="none">None recorded.</p>';
  return renderDoc(id, markdown, undefined, undefined, links).html;
}

/** Plain words as HTML, with each key that resolves a link to its thing. */
export function keyedHtml(text: string, links: KeyLinks): string {
  return splitKeys(text)
    .map((p) => {
      if ('text' in p) return escapeHtml(p.text);
      const hit = links.get(p.key);
      return hit ? `<a class="key" href="${escapeHtml(hit.url)}"${hit.title ? ` title="${escapeHtml(`${p.key} ${hit.title}`)}"` : ''}>${p.key}</a>` : p.key;
    })
    .join('');
}

/** Every citation, item, and key a body's Markdown names, so the page resolves them before it draws. */
export function keysOf(...markdown: readonly string[]): string[] {
  const out = new Set<string>();
  for (const md of markdown) {
    const page = renderDoc('x', md);
    for (const k of [...page.decisions, ...page.items, ...page.keys]) out.add(k);
  }
  return [...out];
}

/** The Markdown of a record's body, every part of it. */
export const recordMarkdown = (d: Decision): string[] => [d.context, d.decision, d.consequences, ...d.alternatives.map((a) => a.rejected)];

/** Who the reader rules as: a person the record waits on, or an admin acting for them (VAN-3073). */
export type RulingAs = boolean | 'admin';

/** Accept, and decline with a note: the one act of VAN-3069, wherever a record that waits on the reader shows. Decline opens its note only when asked for. */
export function rulingControls(ref: string, forOwner = false): string {
  const api = escapeHtml(`/api/v1/decisions/${encodeURIComponent(ref)}/rule`);
  const f = forOwner ? ' data-for="owner"' : '';
  return `<form class="dec-ruling" data-api="${api}" data-rule="accept"${f}><button class="btn sm primary" data-act="accept">${ico('check', 14)}Accept</button></form><details class="dec-decline"><summary class="btn sm" data-act="decline">Decline</summary><form class="dec-ruling" data-api="${api}" data-rule="decline"${f}><input class="field" name="note" maxlength="500" placeholder="Why it is declined" aria-label="Why ${escapeHtml(ref)} is declined" required><button class="btn sm">Decline it</button></form></details><p class="work-error" role="alert" hidden></p>`;
}

/** The controls under a row of a list, for a proposed record that waits on the reader. */
export function rowRuling(ref: string): string {
  return `<div class="work-actions dec-rule dec-row-rule" aria-label="Rule on ${escapeHtml(ref)}">${rulingControls(ref)}</div>`;
}

/** A ruling's script, on the record page and on every list with ruling rows: one listener on the page, so controls the Inbox's pane loads later work too. Each control posts once until it fails, then shows the page as it stands, or the next card it names. A form with its own body (data-body) sends that, with its note under the name data-note gives. */
export const RULE_SCRIPT = `
(() => {
  const csrf = document.querySelector('meta[name=csrf]')?.content ?? '';
  const keys = new WeakMap();
  document.addEventListener('toggle', (e) => {
    const d = e.target;
    if (d instanceof HTMLDetailsElement && d.matches('.dec-decline') && d.open) d.querySelector('input')?.focus();
  }, true);
  document.addEventListener('submit', async (e) => {
    const f = e.target.closest('form[data-rule]');
    if (!f) return;
    e.preventDefault();
    if (!keys.has(f)) keys.set(f, crypto.randomUUID());
    const err = f.closest('.dec-rule')?.querySelector('.work-error');
    const note = f.querySelector('[name=note]')?.value;
    const body = f.dataset.body ? { ...JSON.parse(f.dataset.body), ...(f.dataset.note ? { [f.dataset.note]: note ?? '' } : {}) } : { ...(f.dataset.rule === 'accept' ? { accept: true } : { decline: note }), ...(f.dataset.for === 'owner' ? { forOwner: true } : {}) };
    const res = await fetch(f.dataset.api, { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': csrf, 'idempotency-key': keys.get(f) }, body: JSON.stringify(body) });
    const next = f.dataset.next;
    if (res.ok) return next ? location.assign(document.getElementById('ib-pane') ? location.pathname + '?open=' + encodeURIComponent(next) : next) : location.reload();
    keys.delete(f);
    const j = await res.json().catch(() => ({}));
    if (err) { err.textContent = j.message || j.error || 'That did not land; try again.'; err.hidden = false; }
  });
})();
`;

/** What a proposal waits for, in words: its rulers, how many must accept, and how many have (VAN-2016). */
export function waitingWords(d: Pick<Decision, 'waitsOn' | 'owner'>): string {
  const w = d.waitsOn;
  if (!w) return d.owner ? `Proposed: it waits for its owner, ${d.owner}, to accept or decline it.` : 'Proposed: it waits for its decision makers to accept or decline it.';
  const who = w.rulers.length ? w.rulers.join(', ') : 'nobody: its ruling policy names no one who can rule, and an admin must fix it';
  const many = w.needs > 1 ? ` It needs ${w.needs} of them to accept this revision; ${w.approvals.length} ${w.approvals.length === 1 ? 'has' : 'have'}.` : '';
  return `Proposed: it waits for ${w.needs === 1 && w.rulers.length > 1 ? 'one of ' : ''}${who} to accept or decline it.${many}${w.escalated ? ' It waited past its policy\'s time, so the layer above may rule on it too.' : ''}`;
}

/** Narrows the shown records as the reader types, by the words in each row; Enter still asks the hub, which reads every field. */
export const RECORD_FILTER_SCRIPT = `(function(){var q=document.querySelector('input[data-filter]');if(!q)return;var list=document.querySelector(q.getAttribute('data-filter'));if(!list)return;
q.addEventListener('input',function(){var w=q.value.trim().toLowerCase().split(/\\s+/).filter(Boolean);[].forEach.call(list.querySelectorAll('.dec-row'),function(r){var t=r.textContent.toLowerCase(),hide=w.some(function(x){return t.indexOf(x)<0});r.hidden=hide;var n=r.nextElementSibling;if(n&&n.classList.contains('dec-row-rule'))n.hidden=hide})})})();`;
