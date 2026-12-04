/**
 * The job pages (VAN-3106). Your jobs, at /settings/jobs, holds each
 * switch a person has: their own on each personal job that names them,
 * and each workspace job in a space they own, with how it acts and its
 * meter beside it. Jobs, at /admin/jobs, is the admin's: install a
 * template into a workspace, every install with its spend and what its
 * runs did, by workspace, and the models and cap every job keeps to.
 */
import type { Rule } from '../jobs/rules.ts';
import type { Values } from '../jobs/fit.ts';
import type { MeteredInstall } from '../jobs/view.ts';
import type { JobTemplate } from '../jobs/templates.ts';
import type { ActCount } from '../desk/acts.ts';
import type { JobSettings, JobTrigger } from '../jobs/install.ts';
import { adminPage, act, type AdminFrame } from './admin-kit.ts';
import { settingsPage, type SettingsFrame } from './settings-nav.ts';
import { escapeHtml } from './html.ts';
import { pageHeader } from './grammar.ts';
import { plural } from './library.ts';
import { money } from './admin-spend.ts';

const usd = (amount: number): string => money({ currency: 'USD', amount });

/** What fires a job, in words. */
export function triggerWords(t: JobTrigger, you = true): string {
  if (t.on === 'stale') return 'runs once for each change that leaves approved work here stale';
  if (t.on === 'journal') return you ? 'runs once a day after you write in your journal' : 'runs once a day after its person writes in their journal';
  if (t.on === 'schedule') return `runs on the schedule ${t.cron} when something changed`;
  if (t.on === 'times') return `runs at the times ${you ? 'you pick' : 'its person picks'}${t.each ? '' : ' when something changed'}`;
  return `runs when items are ${t.events.join(', ')}${t.kinds?.length ? ` (${t.kinds.join(', ')})` : ''}`;
}

const actsWords = (a: MeteredInstall['acts']): string => (a === 'do' ? 'makes changes where the policy allows' : 'suggests changes for a person to accept');

/** The meter beside a switch: spent this month against its budget, runs, and the fires held back. */
function meter(i: MeteredInstall, catalog: boolean, scale: number): string {
  const m = i.meter;
  const spent = m?.month ?? 0;
  const of = i.budget ?? scale;
  const pct = of > 0 ? Math.min(100, (spent / of) * 100) : 0;
  const over = i.budget !== null && spent >= i.budget;
  const lines = [
    catalog ? `${plural(m?.runs ?? 0, 'run')}${m?.failed ? `, ${m.failed} failed` : ''}${m?.unpriced ? `, ${m.unpriced} not priced` : ''}` : 'No catalog to meter it',
    i.counts.held ? `${plural(i.counts.held, 'fire')} held back: ${escapeHtml(i.counts.holds[0]?.why ?? '')}` : '',
    i.counts.refused ? `${plural(i.counts.refused, 'fire')} the runtime refused` : '',
    i.counts.changes ? `${plural(i.counts.changes, 'change')} here, ${i.counts.undone} undone; ${i.counts.accepted} accepted, ${i.counts.declined} declined` : '',
    i.counts.verdicts ? `${plural(i.counts.verdicts, 'verdict')} that stale work still holds, ${i.counts.overturned} overturned by a person` : '',
  ].filter(Boolean);
  return `<div class="st-td" data-l="This month"><span class="st-jmeter"><span class="st-jsum"><span class="st-num${over ? ' st-over' : ''}">${escapeHtml(usd(spent))}${i.budget !== null ? ` of ${escapeHtml(usd(i.budget))}` : ''}</span><span class="st-meter" aria-hidden="true"><i style="width:${pct.toFixed(1)}%"></i></span></span>${lines.map((l) => `<small>${l}</small>`).join('')}</span></div>`;
}

const sw = (on: boolean, label: string, id: string, person?: string): string =>
  `<button type="button" role="switch" class="switch" aria-checked="${on}" aria-label="${escapeHtml(label)}" data-job-switch="${escapeHtml(id)}"${person ? ` data-person="${escapeHtml(person)}"` : ''}></button>`;

