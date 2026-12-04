/**
 * The job pages (VAN-3106). Each space's own Jobs page is space-jobs.ts. Your jobs, at /settings/jobs, holds each
 * switch a person has: their own on each personal job that names them,
 * and each workspace job in a space they own, with how it acts and its
 * meter beside it. Jobs, at /admin/jobs, is the admin's: install a
 * template into a workspace, every install with its spend and what its
 * runs did, by workspace, and the models and cap every job keeps to.
 */
import type { Rule } from '../jobs/rules.ts';
import type { MeteredInstall } from '../jobs/view.ts';
import type { JobTemplate } from '../jobs/templates.ts';
import type { ActCount } from '../desk/acts.ts';
import type { JobSettings } from '../jobs/install.ts';
import type { LastRun } from '../jobs/last-run.ts';
import { adminPage, act, type AdminFrame } from './admin-kit.ts';
import { settingsPage, type SettingsFrame } from './settings-nav.ts';
import { escapeHtml } from './html.ts';
import { pageHeader } from './grammar.ts';
import { plural } from './library.ts';
import { JOBS_SCRIPT, meter, personalRow, triggerWords, usd, workspaceRow } from './job-card.ts';

export interface JobsModel extends SettingsFrame {
  readonly installs: readonly MeteredInstall[];
  readonly catalog: boolean;
  readonly error?: string;
  readonly me: string;
  /** The workspaces the reader owns, by slug: their workspace jobs and their stop. */
  readonly owns: ReadonlySet<string>;
  readonly stopped: ReadonlySet<string>;
  readonly settings: JobSettings;
  readonly last: ReadonlyMap<string, LastRun>;
}

export function jobsHtml(m: JobsModel): string {
  const scale = Math.max(1, ...m.installs.map((i) => i.meter?.month ?? 0));
  const mine = m.installs.filter((i) => i.mode === 'personal' && i.people.some((x) => x.address === m.me));
  const owned = m.installs.filter((i) => i.mode === 'workspace' && m.owns.has(i.workspace));
  const personal = mine.map((i) => personalRow(i, m.me, m.catalog, scale, m.last.get(i.id)));
  const workspace = owned.map((i) => workspaceRow(i, { holds: true, models: m.settings.models, catalog: m.catalog, scale, last: m.last.get(i.id) }));
  const stops = [...m.owns].filter((slug) => m.installs.some((i) => i.workspace === slug)).map((slug) => {
    const held = m.stopped.has(slug);
    return `<div class="st-row"><div class="st-lab"><b>${escapeHtml(slug)}</b><small>${held ? 'Every job here is stopped. Nothing fires until you let them run.' : 'Stops every job here at once, without touching each switch.'}</small></div><div class="st-ctl"><button class="btn sm${held ? ' primary' : ''}" type="button" data-job-stop="${escapeHtml(slug)}" data-stopped="${held}">${held ? 'Let jobs run again' : 'Stop every job'}</button></div></div>`;
  });
  const tbl = (rows: string[]): string => `<div class="st-tbl" style="--cols:minmax(0,1.6fr) minmax(0,1fr) 120px">${rows.join('')}</div>`;
  const body = `${pageHeader({ tile: { form: 'icon', icon: 'play' }, title: 'Your jobs', sub: ['Agent jobs an admin installed for you or in a space you own. Nothing runs until you turn it on.'] })}
${m.error ? `<p class="st-note st-over">The meter could not be read: ${escapeHtml(m.error)}.</p>` : ''}
<section class="st-sec" id="for-you" aria-labelledby="h-for-you"><div class="st-h"><h2 id="h-for-you">Jobs for you</h2><p>Each works for you alone, and acts as you. You turn it on, or an admin does for you.</p></div>${personal.length ? tbl(personal) : '<p class="st-note st-pad">No job is installed for you yet. An admin installs one when you ask.</p>'}</section>
<section class="st-sec" id="spaces" aria-labelledby="h-spaces"><div class="st-h"><h2 id="h-spaces">Jobs in your spaces</h2><p>Each works on its space for no one person. You turn it on and set how it acts.</p></div>${workspace.length ? tbl(workspace) : '<p class="st-note st-pad">No job is installed in a space you own.</p>'}${stops.join('')}</section>`;
  return settingsPage(m, { title: 'Your jobs', on: { account: 'jobs' }, body, wide: true, sections: [['Jobs for you', 'for-you'], ['Jobs in your spaces', 'spaces']], script: JOBS_SCRIPT });
}

