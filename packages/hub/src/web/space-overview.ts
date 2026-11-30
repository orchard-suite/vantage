/**
 * A space's landing (VAN-5010): what the program is, one bar for its work
 * by state, the work now and next, what it decided lately, then its
 * documents. Each row is the link to its thing; the full lists are the
 * space's other parts in the sidebar.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import type { KindRow } from '../tracking/kinds.ts';
import type { Registry, Decision } from '../decisions/types.ts';
import type { Row } from '../tracking/read.ts';
import { find } from '../tracking/read.ts';
import { listDecisions, recordUrl } from '../decisions/read.ts';
import { escapeHtml } from './html.ts';
import { agentFace, ring } from './marks.ts';
import { itemUrl } from './work-views.ts';
import { plural } from './library.ts';

const CLASSES = ['done', 'in-progress', 'not-started', 'parked'] as const;
const CLASS_WORD: Record<(typeof CLASSES)[number], string> = { done: 'done', 'in-progress': 'in progress', 'not-started': 'not started', parked: 'parked' };

export interface SpaceOverview {
  readonly counts: Readonly<Partial<Record<(typeof CLASSES)[number], number>>>;
  readonly total: number;
  /** The open work in its now horizon, else what is in progress. */
  readonly now: readonly Row[];
  readonly next: readonly Row[];
  readonly decided: readonly Decision[];
  readonly records: number;
}

const LANE = 6;

export async function spaceOverview(ctx: AppContext, p: Principal, kinds: readonly KindRow[], registries: readonly Registry[], records: number): Promise<SpaceOverview> {
  const prefixes = kinds.map((k) => k.prefix);
  const none = { rows: [] as Row[], total: 0 };
  const [counted, nowByHorizon, next, decided] = await Promise.all([
    prefixes.length ? find(ctx, p, { kinds: prefixes, countBy: 'class' }) : Promise.resolve({ ...none, counts: {} }),
    prefixes.length ? find(ctx, p, { kinds: prefixes, labels: { horizon: 'now' }, open: true, limit: LANE }) : Promise.resolve(none),
    prefixes.length ? find(ctx, p, { kinds: prefixes, labels: { horizon: 'next' }, open: true, limit: LANE }) : Promise.resolve(none),
    Promise.all(registries.map((r) => listDecisions(ctx, p, r.prefix, { status: 'accepted' }))),
  ]);
  const now = nowByHorizon.rows.length || !prefixes.length ? nowByHorizon.rows : (await find(ctx, p, { kinds: prefixes, class: 'in-progress', limit: LANE })).rows;
  const latest = decided.flat().sort((a, b) => (b.decidedOn ?? b.updatedOn).localeCompare(a.decidedOn ?? a.updatedOn)).slice(0, LANE);
  return { counts: counted.counts ?? {}, total: counted.total, now, next: next.rows, decided: latest, records };
}

function itemRow(r: Row): string {
  return `<a class="sp-item" href="${escapeHtml(itemUrl(r.workspace, r.key))}">${ring(r.class)}<span class="sp-t">${escapeHtml(r.title)}</span><span class="sp-m"><span class="ib-key">${escapeHtml(r.key)}</span>${r.run ? agentFace(r.run, true) : ''}</span></a>`;
}

function recordRow(d: Decision): string {
  return `<a class="sp-item" href="${escapeHtml(recordUrl(d.workspace, d.ref))}"><span class="ring done" aria-hidden="true"></span><span class="sp-t">${escapeHtml(d.title)}</span><span class="sp-m"><span class="ib-key">${escapeHtml(d.ref)}</span><span>${escapeHtml(d.decidedOn ?? d.updatedOn)}</span></span></a>`;
}

function lane(title: string, rows: readonly string[], more: string): string {
  return `<section class="sp-lane" aria-label="${escapeHtml(title)}"><h2>${escapeHtml(title)}<span>${rows.length}</span></h2>${rows.length ? rows.join('') : `<p class="sp-none">${more}</p>`}</section>`;
}

/** The health bar: the space's items by state, each part as wide as its count. */
function health(o: SpaceOverview): string {
  if (!o.total) return '';
  const parts = CLASSES.filter((c) => o.counts[c]);
  const bar = parts.map((c) => `<i class="${c}" style="flex:${o.counts[c]}"></i>`).join('');
  const key = parts.map((c) => `<span>${ring(c)}${o.counts[c]} ${CLASS_WORD[c]}</span>`).join('');
  return `<div class="sp-health"><div class="sp-bar" role="img" aria-label="${escapeHtml(parts.map((c) => `${o.counts[c]} ${CLASS_WORD[c]}`).join(', '))}">${bar}</div><div class="sp-key">${key}<span class="sp-total">${plural(o.total, 'item')}${o.records ? ` · ${plural(o.records, 'record')}` : ''}</span></div></div>`;
}

/** The landing's body: the head the page gives, the bar, the lanes, then the documents. */
export function overviewHtml(ws: AccessibleWorkspace, o: SpaceOverview, head: string, documents: string): string {
  const slug = encodeURIComponent(ws.slug);
  const lanes = o.total || o.decided.length
    ? `<div class="sp-lanes">${lane('Now', o.now.map(itemRow), 'Nothing is in progress.')}${lane('Next', o.next.map(itemRow), 'Nothing is planned next.')}${lane('Recently decided', o.decided.map(recordRow), 'No accepted records yet.')}</div>`
    : '';
  return `<div class="space">${head}${health(o)}${lanes}<section class="sp-docs" aria-labelledby="sp-docs"><div class="lib-head"><h2 id="sp-docs">Documents</h2><a class="link" href="/w/${slug}?tab=documents">All documents</a></div>${documents}</section></div>`;
}
