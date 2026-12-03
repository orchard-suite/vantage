/**
 * A goal on the hub's pages (VAN-3085, VAN-3105): on its own page, its
 * progress as one bar in two shades, both parts over time, a field to
 * measure it, a field for its owner to attest, the attestations with the
 * work each names, its children by share, and what works toward it; and a workspace's goals for one year, nested
 * under their parents; on a personal workspace, its owner's goals in every
 * workspace, Department and Personal (VAN-3108). Every change is the same
 * verb the API and the agents call.
 */
import type { GoalView } from '../tracking/goal.ts';
import type { GoalRow, GoalsView } from '../tracking/goals-view.ts';
import type { PersonGoalRow, PersonGoals } from '../tracking/my-goals.ts';
import { reviewsText } from '../tracking/goal-settings.ts';
import { valueText, weightsText } from '../tracking/goal.ts';
import { totalOf, type Parts, type PartsPoint } from '../tracking/goal-parts.ts';
import { escapeHtml } from './html.ts';
import { itemUrl } from './work-page.ts';

/** One attestation as the goal's page lists it: when, how many points, and the work it names. */
export interface AttestationRow {
  readonly at: string;
  readonly points: number;
  readonly note?: string;
}

const pct = (x: number): string => `${Math.round(x * 100)}%`;

/** The goals a goal is part of, each with its share of that parent when its link names one (VAN-3104). */
const parentsText = (ps: GoalView['parents']): string => ps.map((x) => `${x.key}${x.share !== undefined ? ` (${x.share}%)` : ''}`).join(', ');

const BASIS: Record<GoalView['basis'], string> = { measure: 'by its measure', children: "by its children and its owner's own work, by share", toward: 'by the work toward it', none: 'nothing measures it yet' };

/** The two parts in words, for a bar's label and its title. */
const partsWords = (p: Parts): string => `${p.attributed !== undefined ? `${pct(p.attributed)} attributed` : 'nothing attributed'}, ${pct(p.attested)} attested`;

/**
 * One bar in two shades (VAN-3105): the attributed part, what the record
 * supports, then the attested part its owner adds, together the total held
 * at the target; none while neither says anything.
 */
export function progressBar(p: Parts, label: string): string {
  const total = totalOf(p);
  if (total === undefined) return '<span class="gl-none">Not measured yet</span>';
  const w = (x: number): string => `${(x * 100).toFixed(1)}%`;
  const words = `${label}: ${pct(total)}, ${partsWords(p)}`;
  return `<span class="gl-bar" role="img" aria-label="${escapeHtml(words)}" title="${escapeHtml(partsWords(p))}"><span class="gl-track"><i class="gl-a" style="width:${w(p.attributed ?? 0)}"></i>${p.attested > 0 ? `<i class="gl-t" style="width:${w(p.attested)}"></i>` : ''}</span><b>${pct(total)}</b></span>`;
}

const CHART_W = 560;
const CHART_H = 160;
const PAD = 28;

/**
 * Both parts over time, oldest left, as steps: a value holds until the next
 * change. The attributed part fills from the floor and the attested part
 * stacks on it in its own shade, so the top edge is the total. The target
 * is the line across the top, named, so the chart reads without a legend.
 */
