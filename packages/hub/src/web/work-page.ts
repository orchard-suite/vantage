/**
 * Tracked work in the browser: the Work tab of a space, one kind or all of
 * them, drawn by the list engine (VAN-5017) under one head: the view tabs,
 * one filter bar, and the Display popover. Each view is a display of the
 * same rows; a row opens in the peek, and the peek opens the item's page.
 * And the one script an item's page runs: every button calls the same verbs
 * the API and the agents call, with a key the page makes so a double click
 * lands once.
 */
import type { AccessibleWorkspace } from '../authz.ts';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import type { KindRow } from '../tracking/kinds.ts';
import { itemUrl } from './work-views.ts';
import { type DueFilter } from '../tracking/due.ts';
import { FACT_TEXT, type Fact } from '../tracking/facts.ts';
import { bulkBar, filterForm, type FilterMenu, type WorkFilters } from './work-bulk.ts';
import type { SavedQuery } from '../tracking/saved-query.ts';
import { allOf } from '../tracking/query.ts';
import { isRequest } from '../tracking/risk.ts';
import { peekSplit } from './grammar.ts';
import { displayPopover, displayWords, drawList } from './list/engine.ts';
import type { Display, Source, ViewId } from './list/display.ts';
import type { ListSource } from './list/model.ts';
import { viewHref, workHead, workTabs } from './work-head.ts';
import { whoMenus, type Who } from './work-who.ts';
import { boardViewsBar, type BoardViews } from './work-board-views.ts';

export { itemUrl };

export interface WorkTabModel {
  readonly kinds: readonly KindRow[];
  readonly current?: KindRow;
  /** With no kind picked: all the space's work across its kinds, as the query that names it (VAN-3068). */
  readonly all?: {
    readonly query: string;
    /** The department scope it opens on, for a space whose owner scope has scopes under it (VAN-3086). */
    readonly dept?: string;
    /** The scope whose lineup the Lineup look shows: the space's owner scope when it steers, else the nearest steering scope above it. */
    readonly steer?: string;
    /** It shows the Lineup look. */
    readonly lineup?: true;
  };
  /** What the engine draws, and how. */
  readonly source?: ListSource;
  readonly display?: Display & { readonly source: Source };
  /** A board's shared views, and which is open (VAN-3101). */
  readonly boardViews?: BoardViews;
  /** Where the display is kept, `<space>/<prefix>`. */
  readonly place: string;
  /** Everyone's default, in words, for the Display popover. */
  readonly sharedWords: string;
  /** Where an author sets the default for everyone. */
  readonly sharedApi?: string;
  /** A view the address named that the reader's own display does not open on yet: the page remembers it. */
  readonly remember?: ViewId;
  /** The roadmap surface for the lineup, when the tab shows it. */
  readonly lineupMount?: string;
  /** Every item of the kind, or of the space, before any narrowing. */
  readonly all_items: number;
  /** How many match the narrowing in force. */
  readonly matched: number;
  readonly state?: string | undefined;
  readonly due?: DueFilter | undefined;
  readonly dueCounts?: { readonly overdue: number; readonly soon: number };
  readonly fact?: Fact | undefined;
  readonly factCounts: Readonly<Partial<Record<Fact, number>>>;
  readonly counts: Readonly<Record<string, number>>;
  /** The people and agents the Owner and Holder menus offer. */
  readonly who?: Who;
  readonly author: boolean;
  readonly filters: WorkFilters;
  readonly saved: readonly SavedQuery[];
  readonly error?: string | undefined;
}

/** The Work tab's address for a kind, a view, and the narrowing in force; a link made before keeps working. */
export function tabHref(ws: Pick<AccessibleWorkspace, 'slug'>, kind: string | undefined, state?: string, view?: ViewId, due?: DueFilter, query?: string, fact?: Fact): string {
  return viewHref(ws, kind, view, { query, state, due, fact });
}

const FACT_TONE: Record<Fact, string> = { blocked: 'bad', freed: 'ok', stale: 'bad', unreported: 'warn', unproven: 'ok', quiet: 'warn', backlog: '' };

