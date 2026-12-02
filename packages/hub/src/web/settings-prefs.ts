/**
 * Preferences at /settings/preferences: how the hub looks and behaves for
 * the reader, saved to their account so it follows them to every device
 * (prefs/model.ts; the look itself stays on the account, theme.ts). Each
 * row says which value applies: the reader's own (with a way back), the
 * default an admin set for everyone, or the hub's built-in one; the
 * samples under a row change as the reader picks. Their deputy, who rules
 * in their place while they are away, closes the page. An admin switches
 * the page to the organization's defaults (`?tier=organization`), where
 * the same rows set what everyone who never chose follows.
 */
import type { Prefs, PrefName } from '../prefs/model.ts';
import type { PrefSource } from '../prefs/repo.ts';
import type { ReaderTheme } from '../theme.ts';
import type { Row } from '../tracking/read.ts';
import { DEPUTY_SCRIPT, type MyDeputy } from './account-deputies.ts';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { agentFace, keyChip, menuButton, pageHeader, personLine, segmented } from './grammar.ts';
import { ring } from './marks.ts';
import { dayOf } from '../day.ts';
import { settingsPage, type SettingsFrame } from './settings-nav.ts';
import { readerZone } from './prefs-script.ts';

export interface PrefsModel extends SettingsFrame {
  /** Which layer the page edits: the reader's own, or (an admin's) the organization's defaults. */
  readonly tier: 'you' | 'organization';
  /** The values that apply on this tier, and where each comes from. */
  readonly prefs: Prefs;
  readonly sources: Readonly<Record<PrefName, PrefSource>>;
  /** The estate's own zone (TIME_ZONE), which 'hub' names. */
  readonly hubZone: string;
  readonly theme: ReaderTheme;
  /** The spaces a start page may name. */
  readonly spaces: readonly { readonly slug: string; readonly name: string }[];
  /** Up to two of the reader's items, the density sample. */
  readonly sample: readonly Row[];
  readonly deputies: readonly MyDeputy[];
}

const SECTIONS: readonly (readonly [string, string])[] = [
  ['Appearance', 'appearance'],
  ['Language and time', 'time'],
  ['Keyboard', 'keys'],
  ['While you are away', 'away'],
];

/** Which value a row follows, with the way back from the reader's own (or, on the organization's tier, from the default an admin set). */
function mark(m: PrefsModel, name: PrefName): string {
  const from = m.sources[name];
  if (m.tier === 'organization') return from === 'organization' ? `<span class="st-yours">set for everyone <button type="button" data-pref-reset="${name}">Use the built-in</button></span>` : '<span class="st-def">built-in</span>';
  if (from === 'yours') return `<span class="st-yours">yours <button type="button" data-pref-reset="${name}">Use the default</button></span>`;
  return from === 'organization' ? '<span class="st-def st-org">set for everyone</span>' : '<span class="st-def">default</span>';
}

/** Zones offered beside the hub's and the device's: one or more for each part of the world. */
const ZONES = ['America/Los_Angeles', 'America/Denver', 'America/Phoenix', 'America/Chicago', 'America/New_York', 'America/Halifax', 'America/Anchorage', 'Pacific/Honolulu', 'America/Mexico_City', 'America/Bogota', 'America/Sao_Paulo', 'America/Argentina/Buenos_Aires', 'Europe/London', 'Europe/Dublin', 'Europe/Lisbon', 'Europe/Paris', 'Europe/Berlin', 'Europe/Madrid', 'Europe/Rome', 'Europe/Amsterdam', 'Europe/Stockholm', 'Europe/Warsaw', 'Europe/Athens', 'Europe/Helsinki', 'Europe/Istanbul', 'Africa/Lagos', 'Africa/Cairo', 'Africa/Johannesburg', 'Africa/Nairobi', 'Asia/Dubai', 'Asia/Karachi', 'Asia/Kolkata', 'Asia/Dhaka', 'Asia/Bangkok', 'Asia/Singapore', 'Asia/Shanghai', 'Asia/Hong_Kong', 'Asia/Tokyo', 'Asia/Seoul', 'Australia/Perth', 'Australia/Sydney', 'Pacific/Auckland', 'UTC'];

/** One row: the label with its mark and a line under it, and the control. */
function row(label: string, small: string, control: string, marked = ''): string {
  return `<div class="st-row"><div class="st-lab"><b>${label}${marked}</b>${small ? `<small>${small}</small>` : ''}</div><div class="st-ctl">${control}</div></div>`;
}

/** A segmented control that saves one preference. */
function pick(name: PrefName, label: string, options: readonly (readonly [string, string])[], current: string, extra = ''): string {
  return `<span class="st-pick" data-pref="${name}"${extra}>${segmented(label, options.map(([value, text]) => ({ label: text, value, pressed: value === current })))}</span>`;
}

