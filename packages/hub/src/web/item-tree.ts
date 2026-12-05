/**
 * An item's place among the others on its page (VAN-5011): the parent
 * chain in the breadcrumb, its Parts with a bar of done of total, its
 * Links both ways, and its plan, the roadmap surface over `under: <key>`.
 * Every row is a link; every change is the same link verb the API and the
 * agents call.
 */
import type { AccessibleWorkspace } from '../authz.ts';
import type { LinkTarget, PartRow, Related } from '../tracking/related.ts';
import type { Frontier, FrontierRow } from '../tracking/frontier.ts';
import type { Steps } from '../forecast/steps.ts';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { tabHref } from './work-page.ts';
import { roadmapMount } from './work-views.ts';
import type { RoadmapLook } from '@vantage/model';

/** Where an item's plan opens. */
export const planHref = (ws: string, key: string): string => `/w/${encodeURIComponent(ws)}/work/${encodeURIComponent(key)}/plan`;

const a = (url: string, text: string, title?: string): string => `<a href="${escapeHtml(url)}"${title ? ` title="${escapeHtml(title)}"` : ''}>${escapeHtml(text)}</a>`;

/** The breadcrumb: the workspace, the kind, each parent from the top, then this item, and a last crumb when the page is one of the item's own. */
export function itemCrumbs(ws: AccessibleWorkspace, wsName: string, kind: string, key: string, r: Related, here?: { readonly url: string; readonly text: string }): string {
  const sep = ico('right', 12);
  const parents = r.chain.map((c) => a(c.url, c.key, c.title));
  const self = here ? a(here.url, key) : `<span aria-current="page">${escapeHtml(key)}</span>`;
  const tail = here ? `${sep}<span aria-current="page">${escapeHtml(here.text)}</span>` : '';
  return `<nav class="crumbs" aria-label="Breadcrumb">${a(`/w/${encodeURIComponent(ws.slug)}`, wsName)}${sep}${a(tabHref(ws, kind), `${kind} work`)}${parents.map((p) => `${sep}${p}`).join('')}${sep}${self}${tail}</nav>`;
}

function partRow(x: PartRow, home: string, parent: string, author: boolean): string {
  const when = x.forecast ? `85% by ${x.forecast.p85}` : x.class === 'done' ? 'Done' : 'No forecast';
  const detach = author ? `<button class="btn ghost sm" type="button" data-work="/api/v1/items/${escapeHtml(encodeURIComponent(x.key))}/links" data-body="${escapeHtml(JSON.stringify({ rel: 'part-of', target: parent, remove: true }))}" title="Detach ${escapeHtml(x.key)} from ${escapeHtml(parent)}">Detach</button>` : '';
  return `<li class="${x.class}"><span class="dot" aria-hidden="true"></span><a class="k" href="${escapeHtml(x.url)}">${escapeHtml(x.key)}</a><span class="t">${escapeHtml(x.title)}</span><span class="m">${escapeHtml(x.stateText)}</span><span class="m">${escapeHtml(x.owner ?? 'No owner')}</span><span class="m${x.setsDate ? ' sets' : ''}"${x.setsDate ? ' title="The last part to finish: it sets the date"' : ''}>${escapeHtml(when)}${x.setsDate ? ' · sets the date' : ''}</span>${x.workspace !== home ? `<span class="pill">${escapeHtml(x.workspace)}</span>` : ''}${detach}</li>`;
}

