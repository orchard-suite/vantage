/**
 * The Analytics tab (VAN-3081): the answer `analytics/<zoom>` gives, drawn.
 * One picker steps between zooms (the workspace or program it opened on,
 * every workspace the reader belongs to, and the estate for org admins
 * and org readers),
 * one switch between everyone's facts and the reader's own, and the week
 * steps back and forth. Tiles, items shipped a day by workspace, claim to
 * shipped by size, and the breakdowns, every count over what the reader may
 * open. Commits on default branches show as context (VAN-3098); a person's
 * own count only beside their other numbers by person (VAN-3094). A workspace draws it on its Analytics tab, any zoom at /analytics/<zoom>.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { dayText } from '../day.ts';
import { escapeHtml } from './html.ts';
import { tookText } from '../tracking/runs-text.ts';
import { TABLES } from '../analytics/tables.ts';
import { readsEstate } from '../authz.ts';
import { analyticsOf, lensOf, lensPart, zoomOf, type AnalyticsAnswer, type Lens, type Part, type Row } from '../analytics/read.ts';
import { weeksText, type Load } from '../people/load.ts';
import { reachNote } from '../analytics/text.ts';
import { utilizationOf, windowOf, type TimeAnswer } from '../time/utilization.ts';
import { useText } from '../time/utilization-text.ts';

/** The address of this view at a zoom and a lens part. */
export type AnalyticsHref = (zoom: string, part: string) => string;

/** Where /analytics/<zoom> draws, and a workspace's tab draws its own zoom. */
export const analyticsHref = (tab?: { readonly zoom: string; readonly base: string }): AnalyticsHref => (zoom, part) => (tab && zoom === tab.zoom ? `${tab.base}${tab.base.includes('?') ? '&' : '?'}p=${encodeURIComponent(part)}` : `/analytics/${encodeURIComponent(zoom)}?p=${encodeURIComponent(part)}`);

export interface AnalyticsView {
  readonly answer: AnalyticsAnswer;
  /** The zoom the reader came from: a workspace or a scope; absent at ~ and estate. */
  readonly home?: { readonly id: string; readonly name: string };
  readonly estate: boolean;
  /** The week's hours from the time system, when one is connected (VAN-3097). */
  readonly time?: TimeAnswer;
}

/** A zoom's answer for a lens part, and the zooms its picker offers. */
export async function analyticsView(ctx: AppContext, p: Principal, id: string, part: string | undefined): Promise<AnalyticsView> {
  const zoom = await zoomOf(ctx, p, id);
  const answer = await analyticsOf(ctx, p, zoom, lensOf(part));
  const time = await utilizationOf(ctx, p, zoom, windowOf(`week:${answer.lens.week}`));
  return { answer, ...(time.sources.length ? { time } : {}), ...(zoom.kind === 'workspace' || zoom.kind === 'scope' ? { home: { id: zoom.id, name: zoom.name } } : {}), estate: readsEstate(p) };
}

const DAY_MS = 86_400_000;
const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const took = (ms: number | null): string => (ms === null ? 'none' : tookText(ms));
const seg = (label: string, links: readonly { text: string; href: string; on: boolean }[]): string => `<span class="seg" role="group" aria-label="${escapeHtml(label)}">${links.map((l) => `<a href="${escapeHtml(l.href)}"${l.on ? ' aria-current="page"' : ''}>${escapeHtml(l.text)}</a>`).join('')}</span>`;

function bar(v: AnalyticsView, href: AnalyticsHref): string {
  const a = v.answer;
  const l = a.lens;
  const at = (zoom: string, over: Partial<Pick<Lens, 'week' | 'mine'>> = {}): string => href(zoom, lensPart(l, { ...over, part: null }));
  const zooms = [...(v.home ? [{ text: v.home.name, href: at(v.home.id), on: a.zoom.id === v.home.id }] : []), { text: 'My workspaces', href: at('~'), on: a.zoom.id === '~' }, ...(v.estate ? [{ text: 'Estate', href: at('estate'), on: a.zoom.id === 'estate' }] : [])];
  const whose = [
    { text: 'Everyone', href: at(a.zoom.id, { mine: false }), on: !l.mine },
    { text: 'Mine', href: at(a.zoom.id, { mine: true }), on: l.mine },
  ];
  return `<div class="runs-bar">${seg('Zoom', zooms)}${seg('Whose', whose)}<span class="sp"></span><a class="btn" href="${escapeHtml(at(a.zoom.id, { week: addDays(l.week, -7) }))}">‹ Earlier</a><span class="when">Week of ${escapeHtml(dayText(l.week))}</span><a class="btn" href="${escapeHtml(at(a.zoom.id, { week: addDays(l.week, 7) }))}">Later ›</a></div>`;
}

