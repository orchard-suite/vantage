/**
 * Goals on the hub's pages (VAN-3085, VAN-3105): a goal's progress as one
 * bar in two shades, and a workspace's goals for one year, nested
 * under their parents; on a personal workspace, its owner's goals in every
 * workspace, Department and Personal (VAN-3108). Every change is the same
 * verb the API and the agents call.
 */
import type { GoalView } from '../tracking/goal.ts';
import type { GoalRow, GoalsView } from '../tracking/goals-view.ts';
import type { PersonGoalRow, PersonGoals } from '../tracking/my-goals.ts';
import { reviewsText } from '../tracking/goal-settings.ts';
import { weightsText } from '../tracking/goal.ts';
import { partsWords, pct, totalOf, type Parts, type PartsPoint } from '../tracking/goal-parts.ts';
import { escapeHtml } from './html.ts';
import { itemUrl } from './work-page.ts';

/** One attestation as the goal's page lists it: when, how many points, and the work it names. */
export interface AttestationRow {
  readonly at: string;
  readonly points: number;
  readonly note?: string;
}


/** The goals a goal is part of, each with its share of that parent when its link names one (VAN-3104). */
const parentsText = (ps: GoalView['parents']): string => ps.map((x) => `${x.key}${x.share !== undefined ? ` (${x.share}%)` : ''}`).join(', ');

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

/** What a goal's page draws beside its card: both parts over time, its owner's attestations, and whether the reader may measure it or attest it. */
export interface GoalPage {
  readonly history: readonly PartsPoint[];
  readonly attestations: readonly AttestationRow[];
  readonly author: boolean;
  /** The reader is the goal's owner, by their own hand (VAN-3105). */
  readonly attests: boolean;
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
