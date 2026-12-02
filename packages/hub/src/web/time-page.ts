/**
 * The timesheet page (VAN-3095) at /time/<period>: a week the time
 * system's own way, one row per charge line (project, task, code, project
 * id, service item) with hours for each day Sunday to Saturday and totals,
 * the items and categories under each line as rows a person edits, planned
 * time beside logged, the hours each day expects with the short days
 * marked, what Vantage suggests from what the person held, copy from week,
 * and totals by program, and where its submission stands (VAN-3096),
 * with the act that submits it. A month shows its days, its lines, and its
 * programs. It draws what `timesheet/<period>` answers.
 */
import type { SheetThing } from '../time/text.ts';
import { periodText } from '../time/text.ts';
import { addDays, hoursText, rowName, weekOf, type Sheet, type SheetRow } from '../time/sheet.ts';
import type { Logged } from '../time/log.ts';
import { escapeHtml } from './html.ts';
import { keyChip, menuButton, pageHeader, segmented } from './grammar.ts';
import { clockOf } from '../day.ts';

/** The states that keep a week's cells shut: it waits on the time system, or the time system took it. */
const SHUT = ['submitted', 'accepted', 'approved'];

const STATE_WORDS: Readonly<Record<string, string>> = { submitted: 'Submitted, waiting for the time system', accepted: 'Accepted by the time system, waiting for approval', approved: 'Approved', rejected: 'Rejected' };

const attr = escapeHtml;
const h = (n: number): string => (n ? hoursText(n) : '');
const dayHead = (d: string): string => `<span>${new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })}</span><b>${new Date(`${d}T12:00:00Z`).getUTCDate()}</b>`;
const longDay = (d: string): string => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' });

/** Where the page for a period is, with the person when it is not the reader's own. */
export const timeHref = (period: string, person?: string): string => `/time/${encodeURIComponent(period)}${person ? `?person=${encodeURIComponent(person)}` : ''}`;

export interface TimeView {
  readonly t: SheetThing;
  /** The reader's own sheet, so its cells take changes. */
  readonly own: boolean;
  /** The organization sends weeks to its endpoint (VAN-3096). */
  readonly submitOn: boolean;
  /** The person's address, when it is someone else's sheet. */
  readonly person?: string;
  readonly today: string;
  /** The categories the organization defines, for adding a row. */
  readonly categories: readonly { readonly id: string; readonly name: string }[];
}

function entryLabel(e: Logged, s: Sheet): string {
  if (e.item) return `${keyChip(e.item)} <span class="ts-t">${escapeHtml(e.title ?? '')}</span>`;
  return `<span class="ts-t">${escapeHtml(s.categories.get(e.category!) ?? e.category!)}${e.program ? ` <em>on ${escapeHtml(e.program)}</em>` : ''}</span>`;
}

/** One item or category in a line, with a cell for each day. */
function entryRow(v: TimeView, r: SheetRow, slot: Logged, cells: readonly Logged[]): string {
  const s = v.t.sheet;
  const open = v.own && !SHUT.includes(v.t.submission?.status ?? '');
  const ident = slot.item ? `data-item="${attr(slot.item)}"` : `data-category="${attr(slot.category!)}"${slot.program ? ` data-program="${attr(slot.program)}"` : ''}`;
  const tds = s.days
    .map((d, i) => {
      const e = cells.find((x) => x.day === d);
      const val = e ? hoursText(e.hours) : '';
      const line = e?.line ?? r.ref ?? '';
      return `<td class="n${s.short[i] ? ' short' : ''}">${open ? `<input class="ts-in" inputmode="decimal" aria-label="${attr(`${slot.item ?? slot.category} on ${longDay(d)}`)}" value="${attr(val)}" data-day="${d}" ${ident}${line ? ` data-line="${attr(line)}"` : ''}${e?.note ? ` title="${attr(e.note)}"` : ''}>` : `<span${e?.note ? ` title="${attr(e.note)}"` : ''}>${val}</span>`}</td>`;
    })
    .join('');
  const total = cells.reduce((a, e) => a + e.hours, 0);
  return `<tr class="ts-entry"><td class="ts-name">${entryLabel(slot, s)}</td>${tds}<td class="n">${h(total)}</td><td class="n ts-plan"></td></tr>`;
}