/** The facts the hub works out, each a chip that narrows the list to it, and the same in words for a phone. */
function facts(ws: AccessibleWorkspace, m: WorkTabModel, view: ViewId | undefined): { html: string; words: string } {
  const k = m.current?.prefix;
  const keep = { query: m.filters.query, state: m.state };
  const chips: string[] = [];
  const words: string[] = [];
  for (const [f, n] of Object.entries(m.factCounts) as [Fact, number][]) {
    if (!n && f !== 'blocked') continue;
    const on = m.fact === f;
    chips.push(`<a class="chip ${FACT_TONE[f]}" href="${escapeHtml(viewHref(ws, k, view, { ...keep, due: m.due, fact: on ? undefined : f }))}"${on ? ' aria-pressed="true"' : ''}>${n} ${escapeHtml(FACT_TEXT[f].toLowerCase())}</a>`);
    if (n) words.push(`${n} ${FACT_TEXT[f].toLowerCase()}`);
  }
  const dc = m.dueCounts;
  if (dc) {
    for (const [d, n, tone, text] of [['overdue', dc.overdue, 'bad', 'overdue'], ['soon', dc.soon, 'warn', 'due soon']] as const) {
      if (!n) continue;
      const on = m.due === d;
      chips.push(`<a class="chip ${tone}" href="${escapeHtml(viewHref(ws, k, view, { ...keep, fact: m.fact, due: on ? undefined : d }))}"${on ? ' aria-pressed="true"' : ''}>${n} ${text}</a>`);
      words.push(`${n} ${text}`);
    }
  }
  return { html: chips.join(''), words: words.join(', ') };
}

/** The menus beside the query: the kind's states and its due dates, each a link that keeps the rest. */
function menus(ws: AccessibleWorkspace, m: WorkTabModel, view: ViewId | undefined): { states?: FilterMenu; due?: FilterMenu; owner?: FilterMenu; holder?: FilterMenu; clear?: string } {
  const k = m.current;
  const keep = { query: m.filters.query, fact: m.fact };
  const states: FilterMenu | undefined = k && [{ label: 'Any state', href: viewHref(ws, k.prefix, view, { ...keep, due: m.due }), checked: !m.state }, ...k.definition.states.map((s) => ({ label: `${s.text} ${m.counts[s.id] ?? 0}`, href: viewHref(ws, k.prefix, view, { ...keep, due: m.due, state: s.id }), checked: m.state === s.id }))];
  const due: FilterMenu | undefined = m.dueCounts && [{ label: 'Any due date', href: viewHref(ws, k?.prefix, view, { ...keep, state: m.state }), checked: !m.due }, { label: `Overdue ${m.dueCounts.overdue}`, href: viewHref(ws, k?.prefix, view, { ...keep, state: m.state, due: 'overdue' }), checked: m.due === 'overdue' }, { label: `Due soon ${m.dueCounts.soon}`, href: viewHref(ws, k?.prefix, view, { ...keep, state: m.state, due: 'soon' }), checked: m.due === 'soon' }];
  const narrowed = m.filters.query || m.state || m.due || m.fact;
  // People and agents side by side: who owns it, who holds it, which agent works it (VAN-5017).
  const who = m.who && whoMenus(m.who, m.filters.query, (query) => viewHref(ws, k?.prefix, view, { query, state: m.state, due: m.due, fact: m.fact }));
  return { ...(states ? { states } : {}), ...(who ? who : {}), ...(due ? { due } : {}), ...(narrowed ? { clear: viewHref(ws, k?.prefix, view) } : {}) };
}