/** The Parts section: a bar of done of total, a row per part, and for a person who writes it, a field to add one. */
export function partsSection(key: string, r: Related, author: boolean, partKinds: readonly string[]): string {
  if (!r.partsTotal && !r.partsHidden && !(author && partKinds.length)) return '';
  const bar = r.partsTotal ? `<div class="item-progress"><progress max="${r.partsTotal}" value="${r.partsDone}" aria-label="${r.partsDone} of ${r.partsTotal} parts done"></progress><span>${r.partsDone} of ${r.partsTotal} done</span></div>` : '';
  const rows = r.parts.length ? `<ul class="item-parts">${r.parts.map((x) => partRow(x, r.workspace, key, author)).join('')}</ul>` : '';
  const more = r.partsTotal > r.parts.length ? `<p class="none">${r.partsTotal - r.parts.length} more; <code>vantage_read ${escapeHtml(key)}#parts</code> lists them all.</p>` : '';
  const hidden = r.partsHidden ? `<p class="none">${r.partsHidden} more you may not see.</p>` : '';
  const add = author && partKinds.length ? `<form class="work-part" data-parent="${escapeHtml(key)}"><label class="sr-only" for="work-part">Add a part by key</label><input class="field" id="work-part" name="part" maxlength="40" placeholder="Add a part: ${escapeHtml(partKinds[0]!)}-12" pattern="[A-Za-z][A-Za-z0-9]{1,11}-[0-9]{1,9}" required><button class="btn sm">Add part</button></form>` : '';
  // With no parts yet, adding one is a quiet line, not a section.
  if (!r.partsTotal && !r.partsHidden) return `<details class="item-quiet" id="parts"><summary>${ico('plus', 14)}Add a part</summary>${add}</details>`;
  return `<section class="item-sec" id="parts" aria-labelledby="w-parts"><h2 id="w-parts">Parts</h2>${bar}${rows}${more}${hidden}${add}</section>`;
}

/** The space's unknown kind, as the item page offers it: its prefix and how one may be answered. */
export interface UnknownKind {
  readonly prefix: string;
  readonly by: readonly string[];
  /** Its answer move, from where an open unknown stands to where an answer takes it. */
  readonly answer?: { readonly from: string; readonly to: string } | undefined;
}

/** What Plan this hands the owner's agents with an outcome (VAN-0007): the roadmap skill's chart mode, which builds nothing. */
export const CHART_NOTE = 'Plan this: chart it with the roadmap skill in chart mode. Name the destination, file each unknown you can state now and link what waits on what, and write the rest into the body as not yet known. Build nothing.';

/** Plan this (VAN-0007): its owner hands the outcome to their agents with the chart note for the next run, two writes in one batch. `stamp` makes each press its own. */
export function chartButton(key: string, stamp: number): string {
  const body = { actions: [{ verb: 'put', item: key, delegate: true, key: `chart-${key}-${stamp}-d` }, { verb: 'note', item: key, text: CHART_NOTE, to: 'next', key: `chart-${key}-${stamp}-n` }] };
  return `<button class="btn sm" type="button" data-work="/api/v1/items/batch" data-body="${escapeHtml(JSON.stringify(body))}" title="Hand it to your agents to chart: its destination, its unknowns, and what waits on what">${ico('layers', 14)}Plan this</button>`;
}

/** Start one like this (VAN-0007): a new plan like this one, its dates moved to one anchor; and the mark that lists it among its space's starters. */
export function stampForm(key: string, workspace: string, starter: boolean): string {
  const mark = { actions: [{ verb: 'starter', item: key, on: !starter, key: `starter-${key}-${!starter}` }] };
  const toggle = `<button class="btn sm" type="button" data-work="/api/v1/items/batch" data-body="${escapeHtml(JSON.stringify(mark))}">${starter ? 'Stop listing it as a starter' : 'List it as a starter'}</button>`;
  const form = `<form class="work-stamp" data-item="${escapeHtml(key)}" data-open="/w/${encodeURIComponent(workspace)}/work/"><label class="sr-only" for="stamp-title">The new plan's title</label><input class="field" id="stamp-title" name="title" maxlength="80" placeholder="The new plan's title"><label class="sr-only" for="stamp-on">Which date you know</label><select class="field" id="stamp-on" name="on"><option value="start">Starts on</option><option value="end">Ends on</option></select><label class="sr-only" for="stamp-date">The date</label><input class="field" type="date" id="stamp-date" name="date"><button class="btn sm primary">Start one like this</button></form>`;
  const how = `<p class="none">A copy of ${escapeHtml(key)} and every part under it, as new work: titles, descriptions, labels, owners, and what waits on what. Every date moves with the one you give.${starter ? ' Its space lists it as a starter where people add work.' : ''}</p>`;
  return `<details class="item-quiet" id="stamp"><summary>${ico('layers', 14)}Start one like this</summary>${form}${how}<p class="work-actions">${toggle}</p></details>`;
}