function themeCard(t: ReaderTheme, on: ReaderTheme): string {
  const sk = (look: 'light' | 'dark', half = false): string => `<span class="sk st-skin-${look}${half ? ' half' : ''}"><i></i><i><b></b><b></b><b></b></i><i><b class="h"></b><b></b><b></b><b class="a"></b></i></span>`;
  const mini = t === 'system' ? sk('light') + sk('dark', true) : sk(t);
  const label = t === 'system' ? 'Auto<small>Follows your system</small>' : t === 'light' ? 'Light' : 'Dark';
  return `<button type="button" class="st-theme" data-theme-pick="${t}" aria-pressed="${t === on}"><span class="st-mini">${mini}</span><span class="lbl">${label}</span></button>`;
}

function sampleRows(m: PrefsModel): string {
  if (!m.sample.length) return '';
  const rows = m.sample.map((r) => {
    const by = r.agent ? `<span class="who-line">${agentFace(r.agent, r.run !== undefined, 'sm')}<span>${escapeHtml(r.agent)}</span></span>` : r.owner ? personLine(r.owner) : '';
    return `<div class="st-srow">${ring(r.class)}${keyChip(r.key, `/w/${encodeURIComponent(r.workspace)}/work/${encodeURIComponent(r.key)}`)}<span>${escapeHtml(r.title)}</span><span>${by}</span></div>`;
  });
  return `<div class="st-sample" id="st-sample"${m.prefs['look.density'] === 'compact' ? ' data-density="compact"' : ''}><div class="cap">A sample, from your work</div>${rows.join('')}</div>`;
}

const DATE_FORMS: readonly (readonly [Prefs['dates.form'], string])[] = [
  ['relative', 'Relative'],
  ['month', 'Month and day'],
  ['year', 'Year first'],
  ['day', 'Day first'],
];

