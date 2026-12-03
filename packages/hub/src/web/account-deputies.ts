/**
 * A person's deputy (VAN-2016), named in their Preferences
 * (settings-prefs.ts): someone who rules in their place, wherever they rule
 * a decision record, until a day they pick. Named through the API with the
 * session; an agent never names one.
 */

export interface MyDeputy {
  readonly deputy: string;
  readonly until: string;
}

/** Names a deputy through the API, then shows the page again. Ending one is the page's own revoke button. */
export const DEPUTY_SCRIPT = `(function(){var f=document.querySelector('form[data-deputy]');if(!f)return;var m=document.querySelector('meta[name=csrf]'),h={'content-type':'application/json'};if(m)h['x-csrf-token']=m.content;
f.addEventListener('submit',function(e){e.preventDefault();var say=f.querySelector('[role=alert]');say.hidden=true;
fetch('/api/v1/deputies',{method:'PUT',headers:h,credentials:'same-origin',body:JSON.stringify({deputy:f.querySelector('input[name=deputy]').value.trim(),until:f.querySelector('input[name=until]').value})}).then(function(r){return r.json().then(function(j){if(!r.ok)throw new Error((j.details&&j.details.say)||j.error||'That did not work.');location.reload()})}).catch(function(x){say.textContent=x.message;say.hidden=false})})})();`;
