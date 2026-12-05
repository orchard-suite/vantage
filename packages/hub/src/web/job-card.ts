/**
 * One job as a row (VAN-3112): what it is, its meter, and its acts. Your
 * jobs and each space's Jobs page build on the same rows, so a job reads
 * the same wherever it shows.
 */
import type { Values } from '../jobs/fit.ts';
import type { MeteredInstall } from '../jobs/view.ts';
import type { JobTrigger } from '../jobs/install.ts';
import type { LastRun } from '../jobs/last-run.ts';
import { whenText } from '../day.ts';
import { escapeHtml } from './html.ts';
import { plural } from './library.ts';
import { money } from './admin-spend.ts';
import { itemUrl } from './work-views.ts';

export const usd = (amount: number): string => money({ currency: 'USD', amount });

/** What fires a job, in words. */
export function triggerWords(t: JobTrigger, you = true): string {
  if (t.on === 'stale') return 'runs once for each change that leaves approved work here stale';
  if (t.on === 'journal') return you ? 'runs once a day after you write in your journal' : 'runs once a day after its person writes in their journal';
  if (t.on === 'schedule') return `runs on the schedule ${t.cron} when something changed`;
  if (t.on === 'times') return `runs at the times ${you ? 'you pick' : 'its person picks'}${t.each ? '' : ' when something changed'}`;
  return `runs when items are ${t.events.join(', ')}${t.kinds?.length ? ` (${t.kinds.join(', ')})` : ''}`;
}

export const actsWords = (a: MeteredInstall['acts']): string => (a === 'do' ? 'makes changes where the policy allows' : 'suggests changes for a person to accept');

/** The meter beside a switch: with a budget, spent in its window against it (VAN-3119); without, spent this month. Then runs, and the fires held back. */
export function meter(i: MeteredInstall, catalog: boolean, scale: number): string {
  const m = i.meter;
  const spent = i.budget ? (i.spent ?? 0) : (m?.month ?? 0);
  const of = i.budget?.amount ?? scale;
  const pct = of > 0 ? Math.min(100, (spent / of) * 100) : 0;
  const over = i.budget !== null && spent >= i.budget.amount;
  const lines = [
    catalog ? `${plural(m?.runs ?? 0, 'run')}${m?.failed ? `, ${m.failed} failed` : ''}${m?.unpriced ? `, ${m.unpriced} not priced` : ''}` : 'No catalog to meter it',
    i.counts.held ? `${plural(i.counts.held, 'fire')} held back: ${escapeHtml(i.counts.holds[0]?.why ?? '')}` : '',
    i.counts.refused ? `${plural(i.counts.refused, 'fire')} the runtime refused${i.counts.refusals[0] ? `: ${escapeHtml(i.counts.refusals[0].why)}` : ''}` : '',
    i.counts.changes ? `${plural(i.counts.changes, 'change')} here, ${i.counts.undone} undone; ${i.counts.accepted} accepted, ${i.counts.declined} declined` : '',
    i.counts.verdicts ? `${plural(i.counts.verdicts, 'verdict')} that stale work still holds, ${i.counts.overturned} overturned by a person` : '',
    ...i.counts.people.map(personRun),
  ].filter(Boolean);
  return `<div class="st-td" data-l="${i.budget ? `Last ${escapeHtml(i.budget.per)}` : 'This month'}"><span class="st-jmeter"><span class="st-jsum"><span class="st-num${over ? ' st-over' : ''}">${escapeHtml(usd(spent))}${i.budget !== null ? ` of ${escapeHtml(usd(i.budget.amount))} per ${escapeHtml(i.budget.per)}` : ''}</span><span class="st-meter" aria-hidden="true"><i style="width:${pct.toFixed(1)}%"></i></span></span>${lines.map((l) => `<small>${l}</small>`).join('')}</span></div>`;
}

/** A person's last run, counted: what it moved and made for them, and what they undid or dismissed. */
export const personRun = (r: MeteredInstall['counts']['people'][number]): string =>
  `Last run for ${escapeHtml(r.address)}, <time datetime="${escapeHtml(r.at)}">${escapeHtml(whenText(r.at))}</time>: ${r.moved} moved, ${r.made} made; ${r.undone} undone, ${r.dismissed} dismissed`;

export const sw = (on: boolean, label: string, id: string, person?: string): string =>
  `<button type="button" role="switch" class="switch" aria-checked="${on}" aria-label="${escapeHtml(label)}" data-job-switch="${escapeHtml(id)}"${person ? ` data-person="${escapeHtml(person)}"` : ''}></button>`;