/** A charge line's row and the entries under it. */
function lineRows(v: TimeView, r: SheetRow): string {
  const s = v.t.sheet;
  const l = r.line;
  const days = s.days.map((_, i) => `<td class="n${s.short[i] ? ' short' : ''}">${h(r.hours[i]!)}${r.planned[i] ? `<small>of ${hoursText(r.planned[i]!)}</small>` : ''}</td>`).join('');
  const pick = r.pick ? `<span class="ts-pick" title="${attr(`More than one line fits: ${r.pick.join(', ')}`)}">pick a line</span>` : '';
  const task = [l?.task, l?.code].filter(Boolean).join(' / ');
  const ids = [l?.['project-id'], l?.['service-item']].filter(Boolean).join(', ');
  const head = `<tr class="ts-line"><td class="ts-p"><b>${escapeHtml(l?.project ?? rowName(r, s.categories))}</b>${pick}${task ? `<span class="ts-task">${escapeHtml(task)}</span>` : ''}${ids ? `<span class="ts-ids">${escapeHtml(ids)}</span>` : ''}</td>${days}<td class="n"><b>${h(r.total)}</b></td><td class="n ts-plan">${h(r.plannedTotal)}</td></tr>`;
  const slots = new Map<string, Logged[]>();
  for (const e of r.entries) {
    const k = e.item ?? `${e.category}/${e.program ?? ''}`;
    slots.set(k, [...(slots.get(k) ?? []), e]);
  }
  return head + [...slots.values()].map((cells) => entryRow(v, r, cells[0]!, cells)).join('');
}

function weekGrid(v: TimeView): string {
  const s = v.t.sheet;
  const heads = s.days.map((d, i) => `<th class="n${s.short[i] ? ' short' : ''}${d === v.today ? ' today' : ''}">${dayHead(d)}</th>`).join('');
  const logged = s.days.map((_, i) => `<td class="n${s.short[i] ? ' short' : ''}">${hoursText(s.logged[i]!)}${s.short[i] ? '<small>short</small>' : ''}</td>`).join('');
  const expected = s.expected.map((x) => `<td class="n">${hoursText(x)}</td>`).join('');
  const body = s.rows.length ? s.rows.map((r) => lineRows(v, r)).join('') : `<tr><td colspan="${s.days.length + 3}" class="ts-none">Nothing logged this week.${v.own ? ' Add a row below, or confirm what Vantage suggests.' : ''}</td></tr>`;
  return `<div class="ts-scroll"><table class="ts-grid"><thead><tr><th>Charge line</th>${heads}<th class="n">Total</th><th class="n">Planned</th></tr></thead><tbody>${body}</tbody><tfoot><tr class="ts-sum"><td>Logged</td>${logged}<td class="n"><b>${hoursText(s.total)}</b></td><td class="n ts-plan">${h(s.plannedTotal)}</td></tr><tr class="ts-exp"><td>Expected</td>${expected}<td class="n">${hoursText(s.expectedTotal)}</td><td></td></tr></tfoot></table></div>`;
}

