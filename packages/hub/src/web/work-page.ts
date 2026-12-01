/**
 * Tracked work in the browser: the Work tab of a workspace (its kinds,
 * filtered by state, with live counts), and the one script an item's page
 * runs: every button calls the same verbs the API and the agents call,
 * with a key the page makes so a double click lands once.
 */
import type { AccessibleWorkspace } from '../authz.ts';
import type { RoadmapLook } from '@vantage/model';
import { escapeHtml } from './html.ts';
import { ring } from './marks.ts';
import type { KindRow } from '../tracking/kinds.ts';
import { attestedText, type Row } from '../tracking/read.ts';
import { duePill, itemUrl, roadmapMount, WORK_VIEWS_CSS } from './work-views.ts';
import { type DueFilter } from '../tracking/due.ts';
import { FACT_TEXT, type Fact } from '../tracking/facts.ts';
import { bulkBar, filterForm, pickBox, WORK_BULK_CSS, type WorkFilters } from './work-bulk.ts';
import type { SavedQuery } from '../tracking/saved-query.ts';
import { itemRow } from './inbox.ts';
import { isRequest } from '../tracking/risk.ts';
import { isGoal } from '../tracking/goal.ts';
import { WORK_EVIDENCE_CSS } from './work-evidence.ts';
import { flowHref } from './flow-page.ts';

/** How the tab shows the same items: the server's list, or the roadmap surface (lanes, timeline, path) the documents show too (VAN-3036). */
export type WorkLook = 'list' | 'roadmap';

export interface WorkTabModel {
  readonly kinds: readonly KindRow[];
  readonly current?: KindRow;
  /** With no kind picked: the workspace's own roadmap across its kinds, as the query that names it (VAN-3068). */
  readonly all?: {
    readonly query: string;
    /** The query before the bar's words narrow it: what the roadmap falls back to when they do not read. */
    readonly base: string;
    /** The department scope it opens on, for a workspace whose owner scope has scopes under it (VAN-3086). */
    readonly dept?: string;
    /** It shows the department's lineup. */
    readonly lineup?: true;
  };
  readonly counts: Readonly<Record<string, number>>;
  readonly rows: readonly Row[];
  readonly total: number;
  readonly state?: string | undefined;
  /** The list narrowed to the items overdue or due soon. */
  readonly due?: DueFilter | undefined;
  /** For a kind that reads due dates: how many of its items are overdue and due soon. */
  readonly dueCounts?: { readonly overdue: number; readonly soon: number };
  /** The list narrowed to the items with a fact the hub works out (VAN-3071). */
  readonly fact?: Fact | undefined;
  /** How many of the kind's items have each fact its kind can have. */
  readonly factCounts: Readonly<Partial<Record<Fact, number>>>;
  readonly look: WorkLook;
  /** Whether the reader writes the workspace, and so may put items in order. */
  readonly author: boolean;
  /** The roadmap's look when the tab shows it. */
  readonly roadmapLook: RoadmapLook;
  /** The live stream of the kind's document, so an open roadmap hears its items move. */
  readonly events?: string | undefined;
  /** What the list is narrowed by: the item query. */
  readonly filters: WorkFilters;
  /** The saved queries, for the chips beside the bar. */
  readonly saved: readonly SavedQuery[];
  /** Why the query was refused, in its own words. */
  readonly error?: string | undefined;
}

/** Every kind reads as a list and as a roadmap; one with a horizon opens on its roadmap, any other on its list. */
export function defaultLook(k: KindRow): WorkLook {
  return k.definition.labels.some((l) => l.name === 'horizon' && l.type === 'choice') ? 'roadmap' : 'list';
}

const PILL: Record<Row['class'], string> = { 'not-started': '', 'in-progress': 'warn', done: 'ok', parked: '' };

export { itemUrl };

export function tabHref(ws: AccessibleWorkspace, kind: string | undefined, state?: string, look?: WorkLook, due?: DueFilter, query?: string, fact?: Fact): string {
  const p = new URLSearchParams({ tab: 'work' });
  if (kind) p.set('kind', kind);
  if (query) p.set('query', query);
  if (state) p.set('state', state);
  if (due) p.set('due', due);
  if (fact) p.set('fact', fact);
  // Always named: a roadmap kind opens on its roadmap, so a list must be asked for.
  if (look) p.set('look', look);
  return `/w/${encodeURIComponent(ws.slug)}?${p.toString()}`;
}