/** Runs a job that is on once, now, by hand. */
export const run = (on: boolean, label: string, id: string): string => (on ? `<button type="button" class="btn sm" data-job-run="${escapeHtml(id)}" aria-label="Run ${escapeHtml(label)} now">Run now</button>` : '');

/** The values picked for each setting its template offers (VAN-3112): a pill per choice, any mix, at least one. */
export function pills(i: MeteredInstall, values: Values, person?: string): string {
  return i.options
    .map((o) => {
      const picked = values[o.name] ?? [];
      const buttons = o.choices.map((c) => `<button type="button" aria-pressed="${picked.includes(c.name)}" data-value="${escapeHtml(c.name)}">${escapeHtml(c.name)}${c.at ? ` <small>${escapeHtml(c.at)}</small>` : ''}</button>`).join('');
      return `<div class="st-jp"><span>${escapeHtml(o.name)}</span><div class="whoseg" role="group" aria-label="${escapeHtml(`${i.template}: ${o.name}`)}" data-job-values="${escapeHtml(i.id)}" data-setting="${escapeHtml(o.name)}"${person ? ` data-person="${escapeHtml(person)}"` : ''}>${buttons}</div></div>`;
    })
    .join('');
}

/** The settings a workspace job's owner changes: how it acts, its model, its budget, and its guidance. */
export function settingsForm(i: MeteredInstall, models: readonly string[]): string {
  const opt = (v: string, label: string, on: boolean): string => `<option value="${escapeHtml(v)}"${on ? ' selected' : ''}>${escapeHtml(label)}</option>`;
  return `<details class="st-jm"><summary>How it acts</summary><form class="st-jf" data-job-settings="${escapeHtml(i.id)}">
<label><span>Acts</span><select class="field" name="acts">${opt('suggest', 'Suggests changes', i.acts === 'suggest')}${opt('do', 'Makes changes', i.acts === 'do')}</select></label>
<label><span>Model</span><select class="field" name="model">${opt('', "The template's own", i.model === null)}${models.map((m) => opt(m, m, i.model === m)).join('')}</select></label>
<label><span>Budget, USD</span><input class="field" type="number" min="0" step="1" name="budget" value="${i.budget?.amount ?? ''}" placeholder="No budget of its own"></label>
<label><span>Per</span><input class="field" name="per" value="${escapeHtml(i.budget?.per ?? '30d')}" pattern="[1-9][0-9]{0,3}[dh]" title="Whole days or hours, such as 7d or 36h"></label>
<label><span>Guidance</span><textarea class="field" name="guidance" rows="3" maxlength="4000">${escapeHtml(i.guidance)}</textarea></label>
<button class="btn sm primary" type="submit">Save</button></form></details>`;
}


/** The switches, settings, and stop on the page, through the jobs API. */
export const JOBS_SCRIPT = `document.addEventListener('click',function(e){var v=e.target.closest('[data-job-values] button');if(v){var g=v.parentNode,on=v.getAttribute('aria-pressed')!=='true',left=g.querySelectorAll('[aria-pressed=true]').length;if(!on&&left<2){vtSay('Keep at least one.');return}v.setAttribute('aria-pressed',String(on));var vals={},pk=[];g.querySelectorAll('[aria-pressed=true]').forEach(function(x){pk.push(x.getAttribute('data-value'))});vals[g.getAttribute('data-setting')]=pk;var vb={values:vals},vp=g.getAttribute('data-person');if(vp)vb.person=vp;
vtSend('PUT','/api/v1/installs/'+encodeURIComponent(g.getAttribute('data-job-values'))+'/values',vb).catch(function(x){v.setAttribute('aria-pressed',String(!on));vtSay(x.message||'That did not change.')});return}var s=e.target.closest('[data-job-switch]');if(s){var on=s.getAttribute('aria-checked')!=='true',b={on:on},p=s.getAttribute('data-person');if(p)b.person=p;s.disabled=true;
vtSend('POST','/api/v1/installs/'+encodeURIComponent(s.getAttribute('data-job-switch'))+'/switch',b).then(function(){location.reload()}).catch(function(x){s.disabled=false;vtSay(x.message||'That did not change.')});return}
var r=e.target.closest('[data-job-run]');if(r){r.disabled=true;vtSend('POST','/api/v1/installs/'+encodeURIComponent(r.getAttribute('data-job-run'))+'/run',{}).then(function(j){vtSay(j.held?'Held back: '+j.held:'Started. Its work shows on your Desk when it is done.');r.disabled=false}).catch(function(x){r.disabled=false;vtSay(x.message||'That did not start.')});return}
var h=e.target.closest('[data-job-stop]');if(h){h.disabled=true;vtSend('PUT','/api/v1/workspaces/'+encodeURIComponent(h.getAttribute('data-job-stop'))+'/jobs',{stopped:h.getAttribute('data-stopped')!=='true'}).then(function(){location.reload()}).catch(function(x){h.disabled=false;vtSay(x.message||'That did not change.')})}});
document.addEventListener('submit',function(e){var f=e.target.closest('[data-job-settings]');if(!f)return;e.preventDefault();var o={acts:f.acts.value,model:f.model.value||null,budget:f.budget.value===''?null:{amount:Number(f.budget.value),per:f.per.value||'30d'},guidance:f.guidance.value};
vtSend('PATCH','/api/v1/installs/'+encodeURIComponent(f.getAttribute('data-job-settings')),o).then(function(){location.reload()}).catch(function(x){vtSay(x.message||'That did not save.')})});`;