export function workTab(ws: AccessibleWorkspace, m: WorkTabModel): string {
  const cur = m.current;
  if (!cur && !m.all) {
    const make = `<a class="link" href="/w/${encodeURIComponent(ws.slug)}/flow/new">Make one from a template</a>`;
    return `<section class="work-page" aria-label="Work"><p class="none-here"><b>No work list yet.</b> ${make}.</p></section>`;
  }
  const d = m.display;
  const src = m.source;
  const view = d?.view;
  const kind = cur ? { prefix: cur.prefix, name: cur.name } : undefined;
  const narrowed = Boolean(m.filters.query || m.state || m.due || m.fact);
  // A shared view and Mine narrow the board too, and the count says which (VAN-3101).
  const sliced = m.boardViews && d?.view === 'board' ? [m.boardViews.active ? `in ${m.boardViews.active.name}` : '', m.boardViews.mine ? 'yours' : ''].filter(Boolean).join(', ') : '';
  const count = narrowed ? `${m.matched} of ${m.all_items} match the filter` : sliced ? `${m.matched} of ${m.all_items} ${sliced}` : `${m.all_items} item${m.all_items === 1 ? '' : 's'}`;
  const words = m.all?.lineup ? (m.all.steer ? `${count}, in the order agents take them` : count) : src && d ? `${count}, ${displayWords(src, d)}` : count;
  const f = facts(ws, m, view);
  // The filter bar folds away until the reader opens it or a filter is in force.
  const open = narrowed || Boolean(m.error);
  const filterBtn = `<button type="button" class="btn sm" data-filter-toggle aria-controls="work-bar" aria-expanded="${open}">${ico('filter', 14)}Filter${narrowed ? ` <span class="n">${[m.filters.query, m.state, m.due, m.fact].filter(Boolean).length}</span>` : ''}</button>`;
  const pop = src && d && !m.all?.lineup ? displayPopover(src, { place: m.place, display: d, sharedWords: m.sharedWords, ...(m.sharedApi ? { sharedApi: m.sharedApi } : {}) }) : '';
  const tabs = workTabs(ws, kind, src?.options.views ?? [], m.all?.lineup ? 'lineup' : (view ?? 'list'), { lineup: m.all?.dept !== undefined || m.all?.steer !== undefined, keep: { query: m.filters.query } });
  const head = workHead({ ...(kind ? { kind } : {}), spaceName: ws.name, words, facts: f.html, factWords: f.words, actions: `${filterBtn}${pop}`, tabs });
  const bar = filterForm(ws, cur, m.filters, { view, state: m.state, due: m.due, fact: m.fact, ...(m.all?.lineup ? { look: 'lineup' } : {}) }, m.saved, { ...menus(ws, m, view), folded: !open }, m.error);
  // A space's request kind has a front door its members and filers file through, named for the space (VAN-3029, VAN-3103, VAN-2027).
  const door = cur && isRequest(cur.definition) ? `<p class="none-here">Members and the filers this space names file a request at <a class="link" href="/request/${encodeURIComponent(ws.slug)}">/request/${escapeHtml(ws.slug)}</a>; send them that link. <a class="link" href="/settings/spaces/${encodeURIComponent(ws.slug)}#sp-members">Members</a> says who files.</p>` : '';
  const remember = m.remember ? ` data-remember-view="${m.remember}"` : '';
  const say = '<p class="ls-say" role="alert" hidden></p>';
  if (m.all?.lineup && !m.all.steer) return `<section class="work-page" aria-label="Work">${head}${bar}<p class="none-here"><b>No order set for ${escapeHtml(m.all.dept ?? '')}.</b> An admin can set one.</p></section>`;
  if (m.all?.lineup) return `<section class="work-page" aria-label="Work">${head}${bar}<p class="none-here">Every open item under ${escapeHtml(m.all.steer ?? '')}, in the order agents pick them up. Drag one to move it. Its parts move with it.</p>${m.lineupMount ?? ''}</section>`;
  if (!src || !d) return `<section class="work-page" aria-label="Work">${head}${bar}</section>`;
  const bvBar = m.boardViews && d.view === 'board' ? boardViewsBar(m.boardViews, (k) => viewHref(ws, cur?.prefix, 'board', { query: m.filters.query, state: m.state, due: m.due, fact: m.fact, ...k }), { query: allOf(m.boardViews.active?.query, m.filters.query), lanes: d.lanes, props: d.props, order: d.order }) : '';
  const body = d.view === 'timeline' || d.view === 'path' ? drawList(src, d) : `${bvBar}${peekSplit(drawList(src, d))}`;
  const bulk = cur && src.pick && (d.view === 'list' || d.view === 'board' || d.view === 'backlog' || d.view === 'table') ? bulkBar(cur) : '';
  return `<section class="work-page" aria-label="Work"${remember}>${head}${bar}${door}${say}${body}${bulk}</section>`;
}

