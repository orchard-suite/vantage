/**
 * An item's place among the others (VAN-5011): the parent chain in the
 * breadcrumb, the space's unknown kind as the item page offers it, and its
 * plan, the roadmap surface over `under: <key>`.
 */
import type { AccessibleWorkspace } from '../authz.ts';
import type { Related } from '../tracking/related.ts';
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

/** The space's unknown kind, as the item page offers it: its prefix and how one may be answered. */
export interface UnknownKind {
  readonly prefix: string;
  readonly by: readonly string[];
  /** Its answer move, from where an open unknown stands to where an answer takes it. */
  readonly answer?: { readonly from: string; readonly to: string } | undefined;
}

/** What Plan this hands the owner's agents with an outcome (VAN-0007): the roadmap skill's chart mode, which builds nothing. */
export const CHART_NOTE = 'Plan this: chart it with the roadmap skill in chart mode. Name the destination, file each unknown you can state now and link what waits on what, and write the rest into the body as not yet known. Build nothing.';

/** The plan around an item: the roadmap surface over the item and every item below it, with the way back to the item and up to its parent's plan. */
export function planBody(ws: AccessibleWorkspace, wsName: string, kind: string, key: string, title: string, r: Related, look: RoadmapLook): string {
  const self = `/w/${encodeURIComponent(ws.slug)}/work/${encodeURIComponent(key)}`;
  const parent = r.chain[r.chain.length - 1];
  const up = parent ? `<a class="btn ghost sm" href="${escapeHtml(planHref(parent.workspace, parent.key))}">Up to ${escapeHtml(parent.key)}'s plan</a>` : '';
  const head = `<header class="dec-head">${itemCrumbs(ws, wsName, kind, key, r, { url: self, text: 'Plan' })}<span class="ref">${escapeHtml(key)} · plan</span><h1>${escapeHtml(title)}</h1><div class="ws-meta"><a class="btn ghost sm" href="${escapeHtml(self)}">Back to ${escapeHtml(key)}</a>${up}<span>${escapeHtml(key)} and every part below it, at any depth. A card opens its page.</span></div></header>`;
  const mount = roadmapMount(ws, { prefix: '', name: `${key} ${title}` }, look, { query: `under: ${key}`, title: `${key} ${title}` }, undefined, false);
  return `<div class="dec-page">${head}${mount}</div>`;
}