function rowLink(ws: AccessibleWorkspace, r: Row, stateText: ReadonlyMap<string, string>, pick: boolean): string {
  const sub = [r.owner ? `owner ${r.owner}` : 'no owner', r.holders.length ? `held by ${r.holders.join(', ')}` : 'nobody holds it', ...(r.run ? [`working now: ${r.run}`] : []), ...Object.entries(r.labels).filter(([k]) => k !== 'horizon').map(([k, v]) => `${k} ${v}`), ...(r.proofAt ? [`proof ${r.proofAt}`] : []), ...(r.attested ? [attestedText(r.attested)] : r.grade ? [`done, ${r.grade}`] : [])].join(' · ');
  const link = `<a class="dec-row${r.due?.overdue ? ' overdue' : ''}" href="${escapeHtml(itemUrl(ws.slug, r.key))}"><span class="ref">${ring(r.class)}${escapeHtml(r.key)}</span><span class="t"><b>${escapeHtml(r.title)}</b><span>${escapeHtml(sub)}</span></span>${duePill(r)}<span class="pill ${PILL[r.class]}">${escapeHtml(stateText.get(r.state) ?? r.state)}</span><time datetime="${escapeHtml(r.updated)}" title="Last changed">${escapeHtml(r.updated)}</time></a>`;
  return pick ? `<div class="sel-row">${pickBox(r.key)}${link}</div>` : link;
}

export function workTab(ws: AccessibleWorkspace, m: WorkTabModel): string {
  const intro = `<div class="tab-intro"><h2 id="t-head">Work</h2><p>The work this workspace tracks. Each kind follows its lifecycle: the hub refuses any move the picture does not draw. Agents take and move items through the hub's tools; a business tool calls the same verbs over the API.</p></div>`;
  if (m.all) return allTab(ws, m, m.all.query, intro);
  const cur = m.current;
  // A kind of request has a front door anyone in the organization files through (VAN-3029).
  const door = cur && isRequest(cur.definition) ? `<p class="none-here">Anyone in the organization files a request at <a class="link" href="/request/${encodeURIComponent(cur.prefix)}">/request/${escapeHtml(cur.prefix)}</a>; send them that link.</p>` : '';
  if (!cur) return `<section aria-labelledby="t-head">${intro}<p class="none-here"><b>No kind of work here yet.</b> <a class="link" href="/w/${encodeURIComponent(ws.slug)}/flow/new">Make one from a template</a>, expedited or gated, or save a diagram with a <code>kind</code> block (<code>base: work-item</code> starts from the hub's own lifecycle).</p></section>`;
  // A chip keeps the query typed, so a state, a due date, or a look narrows it further.
  const tabQ = (state?: string, look?: WorkLook, due?: DueFilter, fact: Fact | null = m.fact ?? null): string => tabHref(ws, cur.prefix, state, look, due, m.filters.query, fact ?? undefined);
  const chip = (href: string, label: string, n: number | undefined, on: boolean): string => `<a class="chip" href="${escapeHtml(href)}"${on ? ' aria-pressed="true"' : ''}>${label}${n !== undefined ? `<span class="n">${n}</span>` : ''}</a>`;
  const kinds = kindChips(ws, m.kinds, cur.prefix);
  const all = Object.values(m.counts).reduce((s, x) => s + x, 0);
  const states = cur.definition.states.map((s) => chip(tabQ(m.state === s.id ? undefined : s.id, m.look, m.due), escapeHtml(s.text), m.counts[s.id] ?? 0, m.state === s.id));
  const dc = m.dueCounts;
  const dueBar = dc ? `<div class="reg-filters" role="group" aria-label="Filter by due date">${chip(tabQ(m.state, m.look, m.due === 'overdue' ? undefined : 'overdue'), 'Overdue', dc.overdue, m.due === 'overdue')}${chip(tabQ(m.state, m.look, m.due === 'soon' ? undefined : 'soon'), 'Due soon', dc.soon, m.due === 'soon')}</div>` : '';
  const facts = Object.entries(m.factCounts) as [Fact, number][];
  const factBar = facts.length ? `<div class="reg-filters" role="group" aria-label="Filter by what the hub works out">${facts.map(([f, n]) => chip(tabQ(m.state, m.look, m.due, m.fact === f ? null : f), FACT_TEXT[f], n, m.fact === f)).join('')}</div>` : '';
  const lookNames: Record<WorkLook, string> = { list: 'List', roadmap: 'Roadmap' };
  const lookBar = `<div class="reg-filters" role="group" aria-label="Show as">${(['list', 'roadmap'] as const).map((l) => chip(tabQ(m.state, l, m.due), lookNames[l], undefined, m.look === l)).join('')}</div>`;
  const narrow = filterForm(ws, cur, m.filters, { state: m.state, look: m.look, due: m.due, fact: m.fact }, m.saved, m.error);
  const flowLinks = `<div class="reg-filters" role="group" aria-label="Flow"><a class="chip" href="${escapeHtml(flowHref(ws.slug, cur.prefix))}">How ${escapeHtml(cur.prefix)} flows</a>${isGoal(cur.definition) ? `<a class="chip" href="/w/${encodeURIComponent(ws.slug)}/goals">Goals by year</a>` : ''}${m.author ? `<a class="chip" href="/w/${encodeURIComponent(ws.slug)}/flow/new">New kind of work</a>` : ''}</div>`;
  const bar = `<div class="reg-bar">${kinds}${flowLinks}<div class="reg-filters" role="group" aria-label="Filter by state">${chip(tabQ(undefined, m.look, m.due), 'All', all, !m.state)}${states.join('')}</div>${dueBar}${factBar}${lookBar}</div>${narrow}${m.author ? bulkBar(cur) : ''}`;
  const stateText = new Map(cur.definition.states.map((s) => [s.id, s.text]));
  const more = m.total > m.rows.length ? `<p class="none-here">${m.total - m.rows.length} more; pick a state to narrow the list.</p>` : '';
  if (!m.rows.length) return `<section aria-labelledby="t-head">${intro}${bar}<p class="none-here">${all ? (m.fact ? `No item here is ${FACT_TEXT[m.fact].toLowerCase()}.` : m.due ? `No item here is ${m.due === 'overdue' ? 'overdue' : 'due soon'}.` : m.filters.query ? 'No item you may see matches the query.' : 'No item is in this state.') : `<b>${escapeHtml(cur.prefix)} has no items yet.</b> Agents make one with <code>vantage_write</code> to <code>${escapeHtml(cur.prefix)}</code>.`}</p></section>`;
  if (m.look === 'roadmap') {
    const query = { ...(m.state ? { state: m.state } : {}), ...(m.due ? { due: m.due } : {}), ...(m.fact ? { fact: m.fact } : {}), ...(m.filters.query && !m.error ? { query: m.filters.query } : {}) };
    return `<section aria-labelledby="t-head">${intro}${door}${bar}${roadmapMount(ws, cur, m.roadmapLook, query, m.events, m.author)}</section>`;
  }
  const body = `<div class="rows">${m.rows.map((r) => rowLink(ws, r, stateText, m.author)).join('')}</div>`;
  return `<section aria-labelledby="t-head">${intro}${door}${bar}${body}${more}</section>`;
}