/** Where the week's submission stands, every state it went through, and the act that submits it. */
function statusBox(v: TimeView): string {
  const sub = v.t.submission;
  if (!sub && !v.submitOn) return '';
  const status = sub?.status ?? 'open';
  const can = v.own && v.submitOn && !SHUT.includes(status) && v.t.sheet.total > 0;
  const act = can ? `<button type="button" class="btn primary" data-submit>${status === 'rejected' ? 'Submit again' : 'Submit week'}</button>` : '';
  const head = sub ? `<b>${escapeHtml(STATE_WORDS[status] ?? status)}</b>${sub.reason ? `<span class="ts-reason">${escapeHtml(sub.reason)}</span>` : ''}${sub.ref ? `<span class="ts-ref">${escapeHtml(sub.ref)}</span>` : ''}` : `<b>Not submitted</b><span class="ts-reason">${v.t.sheet.total ? `${hoursText(v.t.sheet.total)} h ready to send to the time system` : 'Log time first, then submit it'}</span>`;
  const hist = sub ? `<ol class="ts-hist">${sub.history.map((h) => `<li class="st-${h.status}"><time datetime="${h.at}">${escapeHtml(clockOf(h.at))}</time> ${escapeHtml(h.status)}${h.reason ? `: ${escapeHtml(h.reason)}` : ''}</li>`).join('')}</ol>` : '';
  return `<section class="runs-box ts-status st-${status}"><div class="ts-bh"><div class="ts-st">${head}</div>${act}</div>${hist}</section>`;
}

function suggestionsBox(v: TimeView): string {
  const s = v.t.sheet;
  if (!v.own || !s.suggestions.length || SHUT.includes(v.t.submission?.status ?? '')) return '';
  const rows = s.suggestions
    .map((x) => `<li data-suggest data-day="${x.day}" data-item="${attr(x.item)}"><span class="ts-sd">${escapeHtml(longDay(x.day))}</span>${keyChip(x.item)}<span class="ts-t">${escapeHtml(x.title)}</span><span class="ts-why">held active ${Math.floor(x.minutes / 60)}h ${x.minutes % 60}m</span><input class="ts-in" inputmode="decimal" aria-label="${attr(`Hours for ${x.item} on ${longDay(x.day)}`)}" value="${hoursText(x.hours)}"><button type="button" class="btn" data-confirm>Confirm</button></li>`)
    .join('');
  return `<section class="runs-box"><div class="ts-bh"><h2>Suggested from what you held</h2><button type="button" class="btn primary" data-confirm-all>Confirm all</button></div><p class="runs-note">Nothing counts until you confirm it. Change the hours first if they are wrong.</p><ul class="ts-sug">${rows}</ul></section>`;
}

function addBox(v: TimeView): string {
  if (!v.own || SHUT.includes(v.t.submission?.status ?? '')) return '';
  const s = v.t.sheet;
  const today = s.days.includes(v.today) ? v.today : s.days[1]!;
  const days = menuButton({ label: longDay(today), name: 'ts-day', items: s.days.map((d) => ({ label: longDay(d), value: d, checked: d === today })) });
  const what = menuButton({ label: 'An item', name: 'ts-what', items: [{ label: 'An item', value: '', checked: true }, ...v.categories.map((c) => ({ label: c.name, value: c.id, checked: false }))] });
  return `<section class="runs-box"><h2>Add time</h2><form class="ts-add" data-add data-day="${today}"><span>${days}</span><span>${what}</span><input class="field" name="item" placeholder="Item key, SW-12" aria-label="Item key" autocomplete="off"><input class="field ts-prog" name="program" placeholder="Program (optional)" aria-label="Program" hidden autocomplete="off"><input class="field ts-h" name="hours" inputmode="decimal" placeholder="Hours" aria-label="Hours" required><input class="field" name="note" placeholder="Note" aria-label="Note" autocomplete="off"><button class="btn primary" type="submit">Add</button></form><p class="ts-say" role="status" hidden></p></section>`;
}

function programsBox(s: Sheet): string {
  if (!s.programs.length) return '';
  const most = Math.max(...s.programs.map((x) => x.hours));
  const rows = s.programs.map((x) => `<div class="an-hb ts-pr"><span>${escapeHtml(x.name)}</span><div class="t"><i style="width:${((x.hours / most) * 100).toFixed(1)}%"></i></div><span>${hoursText(x.hours)} h</span></div>`).join('');
  return `<section class="runs-box"><h2>By program</h2>${rows}</section>`;
}