export function partsChart(history: readonly PartsPoint[]): string {
  if (!history.length) return '<p class="gl-none">No measure or attestation yet.</p>';
  const t0 = Date.parse(history[0]!.at);
  const t1 = Math.max(Date.parse(history[history.length - 1]!.at), t0 + 1);
  const x = (at: string): number => PAD + ((Date.parse(at) - t0) / (t1 - t0)) * (CHART_W - 2 * PAD);
  const y = (v: number): number => CHART_H - PAD - v * (CHART_H - 2 * PAD);
  const right = CHART_W - PAD;
  // A band between a lower and an upper edge, each a step line across time.
  const band = (lo: (p: PartsPoint) => number, hi: (p: PartsPoint) => number): string => {
    let top = `M${x(history[0]!.at).toFixed(1)},${y(hi(history[0]!)).toFixed(1)}`;
    for (const p of history.slice(1)) top += ` H${x(p.at).toFixed(1)} V${y(hi(p)).toFixed(1)}`;
    top += ` H${right.toFixed(1)}`;
    const back = [...history].reverse();
    let bottom = ` V${y(lo(back[0]!)).toFixed(1)}`;
    for (let i = 0; i < back.length; i++) {
      bottom += ` H${x(back[i]!.at).toFixed(1)}`;
      if (back[i + 1]) bottom += ` V${y(lo(back[i + 1]!)).toFixed(1)}`;
    }
    return `${top}${bottom} Z`;
  };
  const a = (p: PartsPoint): number => p.attributed ?? 0;
  const total = (p: PartsPoint): number => totalOf(p) ?? 0;
  const first = history[0]!.at.slice(0, 10);
  const last = history[history.length - 1]!;
  const words = `${history.length} change${history.length === 1 ? '' : 's'} from ${first} to ${last.at.slice(0, 10)}, now ${pct(total(last))}: ${partsWords(last)}`;
  const target = `<line class="gl-target" x1="${PAD}" x2="${right}" y1="${y(1).toFixed(1)}" y2="${y(1).toFixed(1)}"/><text class="gl-tick" x="${right}" y="${(y(1) - 4).toFixed(1)}" text-anchor="end">Target</text>`;
  const floor = `<line class="gl-base" x1="${PAD}" x2="${right}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}"/>`;
  const dots = history.map((p) => `<circle class="gl-dot" cx="${x(p.at).toFixed(1)}" cy="${y(total(p)).toFixed(1)}" r="3"><title>${escapeHtml(`${p.at.slice(0, 10)}: ${pct(total(p))}, ${partsWords(p)}`)}</title></circle>`).join('');
  const key = `<text class="gl-tick" x="${PAD}" y="14"><tspan class="gl-ka">■</tspan> Attributed <tspan class="gl-kt">■</tspan> Attested</text>`;
  return `<svg class="gl-chart" viewBox="0 0 ${CHART_W} ${CHART_H}" role="img" aria-label="${escapeHtml(words)}">${floor}${target}<path class="gl-area-a" d="${band(() => 0, a)}"/><path class="gl-area-t" d="${band(a, total)}"/>${dots}${key}<text class="gl-tick" x="${PAD}" y="${CHART_H - 8}">${escapeHtml(first)}</text>${last.at.slice(0, 10) !== first ? `<text class="gl-tick" x="${right}" y="${CHART_H - 8}" text-anchor="end">${escapeHtml(last.at.slice(0, 10))}</text>` : ''}</svg>`;
}

/** What a goal's page draws beside its card: both parts over time, its owner's attestations, and whether the reader may measure it or attest it. */
export interface GoalPage {
  readonly history: readonly PartsPoint[];
  readonly attestations: readonly AttestationRow[];
  readonly author: boolean;
  /** The reader is the goal's owner, by their own hand (VAN-3105). */
  readonly attests: boolean;
}