/** The kinds as chips, All first: the workspace's own roadmap across them (VAN-3068). */
function kindChips(ws: AccessibleWorkspace, kinds: readonly KindRow[], on: string | undefined): string {
  const chip = (href: string, label: string, pressed: boolean): string => `<a class="chip" href="${escapeHtml(href)}"${pressed ? ' aria-pressed="true"' : ''}>${label}</a>`;
  return `<div class="reg-filters" role="group" aria-label="Kinds">${chip(tabHref(ws, undefined), 'All work', on === undefined)}${kinds.map((k) => chip(tabHref(ws, k.prefix), `${escapeHtml(k.prefix)} ${escapeHtml(k.name)}`, k.prefix === on)).join('')}</div>`;
}

/** The tab across every kind: the workspace's roadmap, levels joined by part-of, or the same top items as a list; a department's, its whole scope and its lineup (VAN-3086). */
function allTab(ws: AccessibleWorkspace, m: WorkTabModel, query: string, intro: string): string {
  const all = m.all!;
  const on = all.lineup ? 'lineup' : m.look;
  const look = (l: WorkLook | 'lineup'): string => {
    const p = new URLSearchParams({ tab: 'work', look: l });
    if (m.filters.query) p.set('query', m.filters.query);
    return `<a class="chip" href="/w/${encodeURIComponent(ws.slug)}?${escapeHtml(p.toString())}"${on === l ? ' aria-pressed="true"' : ''}>${l === 'list' ? 'List' : l === 'lineup' ? 'Lineup' : 'Roadmap'}</a>`;
  };
  const bar = `<div class="reg-bar">${kindChips(ws, m.kinds, undefined)}<div class="reg-filters" role="group" aria-label="Show as">${look('roadmap')}${all.dept ? look('lineup') : ''}${look('list')}</div></div>${filterForm(ws, undefined, m.filters, { look: on }, m.saved, m.error)}`;
  const lead = all.lineup
    ? `<p class="none-here">Every open item under ${escapeHtml(all.dept!)}, in the order agents take them: drag one to its place in the lineup, and its parts follow it. Caps, floors, and shares are in steering.</p>`
    : all.dept
      ? `<p class="none-here">All the work under ${escapeHtml(all.dept)}, across every program: the outcomes at the top with their parts.</p>`
      : `<p class="none-here">Every kind of work here, the outcomes at the top with their parts. A kind's lifecycle is set up in its flow; pick a kind above for its own board.</p>`;
  if (m.look === 'roadmap') {
    const mount = roadmapMount(ws, { prefix: '', name: all.lineup ? 'Lineup' : 'All work' }, m.roadmapLook, m.error ? { query: all.base } : { query }, undefined, m.author);
    return `<section aria-labelledby="t-head">${intro}${bar}${lead}${mount}</section>`;
  }
  const rows = m.rows.length ? `<div class="ib-list-flat">${m.rows.map(itemRow).join('')}</div>` : `<p class="none-here">${m.filters.query ? 'No item you may see matches the query.' : 'No work here yet.'}</p>`;
  return `<section aria-labelledby="t-head">${intro}${bar}${rows}${m.total > m.rows.length ? `<p class="none-here">${m.total - m.rows.length} more; narrow it with the query.</p>` : ''}</section>`;
}

