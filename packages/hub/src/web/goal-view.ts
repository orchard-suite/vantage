/**
 * A goal on the hub's pages (VAN-3085): on its own page, its progress,
 * its measure chart, a field to measure it, its children by weight, and
 * what works toward it; and a workspace's goals for one year, nested
 * under their parents. Every change is the same verb the API and the
 * agents call.
 */
import type { GoalView } from '../tracking/goal.ts';
import type { GoalRow, GoalsView } from '../tracking/goals-view.ts';
import { valueText, weightsText } from '../tracking/goal.ts';
import { escapeHtml } from './html.ts';
import { itemUrl } from './work-page.ts';

/** One measure as the chart draws it. */
export interface Reading {
  readonly at: string;
  readonly value: number;
}

const pct = (x: number): string => `${Math.round(x * 100)}%`;

/** The goals a goal is part of, each with its share of that parent when its link names one (VAN-3104). */
const parentsText = (ps: GoalView['parents']): string => ps.map((x) => `${x.key}${x.share !== undefined ? ` (${x.share}%)` : ''}`).join(', ');

const BASIS: Record<GoalView['basis'], string> = { measure: 'by its measure', children: 'by its children, rolled up by weight', toward: 'by the work toward it', none: 'nothing measures it yet' };

/** A bar of progress, 0 to 1, with its words; none while nothing measures it. */
export function progressBar(progress: number | undefined, label: string): string {
  if (progress === undefined) return '<span class="gl-none">Not measured yet</span>';
  return `<span class="gl-bar"><progress max="100" value="${Math.round(progress * 100)}" aria-label="${escapeHtml(label)}: ${pct(progress)}"></progress><b>${pct(progress)}</b></span>`;
}

const CHART_W = 560;
const CHART_H = 160;
const PAD = 28;

/**
 * The measure over time, oldest left, as steps: a value holds until the
 * next measure. The baseline and the target are lines across it, each
 * named, so the chart reads without a legend.
 */
export function measureChart(readings: readonly Reading[], g: GoalView['measure']): string {
  if (!readings.length) return '<p class="gl-none">No measure yet.</p>';
  const ordered = [...readings].sort((a, b) => a.at.localeCompare(b.at));
  const values = [...ordered.map((r) => r.value), ...(g.baseline !== undefined ? [g.baseline] : []), ...(g.target !== undefined ? [g.target] : [])];
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo || 1;
  const t0 = Date.parse(ordered[0]!.at);
  const t1 = Math.max(Date.parse(ordered[ordered.length - 1]!.at), t0 + 1);
  const x = (at: string): number => PAD + ((Date.parse(at) - t0) / (t1 - t0)) * (CHART_W - 2 * PAD);
  const y = (v: number): number => CHART_H - PAD - ((v - lo) / span) * (CHART_H - 2 * PAD);
  let d = `M${x(ordered[0]!.at).toFixed(1)},${y(ordered[0]!.value).toFixed(1)}`;
  for (const r of ordered.slice(1)) d += ` H${x(r.at).toFixed(1)} V${y(r.value).toFixed(1)}`;
  d += ` H${(CHART_W - PAD).toFixed(1)}`;
  const line = (v: number | undefined, name: string, cls: string): string => (v === undefined ? '' : `<line class="${cls}" x1="${PAD}" x2="${CHART_W - PAD}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text class="gl-tick" x="${CHART_W - PAD}" y="${(y(v) - 4).toFixed(1)}" text-anchor="end">${escapeHtml(name)} ${escapeHtml(valueText(v, g.unit))}</text>`);
  const dots = ordered.map((r) => `<circle class="gl-dot" cx="${x(r.at).toFixed(1)}" cy="${y(r.value).toFixed(1)}" r="3"><title>${escapeHtml(`${r.at.slice(0, 10)}: ${valueText(r.value, g.unit)}`)}</title></circle>`).join('');
  const first = ordered[0]!.at.slice(0, 10);
  const last = ordered[ordered.length - 1]!.at.slice(0, 10);
  const words = `${ordered.length} measure${ordered.length === 1 ? '' : 's'} from ${first} to ${last}, now ${valueText(ordered[ordered.length - 1]!.value, g.unit)}`;
  return `<svg class="gl-chart" viewBox="0 0 ${CHART_W} ${CHART_H}" role="img" aria-label="${escapeHtml(words)}">${line(g.baseline, 'Baseline', 'gl-base')}${line(g.target, 'Target', 'gl-target')}<path class="gl-line" d="${d}"/>${dots}<text class="gl-tick" x="${PAD}" y="${CHART_H - 8}">${escapeHtml(first)}</text>${last !== first ? `<text class="gl-tick" x="${CHART_W - PAD}" y="${CHART_H - 8}" text-anchor="end">${escapeHtml(last)}</text>` : ''}</svg>`;
}