/** Runs a job that is on once, now, by hand. */
const run = (on: boolean, label: string, id: string): string => (on ? `<button type="button" class="btn sm" data-job-run="${escapeHtml(id)}" aria-label="Run ${escapeHtml(label)} now">Run now</button>` : '');

/** The values picked for each setting its template offers (VAN-3112): a pill per choice, any mix, at least one. */
function pills(i: MeteredInstall, values: Values, person?: string): string {
  return i.options
    .map((o) => {
      const picked = values[o.name] ?? [];
      const buttons = o.choices.map((c) => `<button type="button" aria-pressed="${picked.includes(c.name)}" data-value="${escapeHtml(c.name)}">${escapeHtml(c.name)}${c.at ? ` <small>${escapeHtml(c.at)}</small>` : ''}</button>`).join('');
      return `<div class="st-jp"><span>${escapeHtml(o.name)}</span><div class="whoseg" role="group" aria-label="${escapeHtml(`${i.template}: ${o.name}`)}" data-job-values="${escapeHtml(i.id)}" data-setting="${escapeHtml(o.name)}"${person ? ` data-person="${escapeHtml(person)}"` : ''}>${buttons}</div></div>`;
    })
    .join('');
}

/** The settings a workspace job's owner changes: how it acts, its model, its budget, and its guidance. */
function settingsForm(i: MeteredInstall, models: readonly string[]): string {
  const opt = (v: string, label: string, on: boolean): string => `<option value="${escapeHtml(v)}"${on ? ' selected' : ''}>${escapeHtml(label)}</option>`;
  return `<details class="st-jm"><summary>How it acts</summary><form class="st-jf" data-job-settings="${escapeHtml(i.id)}">
<label><span>Acts</span><select class="field" name="acts">${opt('suggest', 'Suggests changes', i.acts === 'suggest')}${opt('do', 'Makes changes', i.acts === 'do')}</select></label>
<label><span>Model</span><select class="field" name="model">${opt('', "The template's own", i.model === null)}${models.map((m) => opt(m, m, i.model === m)).join('')}</select></label>
<label><span>Budget a month, USD</span><input class="field" type="number" min="0" step="1" name="budget" value="${i.budget ?? ''}" placeholder="No budget of its own"></label>
<label><span>Guidance</span><textarea class="field" name="guidance" rows="3" maxlength="4000">${escapeHtml(i.guidance)}</textarea></label>
<button class="btn sm primary" type="submit">Save</button></form></details>`;
}

export interface JobsModel extends SettingsFrame {
  readonly installs: readonly MeteredInstall[];
  readonly catalog: boolean;
  readonly error?: string;
  readonly me: string;
  /** The workspaces the reader owns, by slug: their workspace jobs and their stop. */
  readonly owns: ReadonlySet<string>;
  readonly stopped: ReadonlySet<string>;
  readonly settings: JobSettings;
  /** What the runtime's consent page said, when the reader came back from it. */
  readonly consent?: { readonly how: string; readonly reason: string; readonly template?: string };
}

function consentNote(c: JobsModel['consent']): string {
  if (!c) return '';
  if (c.how === 'granted') return `<p class="st-note st-ok" role="status">${escapeHtml(c.template ?? 'The job')} is on for you.</p>`;
  return `<p class="st-note st-over" role="alert">${escapeHtml(c.template ?? 'The job')} stays off: ${escapeHtml(c.reason)}.</p>`;
}

