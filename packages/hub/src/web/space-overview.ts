/**
 * A space's landing (VAN-5010): what the program is, one line for its work
 * by state with a strip that jumps to each group, then what it decided
 * lately, what moves now and next, and what shipped, each as typed rows. A
 * rail beside them holds its documents and what the space is about. Each
 * row is the link to its thing; the full lists are the space's other parts
 * in the sidebar.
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
import { agentFace, face, ring, seal } from './marks.ts';
import { itemUrl } from './work-views.ts';
import { plural } from './library.ts';
import { calendarDay, dayOf } from '../day.ts';
import { ico } from './icons.ts';
import type { HomeDocument } from './home-data.ts';
import type { DocumentForm } from '../documents/form.ts';

const CLASSES = ['done', 'in-progress', 'not-started', 'parked'] as const;

export interface SpaceOverview {
  readonly counts: Readonly<Partial<Record<(typeof CLASSES)[number], number>>>;
  readonly total: number;
  /** The open work in its now horizon, else what is in progress. */
  readonly now: readonly Row[];
  readonly next: readonly Row[];
  /** How many open items sit in each horizon; the lists show the first few. */
  readonly nowTotal: number;
  readonly nextTotal: number;
  /** What shipped lately, newest first. */
  readonly shipped: readonly Row[];
  /** Records accepted in the last two weeks, newest first, and how many there are. */
  readonly decided: readonly Decision[];
  readonly decidedTotal: number;
  readonly records: number;
}

const LANE = 6;
/** How far back Decided lately looks. */
const DECIDED_DAYS = 14;

export async function spaceOverview(ctx: AppContext, p: Principal, kinds: readonly KindRow[], registries: readonly Registry[], records: number): Promise<SpaceOverview> {
  const prefixes = kinds.map((k) => k.prefix);
  const none = { rows: [] as Row[], total: 0 };
  const [counted, nowByHorizon, next, shipped, decided] = await Promise.all([
    prefixes.length ? find(ctx, p, { kinds: prefixes, countBy: 'class' }) : Promise.resolve({ ...none, counts: {} }),
    prefixes.length ? find(ctx, p, { kinds: prefixes, labels: { horizon: 'now' }, open: true, limit: LANE }) : Promise.resolve(none),
    prefixes.length ? find(ctx, p, { kinds: prefixes, labels: { horizon: 'next' }, open: true, limit: LANE }) : Promise.resolve(none),
    prefixes.length ? find(ctx, p, { kinds: prefixes, class: 'done', sort: { by: 'updated', desc: false }, limit: LANE }) : Promise.resolve(none),
    Promise.all(registries.map((r) => listDecisions(ctx, p, r.prefix, { status: 'accepted' }))),
  ]);
  const now = nowByHorizon.rows.length || !prefixes.length ? nowByHorizon : await find(ctx, p, { kinds: prefixes, class: 'in-progress', limit: LANE });
  const since = dayOf(Date.now() - DECIDED_DAYS * 86_400_000);
  const recent = decided.flat().filter((d) => (d.decidedOn ?? d.updatedOn) >= since).sort((a, b) => (b.decidedOn ?? b.updatedOn).localeCompare(a.decidedOn ?? a.updatedOn));
  const latest = recent.slice(0, LANE);
  return { counts: counted.counts ?? {}, total: counted.total, now: now.rows, nowTotal: now.total, next: next.rows, nextTotal: next.total, shipped: shipped.rows, decided: latest, decidedTotal: recent.length, records };
}

function itemRow(r: Row, me: readonly string[] = []): string {
  const size = typeof r.labels['size'] === 'string' ? `<span class="sp-size">${escapeHtml(r.labels['size'])}</span>` : '';
  return `<a class="sp-row" href="${escapeHtml(itemUrl(r.workspace, r.key))}">${ring(r.class)}<span class="ib-key">${escapeHtml(r.key)}</span><span class="sp-t">${escapeHtml(r.title)}</span><span class="sp-m">${size}${r.run ? agentFace(r.run, true) : r.owner && !me.includes(r.owner) ? face(r.owner) : ''}</span></a>`;
}

function recordRow(d: Decision): string {
  const on = d.decidedOn ?? d.updatedOn;
  return `<a class="sp-row" href="${escapeHtml(recordUrl(d.workspace, d.ref))}">${seal(d.status)}<span class="ib-key">${escapeHtml(d.ref)}</span><span class="sp-t">${escapeHtml(d.title)}</span><span class="sp-m"><time datetime="${escapeHtml(on)}">${escapeHtml(calendarDay(on))}</time></span></a>`;
}

interface Group {
  readonly id: string;
  readonly title: string;
  readonly mark: string;
  readonly rows: readonly string[];
  readonly count: number;
  readonly none: string;
  readonly more?: string;
  /** What the link to the whole list says; "All <count>" when unset. */
  readonly moreText?: string;
}

function group(g: Group): string {
  const more = g.more && (g.moreText || g.count > g.rows.length) ? `<a class="sp-more" href="${escapeHtml(g.more)}">${escapeHtml(g.moreText ?? `All ${g.count}`)}</a>` : '';
  return `<section class="sp-group" id="${g.id}" aria-labelledby="${g.id}-h"><h2 id="${g.id}-h">${g.mark}${escapeHtml(g.title)}<span>${g.count}</span>${more}</h2>${g.rows.length ? g.rows.join('') : `<p class="sp-none">${g.none}</p>`}</section>`;
}