/** A goal's section on its page. */
export function goalSection(key: string, g: GoalView, readings: readonly Reading[], author: boolean, workspace: string): string {
  const m = g.measure;
  const tile = (label: string, v: number | undefined): string => `<div><small>${label}</small><strong>${v === undefined ? '<span class="gl-none">Not set</span>' : escapeHtml(valueText(v, m.unit))}</strong></div>`;
  const head = `<div class="gl-head">${progressBar(g.progress, `${key} progress`)}<span class="gl-basis">${escapeHtml(BASIS[g.basis])}</span></div>`;
  const tiles = m.target !== undefined || m.current !== undefined ? `<div class="gl-tiles">${tile('Baseline', m.baseline)}${tile('Now', m.current)}${tile('Target', m.target)}</div>` : '';
  const api = `/api/v1/items/${encodeURIComponent(key)}`;
  const form = author && m.how === 'manual' ? `<form class="work-measure gl-form" data-api="${escapeHtml(api)}/measure"><label class="sr-only" for="gl-value">Value now</label><input class="field" id="gl-value" name="value" type="number" step="any" required placeholder="Value now${m.unit ? ` (${escapeHtml(m.unit)})` : ''}"><label class="sr-only" for="gl-note">Why it moved</label><input class="field" id="gl-note" name="note" maxlength="4000" placeholder="Why it moved"><button class="btn sm">Measure</button></form>` : '';
  const source = m.how === 'source' ? `<p class="gl-src">Read from <code>${escapeHtml(m.reads ?? 'no source named')}</code> after each run of its connector.</p>` : '';
  const weights = g.weights ? `<p class="gl-warn" role="note">Weights: ${escapeHtml(g.weights)}.</p>` : '';
  const children = g.children.total
    ? `<h3>Children${g.children.rolled !== undefined ? `, ${pct(g.children.rolled)} by weight` : ''}</h3><ul class="gl-kids">${g.children.rows.map((c) => `<li><a class="k" href="${escapeHtml(itemUrl(c.workspace, c.key))}">${escapeHtml(c.key)}</a><span class="t">${escapeHtml(c.title)}</span><span class="m">${c.weight !== undefined ? `${c.weight}%` : 'No weight'}</span>${progressBar(c.progress, c.key)}</li>`).join('')}</ul>${g.children.hidden ? `<p class="gl-none">${g.children.hidden} more you may not see.</p>` : ''}`
    : '';
  const toward = g.toward.total ? `<h3>Toward it</h3><p class="gl-toward">${g.toward.total} ${g.toward.total === 1 ? 'item links' : 'items link'} toward it; ${g.toward.done} done. <a href="#links">See them</a></p>` : '';
  const up = g.parents.length ? `<p class="gl-up">Part of ${g.parents.map((x) => `<a class="link" href="${escapeHtml(itemUrl(x.workspace, x.key))}">${escapeHtml(x.key)}</a> ${escapeHtml(x.title)}${x.share !== undefined ? ` <span class="gl-basis">${x.share}% of it</span>` : ''}`).join('; ')}</p>` : '';
  const year = g.period ? g.period.end.slice(0, 4) : undefined;
  const all = year ? `<a class="gl-all" href="/w/${encodeURIComponent(workspace)}/goals?year=${year}">All goals for ${year}</a>` : '';
  return `<section class="item-sec gl" id="goal" aria-labelledby="w-goal"><h2 id="w-goal">Goal</h2>${head}${up}${all ? `<p>${all}</p>` : ''}${tiles}${measureChart(readings, m)}${form}${source}${weights}${children}${toward}</section>`;
}

function goalRowHtml(r: GoalRow, workspace: string, depth: number): string {
  // The weights a row answers for are its children's; its own sit with its siblings, said once above them.
  const kidsWarn = r.goal.children.total ? weightsText(r.goal.children.rows.map((c) => c.weight), `the weights of the goals under ${r.key}`) : undefined;
  const above = r.above ? `<span class="pill" title="The goals it is part of, each with its share">under ${escapeHtml(parentsText(r.goal.parents))}</span>` : '';
  const self = `<li class="gl-row ${escapeHtml(r.class)}" style="--depth:${depth}"><a class="k" href="${escapeHtml(itemUrl(workspace, r.key))}">${escapeHtml(r.key)}</a><span class="t">${escapeHtml(r.title)}</span>${above}<span class="m">${escapeHtml(r.state)}</span><span class="m">${r.weight !== undefined ? `${r.weight}%` : 'No weight'}</span>${progressBar(r.goal.progress, r.key)}${kidsWarn ? `<span class="gl-warn">${escapeHtml(kidsWarn)}</span>` : ''}</li>`;
  return self + r.children.map((c) => goalRowHtml(c, workspace, depth + 1)).join('');
}

/** Each goal kind's own board, where its items list, sort, and filter like any kind's. */
function boards(v: GoalsView): string {
  if (!v.kinds.length) return '';
  const href = (prefix: string): string => `/w/${encodeURIComponent(v.workspace)}?tab=work&kind=${encodeURIComponent(prefix)}`;
  return `<p class="gl-boards">${v.kinds.map((k) => `<a class="link" href="${escapeHtml(href(k.prefix))}">${escapeHtml(k.prefix)} ${escapeHtml(k.name)} as a board</a>`).join('')}</p>`;
}

/** A workspace's goals for one year, with the other years that hold goals, and this year and next. */
export function goalsBody(v: GoalsView, name: string): string {
  const year = (y: number, text: string): string => `<a class="btn ghost sm" href="/w/${encodeURIComponent(v.workspace)}/goals?year=${y}">${escapeHtml(text)}</a>`;
  const head = `<header class="dec-head"><span class="ref">${escapeHtml(name)} · goals</span><h1>Goals for ${v.year}</h1><div class="ws-meta">${v.years.map((y) => year(y, String(y))).join('')}<span>Each goal's progress comes from its measure, its children by weight, or the work toward it.</span></div>${boards(v)}</header>`;
  if (!v.kinds.length) return `<div class="dec-page">${head}<p class="gl-none">This workspace keeps no goals. A kind built on the shipped goal holds them: <code>kind: { prefix: GOAL, name: Goals, base: goal }</code>.</p></div>`;
  const weights = v.weights ? `<p class="gl-warn" role="note">Weights: ${escapeHtml(v.weights)}.</p>` : '';
  const rows = v.goals.length ? `<ul class="gl-list">${v.goals.map((g) => goalRowHtml(g, v.workspace, 0)).join('')}</ul>` : `<p class="gl-none">No goals for ${v.year} yet.</p>`;
  return `<div class="dec-page">${head}${weights}${rows}</div>`;
}