function monthBody(v: TimeView): string {
  const s = v.t.sheet;
  const first = s.days[0]!;
  const lead = new Date(`${first}T12:00:00Z`).getUTCDay();
  const cells = [...Array.from({ length: lead }, () => '<div class="ts-cal-x"></div>'), ...s.days.map((d, i) => `<a class="ts-cal-d${s.short[i] ? ' short' : ''}${d === v.today ? ' today' : ''}" href="${attr(timeHref(d, v.person))}"><span>${new Date(`${d}T12:00:00Z`).getUTCDate()}</span><b>${h(s.logged[i]!)}</b>${s.short[i] ? '<small>short</small>' : ''}</a>`)].join('');
  const heads = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((x) => `<div class="ts-cal-h">${x}</div>`).join('');
  const rows = s.rows.map((r) => `<tr><td>${escapeHtml(rowName(r, s.categories))}</td><td class="hide-s">${escapeHtml(r.scopeName ?? '')}</td><td class="n"><b>${h(r.total)}</b></td><td class="n ts-plan">${h(r.plannedTotal)}</td></tr>`).join('');
  return `<section class="runs-box"><div class="ts-cal" role="grid" aria-label="Hours each day">${heads}${cells}</div></section><div class="an-grid"><section class="runs-box"><h2>By charge line</h2>${rows ? `<table class="run-items an-table"><thead><tr><th>Line</th><th class="hide-s">Program</th><th class="n">Hours</th><th class="n">Planned</th></tr></thead><tbody>${rows}</tbody></table>` : '<p class="runs-empty">Nothing logged this month.</p>'}</section>${programsBox(s) || '<section class="runs-box"><h2>By program</h2><p class="runs-empty">None yet.</p></section>'}</div>`;
}