/** The switches, settings, and stop on the page, through the jobs API. */
const JOBS_SCRIPT = `document.addEventListener('click',function(e){var v=e.target.closest('[data-job-values] button');if(v){var g=v.parentNode,on=v.getAttribute('aria-pressed')!=='true',left=g.querySelectorAll('[aria-pressed=true]').length;if(!on&&left<2){vtSay('Keep at least one.');return}v.setAttribute('aria-pressed',String(on));var vals={},pk=[];g.querySelectorAll('[aria-pressed=true]').forEach(function(x){pk.push(x.getAttribute('data-value'))});vals[g.getAttribute('data-setting')]=pk;var vb={values:vals},vp=g.getAttribute('data-person');if(vp)vb.person=vp;
vtSend('PUT','/api/v1/installs/'+encodeURIComponent(g.getAttribute('data-job-values'))+'/values',vb).catch(function(x){v.setAttribute('aria-pressed',String(!on));vtSay(x.message||'That did not change.')});return}var s=e.target.closest('[data-job-switch]');if(s){var on=s.getAttribute('aria-checked')!=='true',b={on:on},p=s.getAttribute('data-person');if(p)b.person=p;s.disabled=true;
vtSend('POST','/api/v1/installs/'+encodeURIComponent(s.getAttribute('data-job-switch'))+'/switch',b).then(function(j){if(j.consent){location.href=j.consent;return}location.reload()}).catch(function(x){s.disabled=false;vtSay(x.message||'That did not change.')});return}
var r=e.target.closest('[data-job-run]');if(r){r.disabled=true;vtSend('POST','/api/v1/installs/'+encodeURIComponent(r.getAttribute('data-job-run'))+'/run',{}).then(function(j){vtSay(j.held?'Held back: '+j.held:'Started. Its work shows on your Desk when it is done.');r.disabled=false}).catch(function(x){r.disabled=false;vtSay(x.message||'That did not start.')});return}
var h=e.target.closest('[data-job-stop]');if(h){h.disabled=true;vtSend('PUT','/api/v1/workspaces/'+encodeURIComponent(h.getAttribute('data-job-stop'))+'/jobs',{stopped:h.getAttribute('data-stopped')!=='true'}).then(function(){location.reload()}).catch(function(x){h.disabled=false;vtSay(x.message||'That did not change.')})}});
document.addEventListener('submit',function(e){var f=e.target.closest('[data-job-settings]');if(!f)return;e.preventDefault();var o={acts:f.acts.value,model:f.model.value||null,budget:f.budget.value===''?null:Number(f.budget.value),guidance:f.guidance.value};
vtSend('PATCH','/api/v1/installs/'+encodeURIComponent(f.getAttribute('data-job-settings')),o).then(function(){location.reload()}).catch(function(x){vtSay(x.message||'That did not save.')})});`;