function tiles(a: AnalyticsAnswer): string {
  const t = a.totals;
  const diff = t.shipped - a.before.shipped;
  const tile = (n: string, what: string, extra = ''): string => `<div><b>${escapeHtml(n)}</b><span>${escapeHtml(what)}</span>${extra}</div>`;
  return `<div class="an-tiles">${tile(String(t.runs), 'runs')}${tile(String(t.shipped), 'items shipped', diff ? `<em class="${diff > 0 ? 'up' : 'down'}">${diff > 0 ? '+' : ''}${diff} on the week before</em>` : '')}${tile(took(t.ship50), 'median claim to shipped')}${tile(String(t.releases), 'releases')}${tile(String(t.cameBack), 'came back')}${tile(took(t.wait50), `median wait, ${t.asks + t.approvals} asks and approvals`)}${tile(String(t.commits), 'commits on default branches')}</div>`;
}

/** Items shipped a day, stacked by workspace: the three that shipped most, and the rest together. */
function shippedChart(a: AnalyticsAnswer): string {
  const per = new Map<string, number>();
  for (const s of a.shippedByDay) per.set(s.workspace, (per.get(s.workspace) ?? 0) + s.n);
  const top = [...per].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([w]) => w);
  const series = (w: string): string => (top.includes(w) ? w : 'Other');
  const names = [...top, ...(per.size > top.length ? ['Other'] : [])];
  const days = a.days.map((day) => {
    const parts = new Map<string, number>();
    for (const s of a.shippedByDay.filter((x) => x.day === day)) parts.set(series(s.workspace), (parts.get(series(s.workspace)) ?? 0) + s.n);
    return { day, parts };
  });
  const most = Math.max(1, ...days.map((d) => [...d.parts.values()].reduce((x, y) => x + y, 0)));
  const cols = days
    .map((d) => {
      const n = [...d.parts.values()].reduce((x, y) => x + y, 0);
      const stack = names.map((w, i) => (d.parts.get(w) ? `<i class="c${i + 1}" style="height:${((d.parts.get(w)! / most) * 100).toFixed(1)}%" title="${escapeHtml(`${w}: ${d.parts.get(w)}`)}"></i>` : '')).join('');
      return `<div title="${escapeHtml(`${dayText(d.day)}: ${n} shipped`)}">${stack}</div>`;
    })
    .join('');
  const labels = days.map((d) => `<span>${escapeHtml(new Date(`${d.day}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }))}</span>`).join('');
  const legend = names.length ? `<p class="an-legend">${names.map((w, i) => `<i class="c${i + 1}"></i>${escapeHtml(w)}`).join('')}</p>` : '<p class="runs-empty">Nothing shipped this week.</p>';
  return `<section class="runs-box"><h2>Items shipped a day, by workspace</h2><div class="an-cols" role="img" aria-label="Items shipped each day of the week">${cols}</div><div class="an-days">${labels}</div>${legend}</section>`;
}

function sizeChart(a: AnalyticsAnswer): string {
  // Each kind's sizes under its own name, in its own order: a size means what its kind says.
  const most = Math.max(1, ...a.bySize.flatMap((k) => k.sizes.map((s) => s.p50 ?? 0)));
  const bar = (s: AnalyticsAnswer['bySize'][number]['sizes'][number]): string => `<div class="an-hb" title="${escapeHtml(`${s.n} shipped`)}"><span>${escapeHtml(s.size)}</span><div class="t"><i style="width:${(((s.p50 ?? 0) / most) * 100).toFixed(1)}%"></i></div><span>${escapeHtml(took(s.p50))}</span></div>`;
  const kinds = a.bySize.map((k) => `<h3 class="run-sec">${escapeHtml(`${k.prefix} ${k.name}`)}</h3>${k.sizes.map(bar).join('')}`).join('');
  return `<section class="runs-box"><h2>Median claim to shipped, by size</h2>${kinds || '<p class="runs-empty">Nothing shipped this week.</p>'}</section>`;
}

function table(title: string, rows: readonly Row[], all: number, more: string | undefined, machine: boolean, note?: string): string {
  const head = `<tr><th>${escapeHtml(title)}</th>${machine ? '<th class="hide-s">Machine</th>' : ''}<th class="n">Runs</th><th class="n">Shipped</th><th class="n hide-s">Median</th><th class="n">Came back</th><th class="n hide-s">Waited</th>${machine ? '' : '<th class="n hide-s">Commits</th>'}</tr>`;
  const body = rows.map((r) => `<tr><td>${escapeHtml(r.name)}</td>${machine ? `<td class="hide-s">${escapeHtml(r.machine ?? '')}</td>` : ''}<td class="n">${r.runs}</td><td class="n">${r.shipped}</td><td class="n hide-s">${escapeHtml(took(r.ship50))}</td><td class="n">${r.cameBack}</td><td class="n hide-s">${escapeHtml(r.asks + r.approvals ? took(r.waited) : 'none')}</td>${machine ? '' : `<td class="n hide-s">${r.commits}</td>`}</tr>`).join('');
  const rest = all > rows.length && more ? `<p class="runs-note"><a href="${escapeHtml(more)}">All ${all}</a></p>` : '';
  return `<section class="runs-box"><h2>By ${escapeHtml(title.toLowerCase())}</h2>${note ? `<p class="runs-note">${escapeHtml(note)}</p>` : ''}${rows.length ? `<table class="run-items an-table"><thead>${head}</thead><tbody>${body}</tbody></table>` : '<p class="runs-empty">None this week.</p>'}${rest}</section>`;
}

/** Who owns open work in the zoom, the heaviest first: open now, not this week's. */
function loadTable(rows: readonly Load[], all: number, more: string | undefined, note: string | undefined): string {
  const head = '<tr><th>Person</th><th class="n">Open</th><th class="n hide-s">Mirrored</th><th class="n">A week</th><th class="n">Weeks of work</th></tr>';
  const body = rows.map((l) => `<tr${l.over ? ' class="an-over"' : ''}><td>${escapeHtml(l.name)}</td><td class="n">${l.open}</td><td class="n hide-s">${l.mirrored}</td><td class="n">${Math.round(l.perWeek * 10) / 10}</td><td class="n">${escapeHtml(weeksText(l))}</td></tr>`).join('');
  const rest = all > rows.length && more ? `<p class="runs-note"><a href="${escapeHtml(more)}">All ${all}</a></p>` : '';
  return `<section class="runs-box"><h2>Load</h2><p class="runs-note">Open work items each person owns here now, mirrored ones too, against the pace they finished items at. Marked: more than eight open and more than eight weeks of work.</p>${note ? `<p class="runs-note">${escapeHtml(note)}</p>` : ''}${rows.length ? `<table class="run-items an-table"><thead>${head}</thead><tbody>${body}</tbody></table>` : '<p class="runs-empty">Nobody owns open work here.</p>'}${rest}</section>`;
}

/** The week's hours over capacity, by program and by person (VAN-3097); numbers by person only as the reader may see them. */
function timeSection(t: TimeAnswer, zoom: string): string {
  const pct = (u: number | null): string => (u === null ? '' : `${Math.round(u * 100)}%`);
  const rows = (xs: readonly { name: string; hours: number; capacity: number; utilization: number | null }[]): string => xs.map((x) => `<tr><td>${escapeHtml(x.name)}</td><td class="n">${x.hours}</td><td class="n hide-s">${x.capacity}</td><td class="n">${pct(x.utilization)}</td></tr>`).join('');
  const table = (title: string, xs: Parameters<typeof rows>[0], note?: string): string => `<section class="runs-box"><h2>${escapeHtml(title)}</h2>${note ? `<p class="runs-note">${escapeHtml(note)}</p>` : ''}${xs.length ? `<table class="run-items an-table"><thead><tr><th>${escapeHtml(title.slice(3))}</th><th class="n">Hours</th><th class="n hide-s">Capacity</th><th class="n">Used</th></tr></thead><tbody>${rows(xs)}</tbody></table>` : '<p class="runs-empty">No hours this week.</p>'}</section>`;
  const note = reachNote(t);
  return `<section class="runs-box"><h2>Utilization</h2><p class="runs-note">Hours charged in the time system this week: ${escapeHtml(useText(t.totals))}, beside ${t.shipped} item${t.shipped === 1 ? '' : 's'} shipped. An agent reads the month at <code>utilization/${escapeHtml(zoom)}</code>.</p></section><div class="an-grid">${table('By program', t.programs)}${table('By person', t.people, note)}</div>`;
}

/** The whole tab. */
export function analyticsHtml(v: AnalyticsView, href: AnalyticsHref): string {
  const a = v.answer;
  const more = (b: Part): string | undefined => (a.lens.part === b ? undefined : href(a.zoom.id, lensPart(a.lens, { part: b })));
  const note = reachNote(a);
  const scope = `${a.zoom.name}, ${a.lens.mine ? 'your own runs and agents' : 'everyone'}, ${a.zoom.workspaces.length} workspace${a.zoom.workspaces.length === 1 ? '' : 's'} you may open`;
  return `${bar(v, href)}<section class="runs-box"><h2>${escapeHtml(scope)}</h2>${tiles(a)}</section><div class="an-grid">${shippedChart(a)}${sizeChart(a)}</div><div class="an-grid">${table('Agent', a.agents, a.sizes.agents, more('agents'), true)}${table('Person', a.people, a.sizes.people, more('people'), false, note)}</div><div class="an-grid">${table('Scope', a.scopes, a.sizes.scopes, more('scopes'), false)}${table('Workspace', a.workspaces, a.sizes.workspaces, more('workspaces'), false)}</div>${loadTable(a.load, a.sizes.load, more('load'), note)}${v.time ? timeSection(v.time, a.zoom.id) : ''}<section class="runs-box"><h2>Reports stay in Orrery</h2><p class="runs-note">The same facts leave as tables for the estate's Orrery datasets: ${TABLES.map((x) => `<code>${escapeHtml(x.id)}</code>`).join(', ')}. Saved reports, schedules, and sending are Orrery's.</p></section>`;
}