export interface AdminJobsModel extends AdminFrame {
  readonly installs: readonly MeteredInstall[];
  readonly catalog: boolean;
  readonly error?: string;
  /** The templates the catalog offers, or why it did not answer; undefined with no catalog. */
  readonly templates?: { readonly templates: readonly JobTemplate[]; readonly error?: string };
  readonly targets: readonly { readonly slug: string; readonly name: string }[];
  readonly settings: JobSettings;
  /** The rules that install a template into every workspace of a kind (VAN-3112). */
  readonly rules: readonly Rule[];
  /** What became of each template's moves for people (VAN-5022). */
  readonly acts: ReadonlyMap<string, ActCount>;
  /** The workspace the install form starts on: the space whose Jobs page sent the admin here. */
  readonly into?: string;
}

/** A kind of space, in words. */
const fitWords = (f: string): string => (f === 'personal' ? 'every personal workspace' : f === 'team' ? 'every team workspace' : f === 'program' ? "every program's workspace" : f.startsWith('program:') ? `program ${f.slice(8)}'s workspaces` : f.startsWith('scope:') ? `${f.slice(6)}'s workspaces` : `workspace ${f.slice(10)}`);

/** Installs from the form, then reads the page again. */
const INSTALL_SCRIPT = `document.addEventListener('submit',function(e){var f=e.target.closest('[data-job-install],[data-job-limits],[data-job-rule]');if(!f)return;e.preventDefault();var b=f.querySelector('button[type=submit]');b.disabled=true;var list=function(v){return v.split(/[\\s,]+/).map(function(x){return x.trim()}).filter(Boolean)},q;
if(f.hasAttribute('data-job-rule'))q=vtSend('POST','/api/v1/jobs/rules',{template:f.template.value,fit:f.fit.value.trim()});
else if(f.hasAttribute('data-job-install')){var o={workspace:f.workspace.value,template:f.template.value},p=list(f.people.value);if(p.length)o.people=p;if(f.request.value.trim())o.request=f.request.value.trim();q=vtSend('POST','/api/v1/installs',o)}
else q=vtSend('PUT','/api/v1/jobs/settings',{models:list(f.models.value),cap:f.cap.value===''?null:Number(f.cap.value)});
q.then(function(){location.reload()}).catch(function(x){b.disabled=false;vtSay(x.message||'That did not work.')})});`;