/** The item's one script: each move, hold, and note calls the API with one key per control until it fails, so a double click lands once, then shows the item as it stands. It listens once on the page, so an item the Inbox's pane loads later works too. */
export const WORK_SCRIPT = `
(() => {
  const csrf = document.querySelector('meta[name=csrf]')?.content ?? '';
  const keys = new WeakMap();
  const call = async (el, url, body) => {
    if (!keys.has(el)) keys.set(el, crypto.randomUUID());
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': csrf, 'idempotency-key': keys.get(el) }, body: JSON.stringify(body) });
    if (res.ok) return location.reload();
    keys.delete(el);
    const j = await res.json().catch(() => ({}));
    const err = (el.closest('.pane') ?? document).querySelector('.work-error[role=alert]');
    if (err) { err.textContent = j.message || j.error || 'That did not land; try again.'; err.hidden = false; }
  };
  document.addEventListener('submit', (e) => {
    const f = e.target.closest('form.work-move, form.work-accept, form.work-note[data-api], form.work-part, form.work-measure');
    if (!f) return;
    e.preventDefault();
    if (f.classList.contains('work-move')) { const note = f.querySelector('[name=note]')?.value; return call(f, f.dataset.api, { to: f.dataset.to, ...(note ? { note } : {}) }); }
    if (f.classList.contains('work-accept')) { const ids = [...f.querySelectorAll('[name=change]:checked')].map((x) => x.value); if (ids.length) call(f, f.dataset.api, { accept: ids.length === Number(f.dataset.total) ? true : ids }); return; }
    if (f.classList.contains('work-measure')) { const note = f.querySelector('[name=note]').value.trim(); return call(f, f.dataset.api, { value: Number(f.querySelector('[name=value]').value), ...(note ? { note } : {}) }); }
    if (f.classList.contains('work-part')) { const part = f.querySelector('[name=part]').value.trim().toUpperCase(); return call(f, '/api/v1/items/' + encodeURIComponent(part) + '/links', { rel: 'part-of', target: f.dataset.parent }); }
    call(f, f.dataset.api, { text: f.querySelector('[name=text]').value });
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-work]');
    if (b) call(b, b.dataset.work, b.dataset.body ? JSON.parse(b.dataset.body) : { person: 'me' });
  });
})();
`;

export const WORK_CSS = `${WORK_VIEWS_CSS}${WORK_BULK_CSS}${WORK_EVIDENCE_CSS}
.work-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.work-move,.dec-ruling{display:flex;flex-wrap:wrap;gap:6px;align-items:center;max-width:100%}
.work-move .field,.dec-ruling .field{height:30px;min-width:min(220px,100%)}
.work-note{display:flex;flex-direction:column;gap:8px;align-items:flex-start;margin:0 0 14px}
.work-note .field{width:100%;max-width:640px}
.work-error{flex-basis:100%;margin:0;color:var(--bad-ink)}
.work-body{border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);padding:2px 18px 6px;margin-bottom:8px}
.work-body h2{font-size:15px}
`;
