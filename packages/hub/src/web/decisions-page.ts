/**
 * Decision records in the browser: the Decisions tab of a workspace (each
 * registry it holds, filtered by category, status, and words) and the
 * page of one record. Record bodies are Markdown rendered with raw HTML
 * shown as text; a citation or a key in a body becomes a link to its
 * thing (VAN-0005). A record's page ends with what cites it, grouped by
 * document.
 */
import { renderDoc } from '@vantage/render';
import { splitKeys, type KeyLinks } from '@vantage/model';
import type { AccessibleWorkspace } from '../authz.ts';
import { escapeHtml } from './html.ts';
import { ring } from './marks.ts';
import { ico } from './icons.ts';
import { recordUrl } from '../decisions/read.ts';
import type { Backlinks } from '../decisions/backlinks.ts';
import { positionText } from '../decisions/text.ts';
import { acceptedText, aroundHtml, type RecordAround } from './record-page.ts';
import { STATUSES, STATUS_LABEL, type Decision, type DecisionStatus, type DecisionStub, type Registry } from '../decisions/types.ts';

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

function tabHref(ws: AccessibleWorkspace, f: DecisionFilter): string {
  const p = new URLSearchParams({ tab: 'decisions' });
  if (f.registry) p.set('registry', f.registry);
  if (f.category !== undefined) p.set('category', String(f.category));
  if (f.status) p.set('status', f.status);
  if (f.q) p.set('q', f.q);
  return `/w/${encodeURIComponent(ws.slug)}?${p.toString()}`;
}