/** A goal's section on its page. */
export function goalSection(key: string, g: GoalView, page: GoalPage, workspace: string): string {
  const m = g.measure;
  const tile = (label: string, v: number | undefined): string => `<div><small>${label}</small><strong>${v === undefined ? '<span class="gl-none">Not set</span>' : escapeHtml(valueText(v, m.unit))}</strong></div>`;
  const parts = `<p class="gl-parts"><span><i class="gl-a"></i>Attributed ${g.attributed !== undefined ? pct(g.attributed) : '<span class="gl-none">nothing yet</span>'}, ${escapeHtml(BASIS[g.basis])}</span><span><i class="gl-t"></i>Attested ${pct(g.attested)}, by its owner</span></p>`;
  const head = `<div class="gl-head">${progressBar(g, `${key} progress`)}</div>${parts}`;
  const tiles = m.target !== undefined || m.current !== undefined ? `<div class="gl-tiles">${tile('Baseline', m.baseline)}${tile(g.own ? 'Owner\'s own, now' : 'Now', m.current)}${tile('Target', m.target)}</div>` : '';
  const api = `/api/v1/items/${encodeURIComponent(key)}`;
  const form = page.author && m.how === 'manual' ? `<form class="work-measure gl-form" data-api="${escapeHtml(api)}/measure"><label class="sr-only" for="gl-value">Value now</label><input class="field" id="gl-value" name="value" type="number" step="any" required placeholder="${g.own ? 'Your own work now' : 'Value now'}${m.unit ? ` (${escapeHtml(m.unit)})` : ''}"><label class="sr-only" for="gl-note">Why it moved</label><input class="field" id="gl-note" name="note" maxlength="4000" placeholder="Why it moved"><button class="btn sm">Measure</button></form>` : '';
  const attest = page.attests ? `<form class="work-attest gl-form" data-api="${escapeHtml(api)}/attest"><label class="sr-only" for="gl-points">Points to attest</label><input class="field" id="gl-points" name="points" type="number" step="any" min="-100" max="100" required placeholder="Points to add"><label class="sr-only" for="gl-covers">The work it covers</label><input class="field" id="gl-covers" name="note" maxlength="4000" required placeholder="The work it covers"><button class="btn sm ghost">Attest</button></form>` : '';
  const source = m.how === 'source' ? `<p class="gl-src">Updated from ${escapeHtml(m.reads ?? 'its source')} each time its connector runs.</p>` : '';
  const weights = g.weights ? `<p class="gl-warn" role="note">Weights: ${escapeHtml(g.weights)}.</p>` : '';
  const category = g.category ? `<p class="gl-warn" role="note">${escapeHtml(g.category)}.</p>` : '';
  const vouched = page.attestations.length
    ? `<h3>Attested by its owner, ${g.attestations.points} points</h3><ul class="gl-att">${page.attestations.map((x) => `<li><span class="m">${escapeHtml(x.at.slice(0, 10))}</span><b>${x.points > 0 ? '+' : ''}${x.points}</b><span class="t">${escapeHtml(x.note ?? '')}</span></li>`).join('')}</ul>`
    : '';
  const own = g.own ? `<li><span class="k">Owner</span><span class="t">Its owner's own work</span><span class="m">${g.own.share !== undefined ? `${g.own.share}%` : 'No share'}</span>${progressBar({ ...(g.own.progress !== undefined ? { attributed: g.own.progress } : {}), attested: 0 }, `${key} owner's own work`)}</li>` : '';
  const children = g.children.total
    ? `<h3>Children${g.children.rolled !== undefined ? `, ${pct(g.children.rolled)} by share` : ''}</h3><ul class="gl-kids">${own}${g.children.rows.map((c) => `<li>${c.closed ? `<span class="k" title="Its title and progress show here; you may not open it">${escapeHtml(c.key)}</span>` : `<a class="k" href="${escapeHtml(itemUrl(c.workspace, c.key))}">${escapeHtml(c.key)}</a>`}<span class="t">${escapeHtml(c.title)}</span><span class="m">${c.share !== undefined ? `${c.share}%` : 'No share'}</span>${progressBar(c, c.key)}</li>`).join('')}</ul>`
    : '';
  const toward = g.toward.total ? `<h3>Toward it</h3><p class="gl-toward">${g.toward.total} ${g.toward.total === 1 ? 'item links' : 'items link'} toward it; ${g.toward.done} done. <a href="#links">See them</a></p>` : '';
  const up = g.parents.length ? `<p class="gl-up">Part of ${g.parents.map((x) => `<a class="link" href="${escapeHtml(itemUrl(x.workspace, x.key))}">${escapeHtml(x.key)}</a> ${escapeHtml(x.title)}${x.share !== undefined ? ` <span class="gl-basis">${x.share}% of it</span>` : ''}`).join('; ')}</p>` : '';
  const year = g.period ? g.period.end.slice(0, 4) : undefined;
  const all = year ? `<a class="gl-all" href="/w/${encodeURIComponent(workspace)}/goals?year=${year}">All goals for ${year}</a>` : '';
  return `<section class="item-sec gl" id="goal" aria-labelledby="w-goal"><h2 id="w-goal">Goal</h2>${head}${up}${all ? `<p>${all}</p>` : ''}${tiles}${partsChart(page.history)}${form}${attest}${source}${weights}${category}${vouched}${children}${toward}</section>`;
}

function goalRowHtml(r: GoalRow, workspace: string, depth: number): string {
  // The weights a row answers for are its children's; its own sit with its siblings, said once above them.
  const kidsWarn = r.goal.children.total ? weightsText([...(r.goal.own?.share !== undefined ? [r.goal.own.share] : []), ...r.goal.children.rows.map((c) => c.share)], `the shares under ${r.key}`) : undefined;
  const above = r.above ? `<span class="pill" title="The goals it is part of, each with its share">under ${escapeHtml(parentsText(r.goal.parents))}</span>` : '';
  const self = `<li class="gl-row ${escapeHtml(r.class)}" style="--depth:${depth}"><a class="k" href="${escapeHtml(itemUrl(workspace, r.key))}">${escapeHtml(r.key)}</a><span class="t">${escapeHtml(r.title)}</span>${above}<span class="m">${escapeHtml(r.state)}</span><span class="m" title="Its owner's review weight">${r.weight !== undefined ? `${r.weight}%` : 'No weight'}</span>${progressBar(r.goal, r.key)}${kidsWarn ? `<span class="gl-warn">${escapeHtml(kidsWarn)}</span>` : ''}</li>`;
  return self + r.children.map((c) => goalRowHtml(c, workspace, depth + 1)).join('');
}

/** Each goal kind's own board, where its items list, sort, and filter like any kind's. */
function boards(v: GoalsView): string {
  if (!v.kinds.length) return '';
  const href = (prefix: string): string => `/w/${encodeURIComponent(v.workspace)}?tab=work&kind=${encodeURIComponent(prefix)}`;
  return `<p class="gl-boards">${v.kinds.map((k) => `<a class="link" href="${escapeHtml(href(k.prefix))}">${escapeHtml(k.prefix)} ${escapeHtml(k.name)} as a board</a>`).join('')}</p>`;
}

