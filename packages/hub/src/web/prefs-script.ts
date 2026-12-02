/**
 * How the frame honors the reader's look and time preferences
 * (prefs/model.ts) on every page: the shell carries the ones a style or a
 * script reads as attributes (compact rows, key hints off, how times read,
 * the zone they read in), and the script rewrites every `<time datetime>`
 * a page draws into the form, the clock, and the zone the reader picked,
 * with the full moment on hover. A relative time ("3h ago") stays as the
 * page drew it, but an older one that names a day names it in the
 * reader's zone. A `<time>` with a date alone is a calendar day (a due
 * day) and keeps the day it names.
 */
import type { Prefs } from '../prefs/model.ts';

/** The zone a reader's times read in: the hub's own, `device` for the browser's, or the IANA zone they picked. */
export function readerZone(p: Prefs, hubZone: string): string {
  return p['time.zone'] === 'hub' ? hubZone : p['time.zone'];
}

/** The shell's attributes for the preferences away from their defaults; none at all for a reader who changed nothing. */
export function shellPrefAttrs(p: Prefs, hubZone: string): string {
  const out: string[] = [];
  if (p['look.density'] === 'compact') out.push(' data-density="compact"');
  if (!p['keys.hints']) out.push(' data-keys="off"');
  if (p['dates.form'] !== 'relative') out.push(` data-dates="${p['dates.form']}"`);
  if (p['dates.clock'] === '24') out.push(' data-clock="24"');
  // The zone rides along whenever a time is rewritten: any form but relative, or a zone of the reader's own.
  if (p['dates.form'] !== 'relative' || p['time.zone'] !== 'hub') out.push(` data-zone="${readerZone(p, hubZone).replace(/[^\w/+-]/g, '')}"`);
  if (p['time.zone'] !== 'hub') out.push(' data-own-zone');
  return out.join('');
}

/** The browser's half: format each time once on load, and again when a page swaps part of itself (`vt-times` on the document). */
export const PREFS_SCRIPT = `(function(){var sh=document.querySelector('.shell');if(!sh)return;
function two(n){return n<10?'0'+n:''+n}
var M=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function wall(d,zone){if(!zone||zone==='device')return{y:d.getFullYear(),m:d.getMonth(),d:d.getDate(),h:d.getHours(),i:d.getMinutes()};
var o={};new Intl.DateTimeFormat('en-US',{timeZone:zone,year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'numeric',hourCycle:'h23'}).formatToParts(d).forEach(function(x){o[x.type]=x.value});
return{y:+o.year,m:+o.month-1,d:+o.day,h:(+o.hour)%24,i:+o.minute}}
window.vtTime=function(iso,form,h24,zone){var dateOnly=/^\\d{4}-\\d{2}-\\d{2}$/.test(iso),d=new Date(dateOnly?iso+'T12:00:00Z':iso);if(isNaN(d))return null;
var w=dateOnly?{y:+iso.slice(0,4),m:+iso.slice(5,7)-1,d:+iso.slice(8,10),h:0,i:0}:wall(d,zone||sh.getAttribute('data-zone')),now=new Date().getFullYear();
var clock=h24?two(w.h)+':'+two(w.i):((w.h%12)||12)+':'+two(w.i)+'\\u00a0'+(w.h<12?'AM':'PM');
var day=form==='year'?w.y+'-'+two(w.m+1)+'-'+two(w.d):form==='day'?w.d+' '+M[w.m]+' '+w.y:M[w.m]+' '+w.d+(w.y!==now?', '+w.y:'');
return dateOnly?day:day+(form==='day'?', ':form==='year'?' ':', ')+clock};
function paint(root){var form=sh.getAttribute('data-dates'),own=sh.hasAttribute('data-own-zone');if(!form&&!own)return;var h24=sh.getAttribute('data-clock')==='24',zone=sh.getAttribute('data-zone');
(root||document).querySelectorAll('time[datetime]').forEach(function(t){if(t.hasAttribute('data-keep'))return;var iso=t.getAttribute('datetime');if(/^\\d{4}-\\d{2}-\\d{2}$/.test(iso)&&!form)return;
if(!form){var age=Date.now()-new Date(iso).getTime();if(!(age>=14*864e5&&/^\\d{4}-\\d{2}-\\d{2}$/.test(t.textContent.trim())))return;var w=wall(new Date(iso),zone);t.textContent=w.y+'-'+two(w.m+1)+'-'+two(w.d);return}
var s=vtTime(iso,form,h24,zone);if(!s)return;if(!t.title)t.title=new Date(iso).toString();t.textContent=s})}
paint();document.addEventListener('vt-times',function(e){paint(e.target&&e.target.querySelectorAll?e.target:document)})})();`;