function appearance(m: PrefsModel): string {
  const p = m.prefs;
  const start = menuButton({
    label: 'The Desk',
    ariaLabel: 'Start page',
    items: [{ label: 'The Desk', value: 'desk', checked: p['start.page'] === 'desk' }, ...m.spaces.map((s) => ({ label: s.name, value: `space:${s.slug}`, checked: p['start.page'] === `space:${s.slug}` }))],
  });
  const showHide = (name: PrefName, label: string, current: string): string => pick(name, label, [['show', 'Show'], ['hide', 'Hide']], current, ' data-reload');
  const badged = (name: PrefName, label: string, current: string): string => pick(name, label, [['show', 'Show'], ['badged', 'When badged'], ['hide', 'Hide']], current, ' data-reload');
  const you = m.tier === 'you';
  return `<section class="st-sec st-anchor" id="appearance" aria-labelledby="h-appearance"><div class="st-h"><h2 id="h-appearance">Appearance</h2></div>
${you ? `${row('Theme', 'Auto follows your system: light by day, dark by night.', '', m.theme === 'system' ? '<span class="st-def">default</span>' : '<span class="st-yours">yours <button type="button" data-theme-pick="system">Use the default</button></span>')}
<div class="st-themes" role="group" aria-label="Theme">${(['system', 'light', 'dark'] as const).map((t) => themeCard(t, m.theme)).join('')}</div>` : ''}
${row('Density', 'Comfortable rows are 40px tall, compact rows 28px. Lists across the hub follow it on a wide screen.', pick('look.density', 'Density', [['comfortable', 'Comfortable'], ['compact', 'Compact']], p['look.density']), mark(m, 'look.density'))}
${sampleRows(m)}
${row('Start page', 'What opens when you come to Vantage from a bookmark or a typed address, on any device.', `<span class="st-pick" data-pref="start.page">${start}</span>`, mark(m, 'start.page'))}
${row('Spaces panel', `Open or folded when a page opens.<span class="st-hint"> <kbd>[</kbd> folds it anywhere.</span>`, pick('spaces.open', 'Spaces panel', [['true', 'Open'], ['false', 'Folded']], String(p['spaces.open']), ' data-kind="bool" data-reload'), mark(m, 'spaces.open'))}
${row(`${ico('desk', 14)}Desk in the rail`, 'When badged shows it only while something waits on you.', badged('rail.desk', 'Desk in the rail', p['rail.desk']), mark(m, 'rail.desk'))}
${row(`${ico('floor', 14)}Floor in the rail`, 'When badged shows it only while one of your agents is at work.', badged('rail.floor', 'Floor in the rail', p['rail.floor']), mark(m, 'rail.floor'))}
${row(`${ico('book', 14)}Library in the rail`, '', showHide('rail.library', 'Library in the rail', p['rail.library']), mark(m, 'rail.library'))}
${row(`${ico('star', 14)}Starred in the Spaces panel`, '', showHide('panel.starred', 'Starred in the Spaces panel', p['panel.starred']), mark(m, 'panel.starred'))}
</section>`;
}

function time(m: PrefsModel, now: number): string {
  const p = m.prefs;
  const at = m.sample[0]?.updated;
  const iso = at && !Number.isNaN(Date.parse(at)) ? new Date(at).toISOString() : new Date(now).toISOString();
  const forms = DATE_FORMS.map(([v, label]) => `<button type="button" data-date="${v}" aria-pressed="${v === p['dates.form']}"><b>${label}</b><span data-example="${v}"></span></button>`).join('');
  const what = m.sample[0] ? `${keyChip(m.sample[0].key, `/w/${encodeURIComponent(m.sample[0].workspace)}/work/${encodeURIComponent(m.sample[0].key)}`)}<span>last changed</span>` : '<span>This page opened</span>';
  return `<section class="st-sec st-anchor" id="time" aria-labelledby="h-time"><div class="st-h"><h2 id="h-time">Language and time</h2></div>
${row('Dates', 'Pick the form you read fastest. Every time the hub draws follows it.', '', mark(m, 'dates.form'))}
<div class="st-ex" role="group" aria-label="Dates" data-iso="${escapeHtml(iso)}" data-zone="${escapeHtml(readerZone(p, m.hubZone))}">${forms}</div>
<div class="st-live">${what}<b><time datetime="${escapeHtml(iso)}" data-keep id="st-when">${escapeHtml(dayOf(new Date(iso)))}</time></b><span>by</span><span id="st-name">${personLine(m.user.email ?? m.user.name)}</span></div>
${row('Clock', 'For times of day.', pick('dates.clock', 'Clock', [['12', '12 hour'], ['24', '24 hour']], p['dates.clock']), mark(m, 'dates.clock'))}
${row('Time zone', `Every time the hub shows reads in it. The hub's own is ${escapeHtml(m.hubZone)}; a due day stays the day it names.`, `<span class="st-pick" data-pref="time.zone" data-reload>${menuButton({ label: "The hub's zone", ariaLabel: 'Time zone', items: [{ label: `The hub's zone, ${m.hubZone}`, value: 'hub', checked: p['time.zone'] === 'hub' }, { label: "Your device's zone", value: 'device', checked: p['time.zone'] === 'device' }, ...[...new Set([...ZONES, ...(p['time.zone'] === 'hub' || p['time.zone'] === 'device' ? [] : [p['time.zone']])])].map((z) => ({ label: z.replace(/_/g, ' '), value: z, checked: p['time.zone'] === z }))] })}</span>`, mark(m, 'time.zone'))}
${row('Week starts', 'For calendars, such as a journal month.', pick('week.start', 'Week starts', [['monday', 'Monday'], ['sunday', 'Sunday']], p['week.start']), mark(m, 'week.start'))}
${row('Names', 'How people read in rows and on the Desk. Headers keep the full name.', pick('names.show', 'Names', [['full', 'Full name'], ['first', 'First name'], ['face', 'Face only']], p['names.show']), mark(m, 'names.show'))}
</section>`;
}

function keys(m: PrefsModel): string {
  const on = m.prefs['keys.hints'];
  return `<section class="st-sec st-anchor st-keys" id="keys" aria-labelledby="h-keys"><div class="st-h"><h2 id="h-keys">Keyboard</h2></div>
${row('Show key hints', 'Puts the key beside each act, like the buttons below. The keys work either way.', `<button type="button" class="switch" role="switch" aria-checked="${on}" aria-label="Show key hints" data-pref="keys.hints"></button>`, mark(m, 'keys.hints'))}
<div class="st-pad st-hint"><span class="btn sm">Search<kbd>⌘K</kbd></span> <span class="btn sm">New<kbd>C</kbd></span> <span class="btn sm">Fold the panel<kbd>[</kbd></span></div>
</section>`;
}

function away(m: PrefsModel): string {
  const list = m.deputies.map((d) => `<div class="st-tr"><div class="st-td">${personLine(d.deputy)}</div><div class="st-td" data-l="Until">Until ${escapeHtml(d.until)}</div><div class="st-td end"><button class="btn sm" type="button" data-revoke="${escapeHtml(d.deputy)}" data-what="deputies">End</button></div></div>`).join('');
  return `<section class="st-sec st-anchor" id="away" aria-labelledby="h-away"><div class="st-h"><h2 id="h-away">While you are away</h2><p>A deputy accepts and declines decision records in your place, wherever you rule them, until the day you pick. Each record's history says they ruled for you.</p></div>
<form class="st-make" data-deputy><label class="sr-only" for="dp-who">Deputy</label><input class="field" id="dp-who" name="deputy" maxlength="200" placeholder="Their address, like dana@example.com" autocomplete="off" required><label class="sr-only" for="dp-until">Last day</label><input class="field" id="dp-until" name="until" type="date" min="${dayOf()}" required><button class="btn primary">Name a deputy</button><p class="st-note bad" role="alert" hidden></p></form>
${list ? `<div class="st-tbl" style="--cols:minmax(0,1fr) 160px 80px">${list}</div>` : '<p class="st-note st-pad">No deputy.</p>'}
</section>`;
}

/** The samples follow each pick at once: density on the rows, the date form and clock on the record line, names on the face line. */
const SCRIPT = `(function(){var ex=document.querySelector('.st-ex');if(ex){var iso=ex.getAttribute('data-iso'),zone=ex.getAttribute('data-zone'),sh=document.querySelector('.shell');
function clock(){return(sh.getAttribute('data-clock')||'12')==='24'}
function draw(){ex.querySelectorAll('[data-example]').forEach(function(s){var f=s.getAttribute('data-example');s.textContent=f==='relative'?'3h ago, Yesterday, Nov 28':vtTime(iso,f,clock(),zone)});var on=ex.querySelector('[aria-pressed=true]'),f=on?on.getAttribute('data-date'):'relative',w=document.getElementById('st-when');if(w)w.textContent=f==='relative'?w.getAttribute('data-rel')||w.textContent:vtTime(iso,f,clock(),zone)}
var w=document.getElementById('st-when');if(w)w.setAttribute('data-rel',w.textContent);draw();
ex.addEventListener('click',function(e){var b=e.target.closest('button[data-date]');if(!b)return;ex.querySelectorAll('button').forEach(function(x){x.setAttribute('aria-pressed',String(x===b))});var f=b.getAttribute('data-date');if(f==='relative')sh.removeAttribute('data-dates');else sh.setAttribute('data-dates',f);draw();vtSend('PUT',document.querySelector('[data-pref-api]').getAttribute('data-pref-api'),{'dates.form':f}).then(function(){vtSay('Saved.')}).catch(function(x){vtSay(x.message)})});
document.addEventListener('vt-pref',function(e){var n=e.detail.name,v=e.detail.value;if(n==='dates.clock'){if(v==='24')sh.setAttribute('data-clock','24');else sh.removeAttribute('data-clock');draw()}
if(n==='look.density'){var s=document.getElementById('st-sample');if(s)s.setAttribute('data-density',v);if(v==='compact')sh.setAttribute('data-density','compact');else sh.removeAttribute('data-density')}
if(n==='names.show'){var l=document.querySelector('#st-name .who-line>span:last-child'),full=document.querySelector('#st-name .avatar').getAttribute('title');if(l){l.className=v==='face'?'sr-only':'';l.textContent=v==='first'?full.split(/\\s+/)[0]:full}}})}})();`;

export function prefsHtml(m: PrefsModel): string {
  const now = m.now ?? Date.now();
  const org = m.tier === 'organization';
  const tiers = m.user.admin ? segmented('Which defaults', [{ label: 'For you', href: '/settings/preferences', pressed: !org }, { label: 'Default for everyone', href: '/settings/preferences?tier=organization', pressed: org }]) : '';
  const note = org
    ? `What you set here is the default for everyone who never chose their own, marked <span class="st-yours">set for everyone</span>. What you leave alone follows the hub's built-in default.`
    : `What you leave alone follows the default, marked <span class="st-def">default</span>, or <span class="st-def">set for everyone</span> where an admin chose one. What you change is marked <span class="st-yours">yours</span>, with a way back.`;
  const body = `<div data-pref-api="${org ? '/api/v1/admin/prefs' : '/api/v1/me/prefs'}" hidden></div>${pageHeader({ tile: { form: 'icon', icon: 'sun' }, title: org ? 'Default preferences' : 'Preferences', sub: [org ? 'What everyone in the organization starts with.' : 'How Vantage looks and behaves for you, saved to your account on every device.'], ...(tiers ? { actions: tiers } : {}) })}
<p class="st-tier">${ico('sliders', 14)}<span>${note}</span></p>
${appearance(m)}${time(m, now)}${keys(m)}${org ? '' : away(m)}`;
  return settingsPage(m, { title: org ? 'Default preferences' : 'Preferences', on: { account: 'preferences' }, body, sections: org ? SECTIONS.slice(0, 3) : SECTIONS, script: SCRIPT + (org ? '' : DEPUTY_SCRIPT) });
}