/** Answer an open unknown in place, with the note that says what was found. */
function answerForm(key: string, to: string): string {
  const id = `answer-${key}`;
  return `<details class="item-quiet"><summary>Answer</summary><form class="work-move cs-note" data-api="/api/v1/items/${encodeURIComponent(key)}/move" data-to="${escapeHtml(to)}"><label class="sr-only" for="${escapeHtml(id)}">What the answer is</label><input class="field" id="${escapeHtml(id)}" name="note" maxlength="4000" placeholder="What the answer is" required><button class="btn sm primary">Answer ${escapeHtml(key)}</button></form></details>`;
}

/** A quiet line to name what the plan does not know yet (VAN-0007): it files an unknown in the space's kind, and the item waits on it. */
export function unknownForm(key: string, kind: UnknownKind | undefined): string {
  if (!kind) return '';
  const by = kind.by.length ? `<label class="sr-only" for="work-unknown-by">Answered by</label><select class="field" id="work-unknown-by" name="by"><option value="">Answered by</option>${kind.by.map((b) => `<option>${escapeHtml(b)}</option>`).join('')}</select>` : '';
  const form = `<form class="work-unknown" data-item="${escapeHtml(key)}" data-kind="${escapeHtml(kind.prefix)}"><label class="sr-only" for="work-unknown">What the plan does not know yet</label><input class="field" id="work-unknown" name="title" maxlength="80" placeholder="What the plan does not know yet" required>${by}<button class="btn sm">Add unknown</button></form>`;
  return `<details class="item-quiet" id="unknowns"><summary>${ico('plus', 14)}Add an unknown it waits on</summary>${form}</details>`;
}

/** A frontier row: its key and title as links, and what it says beside. */
function frontierLi(x: FrontierRow, aside: string, act = ''): string {
  const href = `/w/${encodeURIComponent(x.row.workspace)}/work/${encodeURIComponent(x.row.key)}`;
  return `<li>${a(href, x.row.key)} <span class="t">${escapeHtml(x.row.title)}</span>${aside ? ` <span class="m">${escapeHtml(aside)}</span>` : ''}${act}</li>`;
}

/** The Frontier section (VAN-0007): what under the item can be worked now, the one that frees the most first, with an Answer beside each open unknown when `unknown` is the reader's to answer; what waits, and on what; and what is not shaped yet. */
export function frontierSection(f: Frontier | undefined, unknown?: UnknownKind): string {
  if (!f || !(f.now.length || f.waits.length || f.fog.length)) return '';
  const group = (title: string, items: string[]): string => (items.length ? `<div><h3>${title}</h3><ul>${items.join('')}</ul></div>` : '');
  const groups = [
    group('Can be worked now', f.now.map((x) => frontierLi(x, x.frees ? `frees ${x.frees}` : '', unknown?.answer && x.row.key.startsWith(`${unknown.prefix}-`) && x.row.state === unknown.answer.from ? answerForm(x.row.key, unknown.answer.to) : ''))),
    group('Waits', f.waits.map((x) => frontierLi(x, `on ${x.on.join(', ')}`))),
    group('Not shaped yet', f.fog.map((x) => frontierLi(x, x.row.state))),
  ].join('');
  const tail = [f.more ? `${f.more} more; <code>vantage_read ${escapeHtml(f.key)}#frontier</code> reads it whole.` : '', f.hidden ? `${f.hidden} more you may not see.` : ''].filter(Boolean).map((t) => `<p class="none">${t}</p>`).join('');
  return `<section class="item-sec" id="frontier" aria-labelledby="w-frontier"><h2 id="w-frontier">Frontier</h2><div class="item-links">${groups}</div>${tail}</section>`;
}