export function decisionsTab(ws: AccessibleWorkspace, m: DecisionsTabModel): string {
  const intro = `<div class="tab-intro"><h2 id="t-head">Decisions</h2><p>The architecture decisions behind this workspace's diagrams, one record per decision. A record that governs a box shows on that box in the viewer. Agents read and write them through the hub's MCP tools.</p></div>`;
  const cur = m.current;
  if (!cur) return `<section aria-labelledby="t-head">${intro}<p class="none-here"><b>No decision registry here yet.</b> An author makes one with <code>vantage_registries</code> or <code>POST /api/v1/workspaces/${escapeHtml(ws.slug)}/registries</code>.</p></section>`;
  const f = { ...m.filter, registry: cur.prefix };
  const chip = (href: string, label: string, n: number | undefined, on: boolean): string => `<a class="chip" href="${escapeHtml(href)}"${on ? ' aria-pressed="true"' : ''}>${label}${n !== undefined ? `<span class="n">${n}</span>` : ''}</a>`;
  const registries = m.registries.length > 1 ? `<div class="reg-filters" role="group" aria-label="Registries">${m.registries.map((r) => chip(tabHref(ws, { registry: r.prefix }), `${ico('book', 13)}${escapeHtml(r.prefix)} ${escapeHtml(r.name)}`, undefined, r.prefix === cur.prefix)).join('')}</div>` : '';
  const cats = cur.categories.map((c) => chip(tabHref(ws, { ...f, category: f.category === c.digit ? undefined : c.digit }), `${c.digit} ${escapeHtml(c.name)}`, m.all.filter((d) => d.category === c.digit).length, f.category === c.digit));
  const statuses = STATUSES.map((s) => chip(tabHref(ws, { ...f, status: f.status === s ? undefined : s }), STATUS_LABEL[s], m.all.filter((d) => d.status === s).length, f.status === s));
  const all = chip(tabHref(ws, { registry: cur.prefix }), 'All', m.all.length, f.category === undefined && !f.status && !f.q);
  const search = `<form class="reg-search" method="get" action="/w/${encodeURIComponent(ws.slug)}"><input type="hidden" name="tab" value="decisions"><input type="hidden" name="registry" value="${escapeHtml(cur.prefix)}"><label class="sr-only" for="dec-q">Search records</label><input class="field" id="dec-q" name="q" type="search" placeholder="Search ${escapeHtml(cur.prefix)} records" value="${escapeHtml(f.q ?? '')}"><button class="btn sm">Search</button></form>`;
  const bar = `<div class="reg-bar">${registries}<div class="reg-filters" role="group" aria-label="Filter by category">${all}${cats.join('')}</div><div class="reg-filters" role="group" aria-label="Filter by status">${statuses.join('')}</div>${search}</div>`;
  const rows = m.shown.map((d) => {
    const sub = d.status === 'superseded' && d.supersededBy ? `${escapeHtml(d.categoryName)} · superseded by ${escapeHtml(d.supersededBy.ref)}` : `${escapeHtml(d.categoryName)}${d.deciders.length ? ` · ${escapeHtml(d.deciders.join(', '))}` : ''}`;
    const row = `<a class="dec-row${d.status === 'superseded' || d.status === 'deprecated' || d.status === 'declined' ? ' gone' : ''}" href="${escapeHtml(recordUrl(ws.slug, d.ref))}"><span class="ref">${ring(d.status === 'accepted' ? 'done' : d.status === 'proposed' ? 'proposed' : 'parked')}${escapeHtml(d.ref)}</span><span class="t"><b>${escapeHtml(d.title)}</b><span>${sub}</span></span>${statusPill(d.status)}<time datetime="${escapeHtml(d.updatedOn)}" title="Last updated">${escapeHtml(d.updatedOn)}</time></a>`;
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
      return hit ? `<a href="${escapeHtml(hit.url)}"${hit.title ? ` title="${escapeHtml(`${p.key} ${hit.title}`)}"` : ''}>${p.key}</a>` : p.key;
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

function stubLink(ws: string, s: DecisionStub): string {
  return `<a href="${escapeHtml(recordUrl(ws, s.ref))}">${escapeHtml(s.ref)} ${escapeHtml(s.title)}</a>`;
}

/** Cited by: each document with links to the boxes and pages that cite the record, then each record. */
export function citedByHtml(b: Backlinks): string {
  const docs = b.documents.map((d) => {
    const places = d.places.map((x) => `<a href="${escapeHtml(x.url)}">${x.kind === 'box' ? 'box' : 'page'} <code>${escapeHtml(x.id)}</code></a>${x.citedAs !== b.ref ? ` <span class="caps">as ${escapeHtml(x.citedAs)}</span>` : ''}`);
    return `<li><a href="${escapeHtml(d.url)}">${escapeHtml(d.documentName)}</a> <span class="caps">${escapeHtml(d.workspace)}</span>: ${places.join(', ')}</li>`;
  });
  const records = b.records.map((r) => `<li><a href="${escapeHtml(r.url)}">${escapeHtml(r.ref)} ${escapeHtml(r.title)}</a>: ${escapeHtml(r.places.map((x) => (x === 'related' ? 'Related' : 'text')).join(', '))}</li>`);
  const hidden = b.hidden ? `<li class="none">${b.hidden} more in places you cannot open.</li>` : '';
  const items = [...docs, ...records].join('') + hidden;
  return `<h2>Cited by</h2>${items ? `<ul class="dec-links">${items}</ul>` : '<p class="none">Nothing cites this record yet. Cite it from a box\'s <code>decisions</code> list or a page, so readers find it.</p>'}`;
}

/** The page body of one record; the route wraps it in the app frame. */
/** For a person a proposed record waits on: accept it, or decline it with a note, in one act (VAN-3069). */
/** Who the reader rules as: a person the record waits on, or an admin acting for them (VAN-3073). */
export type RulingAs = boolean | 'admin';

function rulingForm(d: Decision, as: RulingAs): string {
  if (as === 'admin') return `<div class="work-actions dec-rule" aria-label="Rule for the owner"><span>${escapeHtml(`It waits on ${d.promotion?.owner ?? (d.waitsOn?.rulers.length ? d.waitsOn.rulers.join(', ') : (d.owner ?? 'its decision makers'))}. As an admin you may ${d.promotion ? `accept or decline its move to ${d.promotion.to}` : 'accept or decline it'} for them; its history will say an admin did.`)}</span>${rulingControls(d.ref, true)}</div>`;
  if (d.status === 'accepted' && d.promotion) return `<div class="work-actions dec-rule" aria-label="Rule on this move"><span>This record asks to move to ${escapeHtml(d.promotion.to)} under your authority. Accept moves it, and it binds from your scope; decline leaves it where it stands.</span>${rulingControls(d.ref)}</div>`;
  const changes = [...d.amends.map((a) => `amends ${a.ref}`), ...(d.supersedes ? [`supersedes ${d.supersedes.ref}`] : [])].join(', ');
  return `<div class="work-actions dec-rule" aria-label="Rule on this record"><span>This proposal waits for you${changes ? ` (it ${escapeHtml(changes)})` : ''}.${d.waitsOn && d.waitsOn.needs > 1 ? escapeHtml(` It needs ${d.waitsOn.needs} rulers to accept this revision; ${d.waitsOn.approvals.length} ${d.waitsOn.approvals.length === 1 ? 'has' : 'have'}.`) : ''}</span>${rulingControls(d.ref)}</div>`;
}

/** Accept, and decline with a note: the one act of VAN-3069, wherever a record that waits on the reader shows. */
function rulingControls(ref: string, forOwner = false): string {
  const api = escapeHtml(`/api/v1/decisions/${encodeURIComponent(ref)}/rule`);
  const f = forOwner ? ' data-for="owner"' : '';
  return `<form class="dec-ruling" data-api="${api}" data-rule="accept"${f}><button class="btn sm primary">Accept</button></form><form class="dec-ruling" data-api="${api}" data-rule="decline"${f}><input class="field" name="note" maxlength="500" placeholder="Why it is declined" aria-label="Why ${escapeHtml(ref)} is declined" required><button class="btn sm">Decline</button></form><p class="work-error" role="alert" hidden></p>`;
}

/** The controls under a row of a list, for a proposed record that waits on the reader. */
export function rowRuling(ref: string): string {
  return `<div class="work-actions dec-rule dec-row-rule" aria-label="Rule on ${escapeHtml(ref)}">${rulingControls(ref)}</div>`;
}

/** A ruling's script, on the record page and on every list with ruling rows: one listener on the page, so controls the Inbox's pane loads later work too. Each control posts once until it fails, then shows the page as it stands. */
export const RULE_SCRIPT = `
(() => {
  const csrf = document.querySelector('meta[name=csrf]')?.content ?? '';
  const keys = new WeakMap();
  document.addEventListener('submit', async (e) => {
    const f = e.target.closest('form[data-rule]');
    if (!f) return;
    e.preventDefault();
    if (!keys.has(f)) keys.set(f, crypto.randomUUID());
    const err = f.closest('.dec-rule')?.querySelector('.work-error');
    const note = f.querySelector('[name=note]')?.value;
    const body = { ...(f.dataset.rule === 'accept' ? { accept: true } : { decline: note }), ...(f.dataset.for === 'owner' ? { forOwner: true } : {}) };
    const res = await fetch(f.dataset.api, { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': csrf, 'idempotency-key': keys.get(f) }, body: JSON.stringify(body) });
    if (res.ok) return location.reload();
    keys.delete(f);
    const j = await res.json().catch(() => ({}));
    if (err) { err.textContent = j.message || j.error || 'That did not land; try again.'; err.hidden = false; }
  });
})();
`;

/** The page body of one record; `ruling` says the reader is a person it waits on, and `around` is what the hub keeps beside it. The route wraps it in the app frame. */
export function decisionBody(d: Decision, ws: AccessibleWorkspace, wsName: string, links: KeyLinks, cited: Backlinks, ruling: RulingAs = false, around?: RecordAround): string {
  const crumbs = `<nav class="crumbs" aria-label="Breadcrumb"><a href="/w/${encodeURIComponent(ws.slug)}">${escapeHtml(wsName)}</a>${ico('right', 12)}<a href="${escapeHtml(tabHref(ws, { registry: d.registry }))}">${escapeHtml(d.registry)} decisions</a>${ico('right', 12)}<span aria-current="page">${escapeHtml(d.ref)}</span></nav>`;
  const head = `<header class="dec-head">${crumbs}<span class="ref">${escapeHtml(d.ref)}</span><h1>${escapeHtml(d.title)}</h1><div class="ws-meta">${statusPill(d.status)}<span>${escapeHtml(`${d.category} ${d.categoryName}`)}</span></div></header>`;
  const banner =
    d.status === 'superseded' && d.supersededBy
      ? `<div class="banner warn">${ico('error')}<span>Superseded by ${stubLink(ws.slug, d.supersededBy)}. This record keeps the reasons it had.</span></div>`
      : d.status === 'deprecated'
        ? `<div class="banner"><span>Deprecated: this decision no longer applies.</span></div>`
        : d.status === 'declined'
          ? `<div class="banner"><span>Declined: its decision makers turned this proposal down. It keeps its reasons, and its history says why.</span></div>`
          : d.status === 'proposed' || d.promotion
            ? ruling
              ? rulingForm(d, ruling)
              : d.promotion
                ? `<div class="banner"><span>${escapeHtml(`Moving to ${d.promotion.to}: it waits for its new owner, ${d.promotion.owner}, to accept the move. It stands where it is until then.`)}</span></div>`
                : `<div class="banner"><span>${escapeHtml(waitingWords(d))}</span></div>`
            : '';
  const cell = (label: string, value: string): string => `<div><span class="caps">${label}</span><b>${value}</b></div>`;
  const meta = [
    cell('Decision date', escapeHtml(d.decidedOn ?? 'Not recorded')),
    cell('Last updated', escapeHtml(d.updatedOn)),
    cell('Owner', escapeHtml(d.owner ?? 'None named')),
    cell('Authors', escapeHtml(d.authors.join(', ') || 'Not recorded')),
    ...(d.deciders.length ? [cell('Decision makers', escapeHtml(d.deciders.join(', ')))] : []),
    ...(d.accepted ? [cell('Accepted by', escapeHtml(acceptedText(d.accepted)))] : []),
    ...(d.waitsOn ? [cell('Waits on', escapeHtml(d.waitsOn.rulers.join(', ') || 'nobody'))] : []),
    ...(d.waitsOn && d.waitsOn.needs > 1 ? [cell('Approvals', escapeHtml(`${d.waitsOn.approvals.length} of ${d.waitsOn.needs}${d.waitsOn.approvals.length ? `: ${d.waitsOn.approvals.map((a) => (a.for ? `${a.by} for ${a.for}` : a.by)).join(', ')}` : ''}`))] : []),
    ...(d.supersedes ? [cell('Supersedes', stubLink(ws.slug, d.supersedes))] : []),
    ...(d.position ? [cell('Position', escapeHtml(positionText(d.position)))] : []),
    cell('Cite as', `<code>${escapeHtml(d.ref)}</code> · <code>${escapeHtml(d.machineRef)}</code>`),
    ...(d.aliases.length ? [cell('Formerly', d.aliases.map((a) => `<code>${escapeHtml(a)}</code>`).join(' · '))] : []),
  ];
  const alts = d.alternatives.length ? d.alternatives.map((a) => `<div class="dec-alt"><h3>${escapeHtml(a.option)}</h3>${bodyHtml(`${d.id}-alt`, a.rejected, links)}</div>`).join('') : '<p class="none">None recorded.</p>';
  const related = d.related.length ? `<h2>Related</h2><ul class="dec-links">${d.related.map((r) => `<li>${stubLink(ws.slug, r)}</li>`).join('')}</ul>` : '';
  const governs = d.governs.length
    ? `<h2>Governs</h2><ul class="dec-links">${d.governs.map((g) => `<li><a href="/w/${encodeURIComponent(g.workspace)}/${encodeURIComponent(g.document)}${g.view ? `#${encodeURIComponent(g.view)}` : ''}">${escapeHtml(g.documentName)}</a>: ${g.box ? `box <code>${escapeHtml(g.box)}</code>` : `view <code>${escapeHtml(g.view ?? '')}</code>`}</li>`).join('')}</ul>`
    : '';
  const body = `<article class="dec-body"><h2>Context</h2>${bodyHtml(`${d.id}-c`, d.context, links)}<h2>Decision</h2>${bodyHtml(`${d.id}-d`, d.decision, links)}<h2>Consequences</h2>${bodyHtml(`${d.id}-q`, d.consequences, links)}<h2>Alternatives considered</h2>${alts}${related}${governs}${citedByHtml(cited)}${around ? aroundHtml(around) : ''}</article>`;
  return `<div class="dec-page">${head}${banner}<div class="dec-meta">${meta.join('')}</div>${body}</div>`;
}

/** What a proposal waits for, in words: its rulers, how many must accept, and how many have (VAN-2016). */
export function waitingWords(d: Pick<Decision, 'waitsOn' | 'owner'>): string {
  const w = d.waitsOn;
  if (!w) return d.owner ? `Proposed: it waits for its owner, ${d.owner}, to accept or decline it.` : 'Proposed: it waits for its decision makers to accept or decline it.';
  const who = w.rulers.length ? w.rulers.join(', ') : 'nobody: its ruling policy names no one who can rule, and an admin must fix it';
  const many = w.needs > 1 ? ` It needs ${w.needs} of them to accept this revision; ${w.approvals.length} ${w.approvals.length === 1 ? 'has' : 'have'}.` : '';
  return `Proposed: it waits for ${w.needs === 1 && w.rulers.length > 1 ? 'one of ' : ''}${who} to accept or decline it.${many}${w.escalated ? ' It waited past its policy\'s time, so the layer above may rule on it too.' : ''}`;
}