/** The pulse: two lines a person reads, one for the work and one for the records, each with links that jump to its groups, over a bar of what has shipped. */
function pulse(o: SpaceOverview): string {
  const jump = (id: string, text: string): string => `<a href="#${id}">${escapeHtml(text)}</a>`;
  const done = o.counts.done ?? 0;
  // Every item is counted once: shipped, now, next, parked, or in no horizon yet, so the line adds up to the total.
  const unplaced = Math.max(0, o.total - done - o.nowTotal - o.nextTotal - (o.counts.parked ?? 0));
  const work = o.total
    ? `<p class="sp-say">${ring('done')}<b>${done} of ${plural(o.total, 'item')}</b> shipped<span class="sp-links">${jump('sp-now', `${o.nowTotal} now`)}${jump('sp-next', `${o.nextTotal} next`)}${o.counts.parked ? `<a href="?tab=work">${o.counts.parked} parked</a>` : ''}${unplaced ? `<a href="?tab=work">${unplaced} in no horizon</a>` : ''}</span></p><div class="sp-bar" role="img" aria-label="${done} of ${o.total} shipped"><i style="flex:${done}"></i><i style="flex:${o.total - done}"></i></div>`
    : '';
  const records = o.records ? `<p class="sp-say">${seal('accepted')}<b>${o.decidedTotal}</b> decided in the last ${DECIDED_DAYS} days<span class="sp-links">${jump('sp-decided', 'Decided lately')}<a href="?tab=decisions">All ${plural(o.records, 'record')}</a></span></p>` : '';
  return work || records ? `<div class="sp-pulse">${work}${records}</div>` : '';
}

const FORM_ICON: Record<DocumentForm, 'diagram' | 'book' | 'play' | 'road' | 'gear'> = { diagram: 'diagram', pages: 'book', deck: 'play', roadmap: 'road', kind: 'road', style: 'gear' };
const FORM_WORD: Record<DocumentForm, string> = { diagram: 'Diagram', pages: 'Pages', deck: 'Deck', roadmap: 'Roadmap', kind: 'Kind', style: 'Style' };

/** The rail: the space's newest documents as one line each, then what the space is about. */
function rail(slug: string, docs: readonly HomeDocument[], about: string): string {
  const rows = docs.slice(0, 8).map((d) => `<a class="rl-row" href="/w/${slug}/${encodeURIComponent(d.slug)}"><span class="rl-ico">${ico(FORM_ICON[d.form], 14)}</span><span class="rl-t"><b>${escapeHtml(d.name)}</b><span>${FORM_WORD[d.form]}${d.views > 1 ? ` · ${d.views} views` : ''}</span></span></a>`).join('');
  const list = `<section class="rl-sec" aria-labelledby="sp-docs"><h2 id="sp-docs">Documents<span>${docs.length}</span>${docs.length ? `<a class="sp-more" href="/w/${slug}?tab=documents">All</a>` : ''}</h2>${rows || '<p class="rl-none">No documents yet. An agent saves one over MCP, or start one with New diagram.</p>'}</section>`;
  return `<aside class="sp-rail" aria-label="About this space">${list}${about ? `<section class="rl-sec sp-about" aria-label="About">${about}</section>` : ''}</aside>`;
}

/** The landing's body: the head the page gives, the pulse, the groups, and the rail. */
/** `me` names the reader, whose own face a row leaves out: it tells them nothing. */
export function overviewHtml(ws: AccessibleWorkspace, o: SpaceOverview, head: string, docs: readonly HomeDocument[], about: string, me: readonly string[] = []): string {
  const row = (r: Row): string => itemRow(r, me);
  const slug = encodeURIComponent(ws.slug);
  const work = `/w/${slug}?tab=work`;
  const decided: Group = { id: 'sp-decided', title: 'Decided lately', mark: seal('accepted'), rows: o.decided.map(recordRow), count: o.decidedTotal, none: `Nothing accepted in the last ${DECIDED_DAYS} days.`, more: `/w/${slug}?tab=decisions`, moreText: `All ${o.records} records` };
  const groups: Group[] = o.total
    ? [
        { id: 'sp-now', title: 'Now', mark: ring('in-progress'), rows: [...o.now].sort((a, b) => Number(b.class === 'in-progress') - Number(a.class === 'in-progress')).map(row), count: o.nowTotal, none: 'Nothing is in progress.', more: work },
        { id: 'sp-next', title: 'Next', mark: ring('not-started'), rows: o.next.map(row), count: o.nextTotal, none: 'Nothing is planned next.', more: work },
        decided,
        { id: 'sp-shipped', title: 'Shipped', mark: ring('done'), rows: o.shipped.map(row), count: o.counts.done ?? 0, none: 'Nothing has shipped yet.', more: work },
      ]
    : [decided];
  const shown = groups.filter((g) => g.rows.length || g.id !== 'sp-decided' || o.records);
  return `<div class="space">${head}${pulse(o)}<div class="sp-body"><div class="sp-main">${shown.map(group).join('')}</div>${rail(slug, docs, about)}</div></div>`;
}
