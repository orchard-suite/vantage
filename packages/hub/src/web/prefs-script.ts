/**
 * How the frame honors the reader's look preferences (prefs/model.ts) on
 * every page: the shell carries the ones a style or a script reads as
 * attributes (compact rows, key hints off, how times read), and the script
 * rewrites every `<time datetime>` a page draws into the form the reader
 * picked, with the full moment on hover. Relative times stay as the page
 * drew them.
 */
import type { Prefs } from '../prefs/model.ts';

/** The shell's attributes for the preferences away from their defaults; none at all for a reader who changed nothing. */
export function shellPrefAttrs(p: Prefs): string {
  const out: string[] = [];
  if (p['look.density'] === 'compact') out.push(' data-density="compact"');
  if (!p['keys.hints']) out.push(' data-keys="off"');
  if (p['dates.form'] !== 'relative') out.push(` data-dates="${p['dates.form']}"`);
  if (p['dates.clock'] === '24') out.push(' data-clock="24"');
  return out.join('');
}

/** The browser's half: format each time once on load, and again when a page swaps part of itself (`vt-times` on the document). */
export const PREFS_SCRIPT = `(function(){var sh=document.querySelector('.shell');if(!sh)return;
function two(n){return n<10?'0'+n:''+n}
var M=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
window.vtTime=function(iso,form,h24){var d=new Date(iso);if(isNaN(d))return null;var dateOnly=/^\\d{4}-\\d{2}-\\d{2}$/.test(iso),y=d.getFullYear(),now=new Date().getFullYear();
if(dateOnly)d=new Date(iso+'T12:00:00');
var hr=d.getHours(),clock=h24?two(hr)+':'+two(d.getMinutes()):((hr%12)||12)+':'+two(d.getMinutes())+'\\u00a0'+(hr<12?'AM':'PM');
var day=form==='year'?y+'-'+two(d.getMonth()+1)+'-'+two(d.getDate()):form==='day'?d.getDate()+' '+M[d.getMonth()]+' '+y:M[d.getMonth()]+' '+d.getDate()+(y!==now?', '+y:'');
return dateOnly?day:day+(form==='day'?', ':form==='year'?' ':', ')+clock};
function paint(root){var form=sh.getAttribute('data-dates');if(!form)return;var h24=sh.getAttribute('data-clock')==='24';
(root||document).querySelectorAll('time[datetime]').forEach(function(t){if(t.hasAttribute('data-keep'))return;var s=vtTime(t.getAttribute('datetime'),form,h24);if(!s)return;if(!t.title)t.title=new Date(t.getAttribute('datetime')).toString();t.textContent=s})}
paint();document.addEventListener('vt-times',function(e){paint(e.target&&e.target.querySelectorAll?e.target:document)})})();`;