/** The last time it fired, how it went, and the items it made; nothing before its first. */
export function lastRunLine(l: LastRun | undefined): string {
  if (!l) return '<small>It has not run yet.</small>';
  const how = l.refused ? `the runtime refused it: ${escapeHtml(l.refused)}` : l.held ? `held back: ${escapeHtml(l.held)}` : escapeHtml(l.state);
  const when = `<time datetime="${escapeHtml(l.at)}">${escapeHtml(whenText(l.at))}</time>`;
  const made = l.made.length ? `; made ${l.made.map((m) => `<a href="${escapeHtml(itemUrl(m.workspace, m.key))}">${escapeHtml(m.key)}</a>`).join(', ')}${l.more ? ` and ${l.more} more` : ''}` : '';
  return `<small class="st-jlast">Last run ${l.page ? `<a href="/runs/${encodeURIComponent(l.run)}">${when}</a>` : when}, ${how}${made}.</small>`;
}

/** A personal job as its person sees it: their own switch, their picks, and what they spent. */
export function personalRow(i: MeteredInstall, me: string, catalog: boolean, scale: number, last?: LastRun): string {
  const mine = i.people.find((x) => x.address === me)!;
  const who = mine.on ? (mine.by && mine.by !== me ? `Turned on for you by ${escapeHtml(mine.by)}` : 'On') : mine.by && mine.by !== me ? `Turned off for you by ${escapeHtml(mine.by)}` : 'Off';
  const own = i.meter?.people.get(me);
  return `<div class="st-tr"><div class="st-td"><span class="st-who"><b>${escapeHtml(i.template)}</b><small>Works for you in ${escapeHtml(i.workspace)}; ${escapeHtml(triggerWords(i.trigger))}, and ${actsWords(i.acts)}.</small><small>${who}${i.stopped ? '; the workspace stopped its jobs' : ''}${mine.waits ? '; it starts after your next visit to the hub' : ''}.</small>${lastRunLine(last)}${pills(i, mine.values)}</span></div>${meter({ ...i, meter: i.meter ? { ...i.meter, month: own?.spent ?? 0, runs: own?.runs ?? 0 } : null }, catalog, scale)}<div class="st-td end">${run(mine.on && !i.stopped, `${i.template} for you`, i.id)}${sw(mine.on, `${i.template} for you`, i.id)}</div></div>`;
}

/** A workspace job: its owner (or an admin) holds the switch, Run now, and how it acts; anyone else reads it. */
export function workspaceRow(i: MeteredInstall, opts: { readonly holds: boolean; readonly models: readonly string[]; readonly catalog: boolean; readonly scale: number; readonly last?: LastRun | undefined }): string {
  const who = i.on ? `On since ${escapeHtml((i.at ?? '').slice(0, 10))}, by ${escapeHtml(i.by ?? '')}` : 'Off';
  const acts = opts.holds ? `${run(i.on && !i.stopped, `${i.template} in ${i.workspace}`, i.id)}${sw(i.on, `${i.template} in ${i.workspace}`, i.id)}` : `<span class="st-num">${i.on ? 'On' : 'Off'}</span>`;
  return `<div class="st-tr"><div class="st-td"><span class="st-who"><b>${escapeHtml(i.template)}</b><small>Works on ${escapeHtml(i.workspace)}; ${escapeHtml(triggerWords(i.trigger))}, and ${actsWords(i.acts)}.</small><small>${who}${i.stopped ? '; stopped with every job here' : ''}.</small>${lastRunLine(opts.last)}${opts.holds ? `${pills(i, i.values)}${settingsForm(i, opts.models)}` : ''}</span></div>${meter(i, opts.catalog, opts.scale)}<div class="st-td end">${acts}</div></div>`;
}
