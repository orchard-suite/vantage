/**
 * Tracked work in the browser: the Work tab of a workspace (its kinds,
 * filtered by state, with live counts) and the page of one item. The page
 * offers only the moves the gate opens to the reader, and every button
 * calls the same verbs the API and the agents call, with a key the page
 * makes so a double click lands once.
 */
import type { AccessibleWorkspace } from '../authz.ts';
import type { BaseKind, RoadmapLook } from '@vantage/model';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import type { KeyLinks } from '@vantage/model';
import { bodyHtml, keyedHtml } from './decisions-page.ts';
import type { KindRow } from '../tracking/kinds.ts';
import { attestedText, type Card, type Row } from '../tracking/read.ts';
import type { MoveOption } from '../tracking/gate.ts';
import { spanText } from '../tracking/dates.ts';
import { rollupText } from '../tracking/milestone.ts';
import { duePill, itemUrl, roadmapMount, WORK_VIEWS_CSS } from './work-views.ts';
import { dueText, type DueFilter } from '../tracking/due.ts';
import { bulkBar, filterForm, pickBox, WORK_BULK_CSS, type WorkFilters } from './work-bulk.ts';
import { proposalSection } from './proposal-view.ts';
import { isRequest } from '../tracking/risk.ts';
import { standingSection, WORK_EVIDENCE_CSS, type Barred, type EvidenceRow } from './work-evidence.ts';
import { flowHref } from './flow-page.ts';

/** How the tab shows the same items: the server's list, or the roadmap surface (lanes, timeline, path) the documents show too (VAN-3036). */
export type WorkLook = 'list' | 'roadmap';

export interface WorkTabModel {
  readonly kinds: readonly KindRow[];
  readonly current?: KindRow;
  readonly counts: Readonly<Record<string, number>>;
  readonly rows: readonly Row[];
  readonly total: number;
  readonly state?: string | undefined;
  /** The list narrowed to the items overdue or due soon. */
  readonly due?: DueFilter | undefined;
  /** For a kind that reads due dates: how many of its items are overdue and due soon. */
  readonly dueCounts?: { readonly overdue: number; readonly soon: number };
  readonly look: WorkLook;
  /** Whether the reader writes the workspace, and so may put items in order. */
  readonly author: boolean;
  /** The roadmap's look when the tab shows it. */
  readonly roadmapLook: RoadmapLook;
  /** The live stream of the kind's document, so an open roadmap hears its items move. */
  readonly events?: string | undefined;
  /** What the list is narrowed by: owner, holder, scope, a label. */
  readonly filters: WorkFilters;
  /** The scope tree's ids, for the scope filter. */
  readonly scopes: readonly string[];
}

/** Every kind reads as a list and as a roadmap; one with a horizon opens on its roadmap, any other on its list. */
export function defaultLook(k: KindRow): WorkLook {
  return k.definition.labels.some((l) => l.name === 'horizon' && l.type === 'choice') ? 'roadmap' : 'list';
}

const PILL: Record<Row['class'], string> = { 'not-started': '', 'in-progress': 'warn', done: 'ok', parked: '' };

export { itemUrl };

function tabHref(ws: AccessibleWorkspace, kind: string | undefined, state?: string, look?: WorkLook, due?: DueFilter): string {
  const p = new URLSearchParams({ tab: 'work' });
  if (kind) p.set('kind', kind);
  if (state) p.set('state', state);
  if (due) p.set('due', due);
  // Always named: a roadmap kind opens on its roadmap, so a list must be asked for.
  if (look) p.set('look', look);
  return `/w/${encodeURIComponent(ws.slug)}?${p.toString()}`;
}