/** The page body. */
export function timeBody(v: TimeView): string {
  const s = v.t.sheet;
  const pd = v.t.period;
  const week = pd.kind === 'week';
  const here = periodText(pd);
  const prev = week ? addDays(pd.start, -7) : monthStep(pd.month, -1);
  const next = week ? addDays(pd.start, 7) : monthStep(pd.month, 1);
  const views = segmented('View', [
    { label: 'Week', href: timeHref(week ? here : weekOf(`${pd.month}-01`), v.person), pressed: week },
    { label: 'Month', href: timeHref(week ? pd.start.slice(0, 7) : here, v.person), pressed: !week },
  ]);
  const steps = `<a class="btn" href="${attr(timeHref(prev, v.person))}">‹ Earlier</a><a class="btn" href="${attr(timeHref(week ? weekOf(v.today) : v.today.slice(0, 7), v.person))}">${week ? 'This week' : 'This month'}</a><a class="btn" href="${attr(timeHref(next, v.person))}">Later ›</a>`;
  const copy = week && v.own ? menuButton({ label: 'Copy from week', name: 'ts-copy', align: 'right', items: [1, 2, 3, 4].map((n) => ({ label: `Week of ${longDay(addDays(pd.start, -7 * n))}`, value: addDays(pd.start, -7 * n) })) }) : '';
  const shortDays = s.days.filter((_, i) => s.short[i]).length;
  const sub = [escapeHtml(s.person), week ? `Week of ${escapeHtml(longDay(pd.start))}` : escapeHtml(new Date(`${pd.month}-15T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })), `${hoursText(s.total)} of ${hoursText(s.expectedTotal)} h`, ...(shortDays ? [`<span class="ts-warn">${shortDays} short day${shortDays === 1 ? '' : 's'}</span>`] : []), `<code>${escapeHtml(v.t.address)}</code>`];
  const head = pageHeader({ tile: { form: 'icon', icon: 'clock' }, title: 'Timesheet', sub, actions: `${views}${copy}` });
  const bar = `<div class="runs-bar">${steps}</div>`;
  const body = week ? `${statusBox(v)}<section class="runs-box ts-box">${weekGrid(v)}</section>${suggestionsBox(v)}${addBox(v)}${programsBox(s)}` : monthBody(v);
  return `<div class="ts" data-week="${week ? pd.start : ''}">${head}${bar}${body}<p class="ts-say" role="status" hidden></p></div>`;
}

function monthStep(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

/** Every change posts to the log the text verbs use, then the page reads again so every total is the hub's. */
export const TIME_SCRIPT = `(function(){var root=document.querySelector('.ts');if(!root)return;var say=root.querySelector('.ts-say');
function fail(x){say.textContent=x.message||'That did not save.';say.hidden=false}
function num(v){v=String(v).trim().replace(',','.');if(!v)return 0;if(v.indexOf(':')>0){var p=v.split(':');return Number(p[0])+Number(p[1])/60}return Number(v)}
function send(entries){return vtSend('POST','/api/v1/time/entries',{entries:entries}).then(function(){location.reload()}).catch(fail)}
function entryOf(el,hours){var e={day:el.getAttribute('data-day'),hours:hours};var it=el.getAttribute('data-item'),c=el.getAttribute('data-category'),p=el.getAttribute('data-program'),l=el.getAttribute('data-line');if(it)e.item=it;if(c)e.category=c;if(p)e.program=p;if(l&&it)e.line=l;return e}
root.addEventListener('change',function(ev){var el=ev.target;if(!el.matches||!el.matches('.ts-grid .ts-in'))return;var v=num(el.value);if(isNaN(v)){fail({message:'Hours are a number, such as 7.5 or 7:30.'});return}el.disabled=true;send([entryOf(el,Math.round(v*100)/100)])});
root.addEventListener('click',function(ev){var b=ev.target.closest('[data-confirm],[data-confirm-all]');if(!b)return;var lis=b.hasAttribute('data-confirm-all')?root.querySelectorAll('[data-suggest]'):[b.closest('[data-suggest]')];var out=[];lis.forEach(function(li){var v=num(li.querySelector('input').value);if(v>0)out.push({day:li.getAttribute('data-day'),item:li.getAttribute('data-item'),hours:Math.round(v*100)/100})});if(!out.length)return;b.disabled=true;send(out)});
var add=root.querySelector('[data-add]');if(add){var what='';add.addEventListener('vt-pick',function(ev){var s=ev.target.closest('.select');if(!s)return;var n=s.getAttribute('data-name');if(n==='ts-day')add.setAttribute('data-day',ev.detail.value);if(n==='ts-what'){what=ev.detail.value;add.item.hidden=!!what;add.item.required=!what;add.program.hidden=!what}});add.item.required=true;
add.addEventListener('submit',function(ev){ev.preventDefault();var v=num(add.hours.value);if(!(v>0)){fail({message:'Hours are a number above 0, such as 7.5 or 7:30.'});return}var e={day:add.getAttribute('data-day'),hours:Math.round(v*100)/100};if(what){e.category=what;if(add.program.value.trim())e.program=add.program.value.trim()}else e.item=add.item.value.trim();if(add.note.value.trim())e.note=add.note.value.trim();send([e])})}
var sb=root.querySelector('[data-submit]');if(sb)sb.addEventListener('click',function(){sb.disabled=true;vtSend('POST','/api/v1/time/submit',{day:root.getAttribute('data-week')}).then(function(){location.reload()}).catch(function(x){sb.disabled=false;fail(x)})});
root.addEventListener('vt-pick',function(ev){var s=ev.target.closest('.select');if(!s||s.getAttribute('data-name')!=='ts-copy')return;vtSend('POST','/api/v1/time/copy',{from:ev.detail.value,to:root.getAttribute('data-week')}).then(function(r){if(r&&r.logged&&!r.logged.length){say.textContent='Nothing to copy: every line of that week is already filled here.';say.hidden=false;return}location.reload()}).catch(fail)});
})();`;