/** The item's one script: each move, hold, and note calls the API with one key per control until it fails, so a double click lands once, then shows the item as it stands. It listens once on the page, so an item a peek loads later works too. */
export const WORK_SCRIPT = `
(() => {
  const csrf = document.querySelector('meta[name=csrf]')?.content ?? '';
  const keys = new WeakMap();
  const send = (el, method, url, body) => {
    if (!keys.has(el)) keys.set(el, crypto.randomUUID());
    return fetch(url, { method, headers: { 'content-type': 'application/json', 'x-csrf-token': csrf, 'idempotency-key': keys.get(el) }, body: JSON.stringify(body) });
  };
  const fail = async (el, res) => {
    keys.delete(el);
    const j = await res.json().catch(() => ({}));
    const err = (el.closest('.pane') ?? document).querySelector('.work-error[role=alert]');
    if (err) { err.textContent = j.details?.say || j.message || j.error || 'That did not land; try again.'; err.hidden = false; }
  };
  const call = async (el, url, body, method) => {
    const res = await send(el, method || 'POST', url, body);
    return res.ok ? location.reload() : fail(el, res);
  };
  // An unknown is filed in the space's kind, then the item waits on it: two verbs, each safe to send twice.
  const unknown = async (f) => {
    const by = f.querySelector('[name=by]')?.value;
    const res = await send(f, 'PUT', '/api/v1/items', { kind: f.dataset.kind, title: f.querySelector('[name=title]').value.trim(), ...(by ? { labels: { by } } : {}) });
    if (!res.ok) return fail(f, res);
    const made = await res.json();
    return call(f.querySelector('button'), '/api/v1/items/' + encodeURIComponent(f.dataset.item) + '/links', { rel: 'waits-on', target: made.key });
  };
  // Start one like this: one batch action, then the new plan opens.
  const stampIt = async (f) => {
    if (!keys.has(f)) keys.set(f, crypto.randomUUID());
    const date = f.querySelector('[name=date]').value, title = f.querySelector('[name=title]').value.trim();
    const res = await send(f, 'POST', '/api/v1/items/batch', { actions: [{ verb: 'stamp', item: f.dataset.item, key: keys.get(f), ...(title ? { title } : {}), ...(date ? { [f.querySelector('[name=on]').value]: date } : {}) }] });
    if (!res.ok) return fail(f, res);
    const r = (await res.json()).results[0];
    if (r.status === 'refused') return fail(f, { json: async () => ({ message: r.line }) });
    location.href = f.dataset.open + encodeURIComponent(r.key);
  };
  document.addEventListener('submit', (e) => {
    const f = e.target.closest('form.work-stamp, form.work-move, form.work-accept, form.work-note-edit, form.work-note-retract, form.work-note[data-api], form.work-part, form.work-unknown, form.work-measure, form.work-attest, form.work-tick');
    if (!f) return;
    e.preventDefault();
    if (f.classList.contains('work-move')) { const note = f.querySelector('[name=note]')?.value; return call(f, f.dataset.api, { to: f.dataset.to, ...(note ? { note } : {}) }); }
    if (f.classList.contains('work-accept')) { const ids = [...f.querySelectorAll('[name=change]:checked')].map((x) => x.value); if (ids.length) call(f, f.dataset.api, { accept: ids.length === Number(f.dataset.total) ? true : ids }); return; }
    if (f.classList.contains('work-attest')) return call(f, f.dataset.api, { points: Number(f.querySelector('[name=points]').value), note: f.querySelector('[name=note]').value.trim() });
    if (f.classList.contains('work-measure')) { const note = f.querySelector('[name=note]').value.trim(); return call(f, f.dataset.api, { value: Number(f.querySelector('[name=value]').value), ...(note ? { note } : {}) }); }
    if (f.classList.contains('work-unknown')) return unknown(f);
    if (f.classList.contains('work-stamp')) return stampIt(f);
    if (f.classList.contains('work-note-edit')) return call(f, f.dataset.api, { text: f.querySelector('[name=text]').value }, 'PATCH');
    if (f.classList.contains('work-note-retract')) { const reason = f.querySelector('[name=reason]').value.trim(); return call(f, f.dataset.api, reason ? { reason } : {}); }
    if (f.classList.contains('work-tick')) return call(f, f.dataset.api, { criterion: Number(f.dataset.n), [f.querySelector('[name=kind]').value]: f.querySelector('[name=value]').value.trim() });
    if (f.classList.contains('work-part')) { const part = f.querySelector('[name=part]').value.trim().toUpperCase(); return call(f, '/api/v1/items/' + encodeURIComponent(part) + '/links', { rel: 'part-of', target: f.dataset.parent }); }
    call(f, f.dataset.api, { text: f.querySelector('[name=text]').value });
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-work]');
    if (b) call(b, b.dataset.work, b.dataset.body ? JSON.parse(b.dataset.body) : { person: 'me' });
  });
})();
`;

export const WORK_CSS = `
.work-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.work-move,.dec-ruling{display:flex;flex-wrap:wrap;gap:6px;align-items:center;max-width:100%}
.work-move .field,.dec-ruling .field{height:30px;min-width:min(220px,100%)}
.work-note{display:flex;flex-direction:column;gap:8px;align-items:flex-start;margin:0 0 14px}
.work-note .field{width:100%;max-width:640px}
.work-error{flex-basis:100%;margin:0;color:var(--bad-ink)}
`;