function rowLink(ws: AccessibleWorkspace, r: Row, stateText: ReadonlyMap<string, string>, pick: boolean): string {
  const sub = [r.owner ? `owner ${r.owner}` : 'no owner', r.holders.length ? `held by ${r.holders.join(', ')}` : 'nobody holds it', ...(r.run ? [`working now: ${r.run}`] : []), ...Object.entries(r.labels).filter(([k]) => k !== 'horizon').map(([k, v]) => `${k} ${v}`), ...(r.proofAt ? [`proof ${r.proofAt}`] : []), ...(r.attested ? [attestedText(r.attested)] : [])].join(' · ');
  const link = `<a class="dec-row${r.due?.overdue ? ' overdue' : ''}" href="${escapeHtml(itemUrl(ws.slug, r.key))}"><span class="ref">${escapeHtml(r.key)}</span><span class="t"><b>${escapeHtml(r.title)}</b><span>${escapeHtml(sub)}</span></span>${duePill(r)}<span class="pill ${PILL[r.class]}">${escapeHtml(stateText.get(r.state) ?? r.state)}</span><time datetime="${escapeHtml(r.updated)}" title="Last changed">${escapeHtml(r.updated)}</time></a>`;
  return pick ? `<div class="sel-row">${pickBox(r.key)}${link}</div>` : link;
}

export function workTab(ws: AccessibleWorkspace, m: WorkTabModel): string {
  const intro = `<div class="tab-intro"><h2 id="t-head">Work</h2><p>The work this workspace tracks. Each kind follows its lifecycle: the hub refuses any move the picture does not draw. Agents take and move items through the hub's tools; a business tool calls the same verbs over the API.</p></div>`;
  const cur = m.current;
  // A kind of request has a front door anyone in the organization files through (VAN-3029).
  const door = cur && isRequest(cur.definition) ? `<p class="none-here">Anyone in the organization files a request at <a class="link" href="/request/${encodeURIComponent(cur.prefix)}">/request/${escapeHtml(cur.prefix)}</a>; send them that link.</p>` : '';
  if (!cur) return `<section aria-labelledby="t-head">${intro}<p class="none-here"><b>No kind of work here yet.</b> <a class="link" href="/w/${encodeURIComponent(ws.slug)}/flow/new">Make one from a template</a>, expedited or gated, or save a diagram with a <code>kind</code> block (<code>base: work-item</code> starts from the hub's own lifecycle).</p></section>`;
  const chip = (href: string, label: string, n: number | undefined, on: boolean): string => `<a class="chip" href="${escapeHtml(href)}"${on ? ' aria-pressed="true"' : ''}>${label}${n !== undefined ? `<span class="n">${n}</span>` : ''}</a>`;
  const kinds = m.kinds.length > 1 ? `<div class="reg-filters" role="group" aria-label="Kinds">${m.kinds.map((k) => chip(tabHref(ws, k.prefix), `${escapeHtml(k.prefix)} ${escapeHtml(k.name)}`, undefined, k.id === cur.id)).join('')}</div>` : '';
  const all = Object.values(m.counts).reduce((s, x) => s + x, 0);
  const states = cur.definition.states.map((s) => chip(tabHref(ws, cur.prefix, m.state === s.id ? undefined : s.id, m.look, m.due), escapeHtml(s.text), m.counts[s.id] ?? 0, m.state === s.id));
  const dc = m.dueCounts;
  const dueBar = dc ? `<div class="reg-filters" role="group" aria-label="Filter by due date">${chip(tabHref(ws, cur.prefix, m.state, m.look, m.due === 'overdue' ? undefined : 'overdue'), 'Overdue', dc.overdue, m.due === 'overdue')}${chip(tabHref(ws, cur.prefix, m.state, m.look, m.due === 'soon' ? undefined : 'soon'), 'Due soon', dc.soon, m.due === 'soon')}</div>` : '';
  const lookNames: Record<WorkLook, string> = { list: 'List', roadmap: 'Roadmap' };
  const lookBar = `<div class="reg-filters" role="group" aria-label="Show as">${(['list', 'roadmap'] as const).map((l) => chip(tabHref(ws, cur.prefix, m.state, l, m.due), lookNames[l], undefined, m.look === l)).join('')}</div>`;
  const narrow = filterForm(ws, cur, m.filters, { state: m.state, look: m.look, due: m.due }, m.scopes);
  const flowLinks = `<div class="reg-filters" role="group" aria-label="Flow"><a class="chip" href="${escapeHtml(flowHref(ws.slug, cur.prefix))}">How ${escapeHtml(cur.prefix)} flows</a>${m.author ? `<a class="chip" href="/w/${encodeURIComponent(ws.slug)}/flow/new">New kind of work</a>` : ''}</div>`;
  const bar = `<div class="reg-bar">${kinds}${flowLinks}<div class="reg-filters" role="group" aria-label="Filter by state">${chip(tabHref(ws, cur.prefix, undefined, m.look, m.due), 'All', all, !m.state)}${states.join('')}</div>${dueBar}${lookBar}</div>${narrow}${m.author ? bulkBar(cur) : ''}`;
  const stateText = new Map(cur.definition.states.map((s) => [s.id, s.text]));
  const more = m.total > m.rows.length ? `<p class="none-here">${m.total - m.rows.length} more; pick a state to narrow the list.</p>` : '';
  if (!m.rows.length) return `<section aria-labelledby="t-head">${intro}${bar}<p class="none-here">${all ? (m.due ? `No item here is ${m.due === 'overdue' ? 'overdue' : 'due soon'}.` : 'No item is in this state.') : `<b>${escapeHtml(cur.prefix)} has no items yet.</b> Agents make one with <code>vantage_write</code> to <code>${escapeHtml(cur.prefix)}</code>.`}</p></section>`;
  if (m.look === 'roadmap') {
    const query = { ...(m.state ? { state: m.state } : {}), ...(m.due ? { due: m.due } : {}), ...(m.filters.owner ? { owner: m.filters.owner } : {}), ...(m.filters.holder ? { holder: m.filters.holder } : {}), ...(m.filters.scope ? { scope: m.filters.scope } : {}), ...(m.filters.label ? { label: m.filters.label } : {}) };
    return `<section aria-labelledby="t-head">${intro}${door}${bar}${roadmapMount(ws, cur, m.roadmapLook, query, m.events, m.author)}</section>`;
  }
  const body = `<div class="rows">${m.rows.map((r) => rowLink(ws, r, stateText, m.author)).join('')}</div>`;
  return `<section aria-labelledby="t-head">${intro}${door}${bar}${body}${more}</section>`;
}

