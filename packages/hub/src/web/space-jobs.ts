/**
 * A space's Jobs page, at /w/<slug>/jobs (VAN-3112): every job that works
 * here, where people work. Each workspace job shows to everyone who opens
 * the space; its owner or an org admin holds its switch, Run now, and how
 * it acts. Each personal job here that serves the reader shows with their
 * own switch. An admin adds a job from here; anyone else is told who does.
 */
import type { MeteredInstall } from '../jobs/view.ts';
import type { LastRun } from '../jobs/last-run.ts';
import { escapeHtml } from './html.ts';
import { pageHeader } from './grammar.ts';
import { plural } from './library.ts';
import { JOBS_SCRIPT, personalRow, usd, workspaceRow } from './job-card.ts';
import { SETTINGS_SCRIPT } from './settings-nav.ts';

export interface SpaceJobsModel {
  readonly slug: string;
  readonly name: string;
  /** Its workspace jobs, and its personal jobs that serve the reader. */
  readonly installs: readonly MeteredInstall[];
  readonly catalog: boolean;
  readonly error?: string;
  readonly me: string;
  /** The reader owns the space or is an org admin: they hold its workspace jobs. */
  readonly holds: boolean;
  readonly admin: boolean;
  /** Its owner stopped every job here. */
  readonly stopped: boolean;
  readonly models: readonly string[];
  readonly last: ReadonlyMap<string, LastRun>;
}

/** The space's jobs, the script that drives their switches, and the toast it speaks through. */
export const SPACE_JOBS_SCRIPT = SETTINGS_SCRIPT + JOBS_SCRIPT;

export function spaceJobsHtml(m: SpaceJobsModel): string {
  const scale = Math.max(1, ...m.installs.map((i) => i.meter?.month ?? 0));
  const space = m.installs.filter((i) => i.mode === 'workspace');
  const mine = m.installs.filter((i) => i.mode === 'personal' && i.people.some((x) => x.address === m.me));
  const on = space.filter((i) => i.on).length + mine.filter((i) => i.people.some((x) => x.address === m.me && x.on)).length;
  const spent = m.installs.reduce((s, i) => s + (i.meter?.month ?? 0), 0);
  const tbl = (rows: string[]): string => `<div class="st-tbl" style="--cols:minmax(0,1.6fr) minmax(0,1fr) 120px">${rows.join('')}</div>`;
  const summary = m.installs.length ? `${on} of ${plural(m.installs.length, 'job')} on${m.catalog ? `; ${escapeHtml(usd(spent))} spent this month` : ''}.` : 'No job works here yet.';
  const add = m.admin
    ? `<a class="btn sm primary" href="/admin/jobs?workspace=${encodeURIComponent(m.slug)}#install">Add a job</a>`
    : '<p class="st-note st-pad">An org admin adds a job here, from the catalog\'s templates. Ask one for the job you want.</p>';
  const stop = m.holds && space.length
    ? `<div class="st-row"><div class="st-lab"><b>Every job here</b><small>${m.stopped ? 'Every job here is stopped. Nothing fires until you let them run.' : 'Stops every job here at once, without touching each switch.'}</small></div><div class="st-ctl"><button class="btn sm${m.stopped ? ' primary' : ''}" type="button" data-job-stop="${escapeHtml(m.slug)}" data-stopped="${m.stopped}">${m.stopped ? 'Let jobs run again' : 'Stop every job'}</button></div></div>`
    : '';
  const spaceRows = space.map((i) => workspaceRow(i, { holds: m.holds, models: m.models, catalog: m.catalog, scale, last: m.last.get(i.id) }));
  const mineRows = mine.map((i) => personalRow(i, m.me, m.catalog, scale, m.last.get(i.id)));
  return `<div class="st-body wide">${pageHeader({ tile: { form: 'icon', icon: 'play' }, title: 'Jobs', sub: [`Agents that work in ${escapeHtml(m.name)}. Each has its own switch, budget, and cost.`, summary] })}
${m.error ? `<p class="st-note st-over">The meter could not be read: ${escapeHtml(m.error)}.</p>` : ''}
<section class="st-sec" id="space" aria-labelledby="h-space"><div class="st-h"><h2 id="h-space">Jobs for this space</h2><p>Each works on the space for no one person.${m.holds ? ' You turn it on and set how it acts.' : ' Its owner turns it on.'}</p></div>${spaceRows.length ? tbl(spaceRows) : '<p class="st-note st-pad">No workspace job is installed here.</p>'}${stop}</section>
${mineRows.length ? `<section class="st-sec" id="for-you" aria-labelledby="h-for-you"><div class="st-h"><h2 id="h-for-you">Jobs for you</h2><p>Each works for you alone, and acts as you.</p></div>${tbl(mineRows)}</section>` : ''}
<section class="st-sec" id="add" aria-labelledby="h-add"><div class="st-h"><h2 id="h-add">Add a job</h2></div>${add}</section></div><div class="toast toast-float" id="toast" role="status" hidden><span></span></div>`;
}