/** A workspace's goals for one year, with the other years that hold goals, and this year and next; a personal workspace's are its owner's, in every workspace. */
export function goalsBody(v: GoalsView, name: string, shown?: { dropped?: boolean }): string {
  const year = (y: number, text: string): string => `<a class="btn ghost sm" href="/w/${encodeURIComponent(v.workspace)}/goals?year=${y}">${escapeHtml(text)}</a>`;
  const title = v.person ? (v.person.readOnly ? `${v.person.person.name}'s goals for ${v.year}` : `My goals for ${v.year}`) : `Goals for ${v.year}`;
  const head = `<header class="dec-head"><span class="ref">${escapeHtml(name)} · goals</span><h1>${escapeHtml(title)}</h1><div class="ws-meta">${v.years.map((y) => year(y, String(y))).join('')}<span>Each bar shows measured progress, plus what the owner adds.</span></div>${v.person?.readOnly ? '' : boards(v)}</header>`;
  if (v.person) return `<div class="dec-page">${head}${personHtml(v.person, v.workspace, shown?.dropped === true)}</div>`;
  if (!v.kinds.length) return `<div class="dec-page">${head}<p class="gl-none">No goals here yet.</p></div>`;
  const rows = v.goals.length ? `<ul class="gl-list">${v.goals.map((g) => goalRowHtml(g, v.workspace, 0)).join('')}</ul>` : `<p class="gl-none">No goals for ${v.year} yet.</p>`;
  return `<div class="dec-page">${head}${rows}</div>`;
}

/** One of a person's goals: its key, title, where it lives, its state, its review weight, and its progress. */
function personRowHtml(r: PersonGoalRow): string {
  return `<li class="gl-row ${escapeHtml(r.class)}" style="--depth:0"><a class="k" href="${escapeHtml(itemUrl(r.workspace, r.key))}">${escapeHtml(r.key)}</a><span class="t">${escapeHtml(r.title)}</span><span class="pill" title="The workspace that keeps it">${escapeHtml(r.workspace)}</span><span class="m">${escapeHtml(r.state)}</span><span class="m" title="Review weight">${r.weight !== undefined ? `${r.weight}%` : 'No weight'}</span>${progressBar(r.goal, r.key)}</li>`;
}

/**
 * A person's goals for a year (VAN-3108): their review weights summed, the
 * reviews' months, then Department and Personal, then the dropped goals
 * folded away, and on their own page, their reports.
 */
function personHtml(v: PersonGoals, workspace: string, dropped: boolean): string {
  const group = (label: string, id: string, rows: readonly PersonGoalRow[], none: string): string => `<section aria-labelledby="gl-${id}"><h2 id="gl-${id}">${label}<span class="ct">${rows.length}</span></h2>${rows.length ? `<ul class="gl-list">${rows.map(personRowHtml).join('')}</ul>` : `<p class="gl-none">${none}</p>`}</section>`;
  const total = `<p class="gl-total">Review weights: <b>${v.weight}</b> of 100. ${escapeHtml(reviewsText(v.reviews).replace(/^m/, 'M'))}.${v.readOnly ? ' You read these as their manager; only they change them.' : ''}</p>`;
  const warn = v.weights ? `<p class="gl-warn" role="note">Weights: ${escapeHtml(v.weights)}.</p>` : '';
  const folded = v.dropped.length ? (dropped ? `<details class="gl-dropped" open><summary>${v.dropped.length} dropped</summary><ul class="gl-list">${v.dropped.map(personRowHtml).join('')}</ul></details>` : `<p class="gl-none"><a class="link" href="/w/${encodeURIComponent(workspace)}/goals?year=${v.year}&amp;dropped=1">Show ${v.dropped.length} dropped</a></p>`) : '';
  const closed = v.closed ? `<p class="gl-none">${v.closed} more you may not open.</p>` : '';
  const reports = v.reports.length ? `<section aria-labelledby="gl-reports"><h2 id="gl-reports">Your reports</h2><ul class="gl-reports">${v.reports.map((r) => `<li><a class="link" href="/w/${encodeURIComponent(r.workspace)}/goals?year=${v.year}">${escapeHtml(r.name)}</a></li>`).join('')}</ul></section>` : '';
  return `${total}${warn}${group('Department', 'dept', v.department, 'No department goals for this year.')}${group('Personal', 'own', v.personal, 'No personal goals for this year.')}${folded}${closed}${reports}`;
}