export interface ItemPageModel {
  readonly card: Card;
  readonly body: string;
  readonly moves: readonly MoveOption[];
  readonly notes: readonly string[];
  readonly history: readonly string[];
  readonly links: readonly string[];
  readonly files: readonly { id: string; name: string; size: number }[];
  /** Whether the reader writes the workspace: notes and holds are theirs to make. */
  readonly author: boolean;
  readonly held: boolean;
  /** Whether the reader watches it, to hear about it without holding it. */
  readonly watching: boolean;
  /** Where the kind's lifecycle is drawn; absent for one that follows the hub's shipped lifecycle. */
  readonly lifecycleUrl?: string | undefined;
  /** The shipped kind whose lifecycle it follows, when it draws none of its own. */
  readonly shipped?: BaseKind | undefined;
  /** For a proposal: whether a move to its accepted state is open to the reader. */
  readonly accepts?: boolean;
  /** What each key the page names opens, for the reader (VAN-0005). */
  readonly keys: KeyLinks;
  /** The releases, branches, and deployments that carried its commits (VAN-3059). */
  readonly evidence?: readonly EvidenceRow[];
  /** Approvals the reader's role would open that VAN-2013 bars, with why. */
  readonly barred?: readonly Barred[];
  /** How its kind flows. */
  readonly flowUrl?: string | undefined;
}

