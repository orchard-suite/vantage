/**
 * The Account page's Deputies (VAN-2016): someone who rules in your place,
 * wherever you rule a decision record, until a day you pick. Named through
 * the API with the session; an agent never names one.
 */
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { dayOf } from '../day.ts';
import { who } from './people.ts';

export interface MyDeputy {
  readonly deputy: string;
  readonly until: string;
}

export function deputiesSection(rows: readonly MyDeputy[]): string {
  const list = rows.map((d) => `<li><span class="tk-name">${ico('users', 15)}<b>${who(d.deputy)}</b></span><span class="tk-when">Rules for you until ${escapeHtml(d.until)}</span><button class="btn ghost sm" type="button" data-revoke="${escapeHtml(d.deputy)}" data-what="deputies">End</button></li>`).join('');
  return `<section class="acct-sec" aria-labelledby="dp-h"><header><h2 id="dp-h">Deputies</h2><p>Someone who accepts and declines decision records in your place, wherever you rule them, until the day you pick. The record's history says they ruled for you.</p></header>
<form class="tk-make" data-deputy><label class="sr-only" for="dp-who">Deputy</label><input class="field" id="dp-who" name="deputy" maxlength="200" placeholder="Their address, like dana@example.com" autocomplete="off" required><label class="sr-only" for="dp-until">Last day</label><input class="field" id="dp-until" name="until" type="date" min="${dayOf()}" required><button class="btn primary sm">${ico('plus', 15)}Name a deputy</button><p class="f-hint bad" role="alert" hidden></p></form>
<ul class="tk-list">${list}</ul>${rows.length ? '' : '<p class="f-hint">No deputy.</p>'}</section>`;
}

/** Names a deputy through the API, then shows the page again. Ending one is the page's own revoke button. */
export const DEPUTY_SCRIPT = `(function(){var f=document.querySelector('form[data-deputy]');if(!f)return;var m=document.querySelector('meta[name=csrf]'),h={'content-type':'application/json'};if(m)h['x-csrf-token']=m.content;
f.addEventListener('submit',function(e){e.preventDefault();var say=f.querySelector('[role=alert]');say.hidden=true;
fetch('/api/v1/deputies',{method:'PUT',headers:h,credentials:'same-origin',body:JSON.stringify({deputy:f.querySelector('input[name=deputy]').value.trim(),until:f.querySelector('input[name=until]').value})}).then(function(r){return r.json().then(function(j){if(!r.ok)throw new Error(j.error||'That did not work.');location.reload()})}).catch(function(x){say.textContent=x.message;say.hidden=false})})})();`;