export function jobsHtml(m: JobsModel): string {
  const scale = Math.max(1, ...m.installs.map((i) => i.meter?.month ?? 0));
  const mine = m.installs.filter((i) => i.mode === 'personal' && i.people.some((x) => x.address === m.me));
  const owned = m.installs.filter((i) => i.mode === 'workspace' && m.owns.has(i.workspace));
  const personal = mine.map((i) => {
    const me = i.people.find((x) => x.address === m.me)!;
    const who = me.on ? (me.by && me.by !== m.me ? `Turned on for you by ${escapeHtml(me.by)}` : 'On') : me.by && me.by !== m.me ? `Turned off for you by ${escapeHtml(me.by)}` : 'Off';
    const own = i.meter?.people.get(m.me);
    return `<div class="st-tr"><div class="st-td"><span class="st-who"><b>${escapeHtml(i.template)}</b><small>Works for you in ${escapeHtml(i.workspace)}; ${escapeHtml(triggerWords(i.trigger))}, and ${actsWords(i.acts)}.</small><small>${who}${i.stopped ? '; the workspace stopped its jobs' : ''}.</small>${pills(i, me.values)}</span></div>${meter({ ...i, meter: i.meter ? { ...i.meter, month: own?.spent ?? 0, runs: own?.runs ?? 0 } : null }, m.catalog, scale)}<div class="st-td end">${run(me.on && !i.stopped, `${i.template} for you`, i.id)}${sw(me.on, `${i.template} for you`, i.id)}</div></div>`;
  });
  const workspace = owned.map((i) => {
    const who = i.on ? `On since ${escapeHtml((i.at ?? '').slice(0, 10))}, by ${escapeHtml(i.by ?? '')}` : 'Off';
    return `<div class="st-tr"><div class="st-td"><span class="st-who"><b>${escapeHtml(i.template)}</b><small>Works on ${escapeHtml(i.workspace)}; ${escapeHtml(triggerWords(i.trigger))}, and ${actsWords(i.acts)}.</small><small>${who}${i.stopped ? '; stopped with every job here' : ''}.</small>${pills(i, i.values)}${settingsForm(i, m.settings.models)}</span></div>${meter(i, m.catalog, scale)}<div class="st-td end">${run(i.on && !i.stopped, `${i.template} in ${i.workspace}`, i.id)}${sw(i.on, `${i.template} in ${i.workspace}`, i.id)}</div></div>`;
  });
  const stops = [...m.owns].filter((slug) => m.installs.some((i) => i.workspace === slug)).map((slug) => {
    const held = m.stopped.has(slug);
    return `<div class="st-row"><div class="st-lab"><b>${escapeHtml(slug)}</b><small>${held ? 'Every job here is stopped. Nothing fires until you let them run.' : 'Stops every job here at once, without touching each switch.'}</small></div><div class="st-ctl"><button class="btn sm${held ? ' primary' : ''}" type="button" data-job-stop="${escapeHtml(slug)}" data-stopped="${held}">${held ? 'Let jobs run again' : 'Stop every job'}</button></div></div>`;
  });
  const tbl = (rows: string[]): string => `<div class="st-tbl" style="--cols:minmax(0,1.6fr) minmax(0,1fr) 72px">${rows.join('')}</div>`;
  const body = `${pageHeader({ tile: { form: 'icon', icon: 'play' }, title: 'Your jobs', sub: ['Agent jobs an admin installed for you or in a space you own. Nothing runs until you turn it on.'] })}
${consentNote(m.consent)}${m.error ? `<p class="st-note st-over">The meter could not be read: ${escapeHtml(m.error)}.</p>` : ''}
<section class="st-sec" id="for-you" aria-labelledby="h-for-you"><div class="st-h"><h2 id="h-for-you">Jobs for you</h2><p>Each works for you alone. Only you turn it on; a job that acts as you asks your sign-in first.</p></div>${personal.length ? tbl(personal) : '<p class="st-note st-pad">No job is installed for you yet. An admin installs one when you ask.</p>'}</section>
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
<label><span>Template</span><select class="field" name="template" required>${t.templates.map((x) => `<option value="${escapeHtml(x.name)}">${escapeHtml(x.title)} (${x.mode} job${x.actsAsPerson ? ', acts as the person' : ''})</option>`).join('')}</select></label>
<label><span>Workspace</span><select class="field" name="workspace" required>${m.targets.map((w) => `<option value="${escapeHtml(w.slug)}">${escapeHtml(w.name)}</option>`).join('')}</select></label>
<label><span>People it serves, for a personal job</span><input class="field" name="people" placeholder="Addresses, comma between"></label>
<label><span>The request it answers</span><input class="field" name="request" placeholder="Item key, such as REQ-12"></label>
<button class="btn sm primary" type="submit">Install, off</button></form>
<form class="st-jf" data-job-rule>
<label><span>Template</span><select class="field" name="template" required>${t.templates.map((x) => `<option value="${escapeHtml(x.name)}">${escapeHtml(x.title)}${x.fits.length ? ` (fits ${escapeHtml(x.fits.join(', '))})` : ''}</option>`).join('')}</select></label>
<label><span>Into every workspace of a kind</span><input class="field" name="fit" required placeholder="personal, team, program, program:KEY, scope:KEY"></label>
<button class="btn sm primary" type="submit">Install into each, off</button></form>`;
  const rules = m.rules.map((r) => `<div class="st-tr"><div class="st-td"><span class="st-who"><b>${escapeHtml(r.template)}</b><small>Into ${escapeHtml(fitWords(r.fit))}, now and as each is made.</small><small>Since ${escapeHtml(r.madeAt.slice(0, 10))}.</small></span></div><div class="st-td end">${act('Remove', 'DELETE', `/api/v1/jobs/rules/${encodeURIComponent(r.id)}`, undefined, 'danger', `Remove ${r.template} from ${fitWords(r.fit)}? The installs it made go too.`)}</div></div>`);
  const rows = m.installs.map((i) => {
    const status = i.mode === 'workspace' ? (i.on ? `On, by ${escapeHtml(i.by ?? '')}` : 'Off') : `On for ${i.people.filter((x) => x.on).length} of the ${i.people.length} it serves: ${i.people.map((x) => `${escapeHtml(x.address)}${x.on ? ' (on)' : ''}`).join(', ')}`;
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