/** The page body of one item; the route wraps it in the app frame. */
export function itemBody(ws: AccessibleWorkspace | undefined, wsName: string, m: ItemPageModel): string {
  const c = m.card;
  const api = `/api/v1/items/${encodeURIComponent(c.key)}`;
  const crumbs = ws
    ? `<nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a>${ico('right', 12)}<a href="/w/${encodeURIComponent(ws.slug)}">${escapeHtml(wsName)}</a>${ico('right', 12)}<a href="${escapeHtml(tabHref(ws, c.kind))}">${escapeHtml(c.kind)} work</a>${ico('right', 12)}<span aria-current="page">${escapeHtml(c.key)}</span></nav>`
    : '';
  const head = `<header class="dec-head">${crumbs}<span class="ref">${escapeHtml(c.key)}</span><h1>${escapeHtml(c.title)}</h1><div class="ws-meta"><span class="pill ${PILL[c.class]}">${escapeHtml(c.stateText)}</span><span>since ${escapeHtml(c.since)}</span>${m.flowUrl ? `<a href="${escapeHtml(m.flowUrl)}">How ${escapeHtml(c.kindName)} flows</a>` : m.lifecycleUrl ? `<a href="${escapeHtml(m.lifecycleUrl)}">How ${escapeHtml(c.kindName)} moves</a>` : `<span>follows the hub's ${escapeHtml((m.shipped ?? 'work-item').replace('-', ' '))} lifecycle</span>`}</div></header>`;
  const cell = (label: string, value: string): string => `<div><span class="caps">${label}</span><b>${value}</b></div>`;
  const meta = [
    cell('Asked by', escapeHtml(c.asker ?? 'Nobody')),
    cell('Owner', escapeHtml(c.owner ?? 'Nobody')),
    ...(c.delegated ? [cell('Delegated', escapeHtml(c.delegated))] : []),
    cell('Held by', escapeHtml(c.holders.join(', ') || 'Nobody')),
    ...(c.watchers.length ? [cell('Watched by', escapeHtml(c.watchers.join(', ')))] : []),
    ...(c.claim ? [cell('Working now', escapeHtml(c.claim))] : []),
    ...(c.scope ? [cell('Scope', escapeHtml(c.scope))] : []),
    ...(c.due ? [cell('Due', `${escapeHtml(dueText(c.due))}${c.due.overdue ? ' <span class="pill bad">Overdue</span>' : ''}`)] : []),
    ...Object.entries(c.labels).filter(([k]) => !(c.due && k === 'due')).map(([k, v]) => cell(escapeHtml(k), escapeHtml(String(v)))),
    ...(c.parent ? [cell('Part of', keyedHtml(c.parent, m.keys))] : []),
    ...(c.span ? [cell('Span', escapeHtml(spanText(c.span)))] : []),
    ...(c.milestone ? [cell('Milestone', escapeHtml(rollupText(c.milestone)))] : []),
    ...(c.exposure ? [cell('Exposure', escapeHtml(c.exposure))] : []),
    ...(c.forecast ? [cell('Forecast', escapeHtml(c.forecast))] : []),
    ...(c.unreadable ? [cell('Cannot read', escapeHtml(c.unreadable.join('; ')))] : []),
    ...(c.ref ? [cell("Owner's key", `<code>${escapeHtml(c.ref)}</code>`)] : []),
    ...(c.revision ? [cell('Revision', `<code>${escapeHtml(c.revision)}</code>`)] : []),
  ];
  const moveButtons = m.moves.map((o) => {
    const needsNote = o.needs.includes('note');
    return `<form class="work-move" data-api="${escapeHtml(api)}/move" data-to="${escapeHtml(o.to)}">${needsNote ? `<input class="field" name="note" maxlength="4000" placeholder="Why: ${escapeHtml(o.label)}" aria-label="Note for ${escapeHtml(o.label)}" required>` : ''}<button class="btn sm${o.to === 'done' ? ' primary' : ''}">${escapeHtml(o.label)} → ${escapeHtml(o.toText)}</button></form>`;
  });
  const holdBtn = m.author ? `<button class="btn ghost sm" type="button" data-work="${escapeHtml(api)}/${m.held ? 'release' : 'hold'}">${m.held ? 'Let go of it' : 'Hold it'}</button>` : '';
  const watchBtn = `<button class="btn ghost sm" type="button" data-work="${escapeHtml(api)}/${m.watching ? 'release' : 'hold'}" data-body='{"watch":true}' title="${m.watching ? 'Stop hearing about it' : 'Hear about its questions, answers, due dates, and lapsed runs without holding it'}">${m.watching ? 'Stop watching' : 'Watch'}</button>`;
  const actions = `<div class="work-actions" aria-label="Moves open to you">${moveButtons.join('') || '<span class="none">No move is open to you from here.</span>'}${holdBtn}${watchBtn}<p class="work-error" role="alert" hidden></p></div>`;
  const noteForm = m.author ? `<form class="work-note" data-api="${escapeHtml(api)}/notes"><label class="sr-only" for="work-note">Add a note</label><textarea class="field" id="work-note" name="text" rows="3" maxlength="4000" placeholder="Add a note" required></textarea><button class="btn sm">Add note</button></form>` : '';
  const list = (items: readonly string[], none: string): string => (items.length ? `<ul class="dec-links">${items.map((x) => `<li>${keyedHtml(x, m.keys)}</li>`).join('')}</ul>` : `<p class="none">${none}</p>`);
  const notes = m.notes.length ? m.notes.map((n) => `<div class="dec-alt">${bodyHtml(`${c.key}-n`, n, m.keys)}</div>`).join('') : '<p class="none">No notes yet.</p>';
  const files = m.files.length ? `<ul class="dec-links">${m.files.map((f) => `<li><a href="${escapeHtml(api)}/files/${encodeURIComponent(f.id)}">${escapeHtml(f.name)}</a> <span class="caps">${f.size.toLocaleString('en-US')} bytes</span></li>`).join('')}</ul>` : '<p class="none">No files.</p>';
  const body = c.hasBody ? `<section class="work-body" aria-label="The work">${m.body.trim() ? bodyHtml(`${c.key}-b`, m.body, m.keys) : '<p class="none">No description yet.</p>'}</section>` : '';
  const proposal = c.proposal ? proposalSection(api, c.proposal, !!m.accepts) : '';
  const standing = m.evidence?.length || m.barred?.length ? standingSection(m.evidence ?? [], m.barred ?? []) : '<div class="work-live" data-runs></div>';
  return `<div class="dec-page">${head}${actions}<div class="dec-meta">${meta.join('')}</div>${standing}<article class="dec-body">${proposal}${body}<h2>Notes</h2>${noteForm}${notes}<h2>Links</h2>${list(m.links, 'No links.')}<h2>Files</h2>${files}<h2>History</h2>${list(m.history, 'Nothing yet.')}</article></div>`;
}