export function adminJobsHtml(m: AdminJobsModel): string {
  const scale = Math.max(1, ...m.installs.map((i) => i.meter?.month ?? 0));
  const total = m.installs.reduce((s, i) => s + (i.meter?.month ?? 0), 0);
  const t = m.templates;
  const offer = !t
    ? '<p class="st-note st-pad">This hub reads no catalog (CATALOG_ASK), so it has no templates to install.</p>'
    : t.error
      ? `<p class="st-note st-pad st-over">The catalog did not answer: ${escapeHtml(t.error)}.</p>`
      : `<form class="st-jf" data-job-install>
<label><span>Template</span><select class="field" name="template" required>${t.templates.map((x) => `<option value="${escapeHtml(x.name)}">${escapeHtml(x.title)} (${x.mode} job)</option>`).join('')}</select></label>
<label><span>Workspace</span><select class="field" name="workspace" required>${m.targets.map((w) => `<option value="${escapeHtml(w.slug)}"${w.slug === m.into ? ' selected' : ''}>${escapeHtml(w.name)}</option>`).join('')}</select></label>
<label><span>People it serves, for a personal job</span><input class="field" name="people" placeholder="Addresses, comma between"></label>
<label><span>The request it answers</span><input class="field" name="request" placeholder="Item key, such as REQ-12"></label>
<button class="btn sm primary" type="submit">Install, off</button></form>
<form class="st-jf" data-job-rule>
<label><span>Template</span><select class="field" name="template" required>${t.templates.map((x) => `<option value="${escapeHtml(x.name)}">${escapeHtml(x.title)}${x.fits.length ? ` (fits ${escapeHtml(x.fits.join(', '))})` : ''}</option>`).join('')}</select></label>
<label><span>Into every workspace of a kind</span><input class="field" name="fit" required placeholder="personal, team, program, program:KEY, scope:KEY"></label>
<button class="btn sm primary" type="submit">Install into each, off</button></form>`;
  const rules = m.rules.map((r) => `<div class="st-tr"><div class="st-td"><span class="st-who"><b>${escapeHtml(r.template)}</b><small>Into ${escapeHtml(fitWords(r.fit))}, now and as each is made.</small><small>Since ${escapeHtml(r.madeAt.slice(0, 10))}.</small></span></div><div class="st-td end">${act('Remove', 'DELETE', `/api/v1/jobs/rules/${encodeURIComponent(r.id)}`, undefined, 'danger', `Remove ${r.template} from ${fitWords(r.fit)}? The installs it made go too.`)}</div></div>`);
  const rows = m.installs.map((i) => {
    const status = i.mode === 'workspace' ? (i.on ? `On, by ${escapeHtml(i.by ?? '')}` : 'Off') : `On for ${i.people.filter((x) => x.on).length} of the ${i.people.length} it serves: ${i.people.map((x) => `${escapeHtml(x.address)}${x.waits ? ' (on, starts after their next visit)' : x.on ? ' (on)' : ''}`).join(', ')}`;
    return `<div class="st-tr"><div class="st-td"><span class="st-who"><b>${escapeHtml(i.template)}</b><small>${i.mode === 'workspace' ? 'Workspace' : 'Personal'} job in ${escapeHtml(i.workspace)}; ${escapeHtml(triggerWords(i.trigger, false))}.</small><small>${status}${i.stopped ? '; its workspace stopped its jobs' : ''}.</small><small>Installed${i.rule ? ' by kind' : ''} by ${escapeHtml(i.installedBy)} on ${escapeHtml(i.installedAt.slice(0, 10))}${i.request ? ` for ${escapeHtml(i.request)}` : ''}.</small></span></div>${meter(i, m.catalog, scale)}<div class="st-td end">${act('Remove', 'DELETE', `/api/v1/installs/${encodeURIComponent(i.id)}`, undefined, 'danger', `Remove ${i.template} from ${i.workspace}? It fires no more.`)}</div></div>`;
  });
  const share = (n: number, of: number): string => `${Math.round((n / Math.max(1, of)) * 100)}%`;
  const actRows = [...m.acts].sort((a, b) => b[1].undone / Math.max(1, b[1].moved) - a[1].undone / Math.max(1, a[1].moved)).map(([template, c]) => `<div class="st-tr"><div class="st-td"><span class="st-who"><b>${escapeHtml(template)}</b><small>${plural(c.moved, 'move')} for people: ${c.undone} undone (${share(c.undone, c.moved)}), ${c.dismissed} dismissed, ${c.moved - c.undone - c.dismissed} left as they are.</small></span></div><div class="st-td" data-l="Undone"><span class="st-num">${share(c.undone, c.moved)}</span><span class="st-meter" aria-hidden="true"><i style="width:${((c.undone / Math.max(1, c.moved)) * 100).toFixed(1)}%"></i></span></div></div>`);
  const byWorkspace = [...m.installs.reduce((acc, i) => acc.set(i.workspace, (acc.get(i.workspace) ?? 0) + (i.meter?.month ?? 0)), new Map<string, number>())].sort((a, b) => b[1] - a[1]);
  const wsRows = byWorkspace.map(([slug, spent]) => `<div class="st-tr"><div class="st-td"><b>${escapeHtml(slug)}</b></div><div class="st-td" data-l="Spent"><span class="st-num">${escapeHtml(usd(spent))}</span><span class="st-meter" aria-hidden="true"><i style="width:${((spent / Math.max(1, byWorkspace[0]![1])) * 100).toFixed(1)}%"></i></span></div></div>`);
  const limits = `<form class="st-jf" data-job-limits>
<label><span>Models a job may pick</span><input class="field" name="models" value="${escapeHtml(m.settings.models.join(', '))}" placeholder="None: each job runs its template's own"></label>
<label><span>Cap on every job together, USD a month</span><input class="field" type="number" min="0" step="1" name="cap" value="${m.settings.cap ?? ''}" placeholder="No cap"></label>
<button class="btn sm primary" type="submit">Save</button></form>`;
  const body = `${pageHeader({ tile: { form: 'icon', icon: 'play' }, title: 'Jobs', sub: ['Agent templates the runtime runs, installed into one workspace or into every workspace of a kind. Nothing is installed by default, and an install starts off.', m.catalog ? `${escapeHtml(usd(total))} spent this month across ${plural(m.installs.length, 'install')}${m.settings.cap !== null ? ` of a ${escapeHtml(usd(m.settings.cap))} cap` : ''}.` : 'No catalog to meter spend.'] })}
${m.error ? `<p class="st-note st-over">The meter could not be read: ${escapeHtml(m.error)}.</p>` : ''}
<section class="st-sec" id="install" aria-labelledby="h-install"><div class="st-h"><h2 id="h-install">Install a job</h2><p>A personal job names the people it serves, and each turns it on for themselves. With a request, the request moves to accepted in the same act.</p></div>${offer}</section>
<section class="st-sec" id="rules" aria-labelledby="h-rules"><div class="st-h"><h2 id="h-rules">Installed by kind</h2><p>A template installed into every workspace of a kind reaches each new one as it is made. Each install starts off.</p></div>${rules.length ? `<div class="st-tbl" style="--cols:minmax(0,1fr) 96px">${rules.join('')}</div>` : '<p class="st-note st-pad">No template is installed by kind.</p>'}</section>
<section class="st-sec" id="installs" aria-labelledby="h-installs"><div class="st-h"><h2 id="h-installs">Every install</h2></div>${rows.length ? `<div class="st-tbl" style="--cols:minmax(0,1.6fr) minmax(0,1fr) 96px">${rows.join('')}</div>` : '<p class="st-note st-pad">No job is installed yet.</p>'}</section>
<section class="st-sec" id="acts" aria-labelledby="h-acts"><div class="st-h"><h2 id="h-acts">What people undid</h2><p>Each move a job makes for a person shows on their Desk with Undo and Dismiss. A high share undone says the job needs tuning.</p></div>${actRows.length ? `<div class="st-tbl" style="--cols:minmax(0,1.6fr) minmax(0,1fr)">${actRows.join('')}</div>` : '<p class="st-note st-pad">No job has moved anything for a person yet.</p>'}</section>
<section class="st-sec" id="by-workspace" aria-labelledby="h-by-workspace"><div class="st-h"><h2 id="h-by-workspace">By workspace</h2><p>What each workspace's jobs spent this month.</p></div>${wsRows.length ? `<div class="st-tbl" style="--cols:minmax(0,1fr) minmax(0,1fr)">${wsRows.join('')}</div>` : '<p class="st-note st-pad">Nothing spent yet.</p>'}</section>
<section class="st-sec" id="limits" aria-labelledby="h-limits"><div class="st-h"><h2 id="h-limits">Models and cap</h2><p>The models an install may pick in place of its template's, and a cap on what every job spends together in a month. A fire past the cap holds back until the month turns.</p></div>${limits}</section>`;
  return adminPage(m, 'jobs', 'Jobs', [], body, INSTALL_SCRIPT);
}