/** How long each step of a plan took across its copies (VAN-0007): the plan and its parts in order, each with its finished runs. */
export function stepsSection(s: Steps | undefined, href: (key: string) => string): string {
  if (!s || !s.copies) return '';
  const days = (n: number): string => `${n} day${n === 1 ? '' : 's'}`;
  const items = s.rows.map((r) => `<li>${a(href(r.key), r.key)} <span class="t">${escapeHtml(r.title)}</span> <span class="t">${r.cycle ? `${r.runs} run${r.runs === 1 ? '' : 's'}, half within ${days(r.cycle.p50)}, most within ${days(r.cycle.p85)}` : 'no finished run yet'}</span></li>`).join('');
  const hidden = s.hidden ? `<p class="none">${s.hidden} more you may not see.</p>` : '';
  return `<section class="item-sec" id="steps" aria-labelledby="w-steps"><h2 id="w-steps">Each step across ${s.copies} cop${s.copies === 1 ? 'y' : 'ies'}</h2><div class="item-links"><div><ul>${items}</ul></div></div>${hidden}</section>`;
}

const targetHtml = (t: LinkTarget): string => `<li>${t.url ? a(t.url, t.text) : escapeHtml(t.text)}${t.title ? ` <span class="t">${escapeHtml(t.title)}</span>` : ''}</li>`;

/** The Links section: each relation in both directions, every target a link. */
export function linksSection(r: Related): string {
  const groups = r.links.map((g) => `<div><h3>${escapeHtml(g.label)}</h3><ul>${g.targets.map(targetHtml).join('')}</ul></div>`).join('');
  const hidden = r.linksHidden ? `<p class="none">${r.linksHidden} more you may not see.</p>` : '';
  if (!groups && !hidden) return '';
  return `<section class="item-sec" id="links" aria-labelledby="w-links"><h2 id="w-links">Links</h2>${groups ? `<div class="item-links">${groups}</div>` : ''}${hidden}</section>`;
}

/** Which part the forecast ends with, as a sentence for the When section. */
export function setsDateHtml(r: Related): string {
  const last = r.parts.find((x) => x.setsDate);
  return last ? ` ${a(last.url, last.key, last.title)}, ${escapeHtml(last.title.replace(/[.\s]+$/, ''))}, is the last to finish and sets the date.` : '';
}

/** The plan around an item: the roadmap surface over the item and every item below it, with the way back to the item and up to its parent's plan. */
export function planBody(ws: AccessibleWorkspace, wsName: string, kind: string, key: string, title: string, r: Related, look: RoadmapLook): string {
  const self = `/w/${encodeURIComponent(ws.slug)}/work/${encodeURIComponent(key)}`;
  const parent = r.chain[r.chain.length - 1];
  const up = parent ? `<a class="btn ghost sm" href="${escapeHtml(planHref(parent.workspace, parent.key))}">Up to ${escapeHtml(parent.key)}'s plan</a>` : '';
  const head = `<header class="dec-head">${itemCrumbs(ws, wsName, kind, key, r, { url: self, text: 'Plan' })}<span class="ref">${escapeHtml(key)} · plan</span><h1>${escapeHtml(title)}</h1><div class="ws-meta"><a class="btn ghost sm" href="${escapeHtml(self)}">Back to ${escapeHtml(key)}</a>${up}<span>${escapeHtml(key)} and every part below it, at any depth. A card opens its page.</span></div></header>`;
  const mount = roadmapMount(ws, { prefix: '', name: `${key} ${title}` }, look, { query: `under: ${key}`, title: `${key} ${title}` }, undefined, false);
  return `<div class="dec-page">${head}${mount}</div>`;
}