/** The page's one script: each move, hold, and note calls the API with one key per control until it fails, so a double click lands once, then shows the item as it stands. */
export const WORK_SCRIPT = `
(() => {
  const csrf = document.querySelector('meta[name=csrf]')?.content ?? '';
  const err = document.querySelector('.work-error');
  const keys = new WeakMap();
  const call = async (el, url, body) => {
    if (!keys.has(el)) keys.set(el, crypto.randomUUID());
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': csrf, 'idempotency-key': keys.get(el) }, body: JSON.stringify(body) });
    if (res.ok) return location.reload();
    keys.delete(el);
    const j = await res.json().catch(() => ({}));
    if (err) { err.textContent = j.message || j.error || 'That did not land; try again.'; err.hidden = false; }
  };
  for (const f of document.querySelectorAll('form.work-move')) f.addEventListener('submit', (e) => { e.preventDefault(); const note = f.querySelector('[name=note]')?.value; call(f, f.dataset.api, { to: f.dataset.to, ...(note ? { note } : {}) }); });
  for (const f of document.querySelectorAll('form.work-accept')) f.addEventListener('submit', (e) => { e.preventDefault(); const ids = [...f.querySelectorAll('[name=change]:checked')].map((x) => x.value); if (!ids.length) return; call(f, f.dataset.api, { accept: ids.length === Number(f.dataset.total) ? true : ids }); });
  for (const f of document.querySelectorAll('form.work-note')) f.addEventListener('submit', (e) => { e.preventDefault(); call(f, f.dataset.api, { text: f.querySelector('[name=text]').value }); });
  for (const b of document.querySelectorAll('button[data-work]')) b.addEventListener('click', () => call(b, b.dataset.work, b.dataset.body ? JSON.parse(b.dataset.body) : { person: 'me' }));
})();
`;

export const WORK_CSS = `${WORK_VIEWS_CSS}${WORK_BULK_CSS}${WORK_EVIDENCE_CSS}
.work-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.work-move{display:flex;gap:6px;align-items:center}
.work-move .field{height:30px;min-width:220px}
.work-note{display:flex;flex-direction:column;gap:8px;align-items:flex-start;margin:0 0 14px}
.work-note .field{width:100%;max-width:640px}
.work-error{flex-basis:100%;margin:0;color:var(--bad-ink)}
.work-body{border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);padding:2px 18px 6px;margin-bottom:8px}
.work-body h2{font-size:15px}
`;
