/**
 * The frame's own behavior: the Spaces panel folds from the rail, the bottom
 * bar, and `[` (remembered per person beside the page on a wide screen, a
 * sheet over it on a narrow one); the filter over its rows; the reader's
 * menu; copy buttons; the new team workspace form; the look picker; and
 * Starred, whose own rows are dragged, or moved with Alt and an arrow; and
 * hiding a space, or showing it again.
 * The palette and create bring their own scripts (palette.ts, create.ts).
 */

/** Sends JSON with the session's CSRF token and any extra headers (an item write's Idempotency-Key); resolves the parsed answer, rejects on a refusal. */
export const SEND_JSON = `function vtSend(method,url,body,extra){var m=document.querySelector('meta[name=csrf]'),h=Object.assign({'content-type':'application/json'},extra||{});if(m)h['x-csrf-token']=m.content;return fetch(url,{method:method,headers:h,credentials:'same-origin',body:body===undefined?undefined:JSON.stringify(body)}).then(function(r){return r.json().catch(function(){return{}}).then(function(j){if(!r.ok)throw new Error((j.details&&j.details.say)||j.error||'That did not work.');return j})})}
function vtTyping(t){return t&&(t.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))}`;

export const FRAME_SCRIPT = `(function(){var shell=document.querySelector('.shell');if(!shell)return;
function wide(){return innerWidth>1100}
function sync(){var open=wide()?shell.classList.contains('panel-open'):shell.classList.contains('panel-over');document.querySelectorAll('[data-panel-toggle][aria-pressed]').forEach(function(b){b.setAttribute('aria-pressed',String(open))})}
function toggle(){if(wide()){var on=!shell.classList.contains('panel-open');shell.classList.toggle('panel-open',on);vtSend('PUT','/api/v1/me/prefs',{'spaces.open':on}).catch(function(){})}else{shell.classList.toggle('panel-over');if(shell.classList.contains('panel-over')){var f=document.querySelector('[data-spaces-filter]');if(f&&innerWidth>640)f.focus()}}sync()}
sync();
document.addEventListener('click',function(e){var t=e.target;if(t.closest('[data-panel-toggle]')){e.preventDefault();toggle();return}
if(!wide()&&shell.classList.contains('panel-over')&&!t.closest('.spaces')&&!t.closest('[data-panel-toggle]'))shell.classList.remove('panel-over'),sync();
var m=document.querySelector('details.me-menu[open]');if(m&&!m.contains(t))m.open=false});
document.addEventListener('keydown',function(e){if(e.key==='Escape'){var m=document.querySelector('details.me-menu[open]');if(m){m.open=false;m.querySelector('summary').focus();return}if(shell.classList.contains('panel-over')&&!document.querySelector('dialog[open]')){shell.classList.remove('panel-over');sync();return}}
if(vtTyping(e.target)||e.metaKey||e.ctrlKey||e.altKey)return;if(e.key==='['){e.preventDefault();toggle()}});
document.addEventListener('input',function(e){var f=e.target.closest('[data-spaces-filter]');if(!f)return;var q=f.value.trim().toLowerCase(),list=document.querySelectorAll('.spaces .spx-list');
list.forEach(function(l){l.querySelectorAll('.nv').forEach(function(n){var row=n.closest('.side-row')||n;row.hidden=!!q&&n.tagName!=='SUMMARY'&&n.textContent.toLowerCase().indexOf(q)<0});l.querySelectorAll('details.tn').forEach(function(d){if(q){d.dataset.was=d.dataset.was||String(d.open);d.open=true}else if(d.dataset.was){d.open=d.dataset.was==='true';delete d.dataset.was}})})});
document.addEventListener('click',function(e){var b=e.target.closest('[data-copy]');if(!b||!navigator.clipboard)return;navigator.clipboard.writeText(b.getAttribute('data-copy')).then(function(){var l=b.getAttribute('aria-label');b.setAttribute('aria-label','Copied');b.classList.add('soft');setTimeout(function(){b.setAttribute('aria-label',l);b.classList.remove('soft')},1600)})});
document.addEventListener('submit',function(e){var f=e.target.closest('form[data-new-workspace]');if(!f)return;e.preventDefault();var go=f.querySelector('button'),say=f.querySelector('[role=alert]');go.disabled=true;say.hidden=true;
vtSend('POST','/api/v1/workspaces',{name:f.querySelector('input[name=name]').value.trim()}).then(function(j){location.href='/settings/spaces/'+encodeURIComponent(j.slug)+'#sp-members'}).catch(function(x){say.textContent=x.message;say.hidden=false;go.disabled=false})});
document.addEventListener('click',function(e){var b=e.target.closest('[data-theme-pick]');if(!b)return;var t=b.getAttribute('data-theme-pick'),r=document.documentElement,was=r.getAttribute('data-theme')||'system';
function show(v){if(v==='light'||v==='dark')r.setAttribute('data-theme',v);else r.removeAttribute('data-theme');document.querySelectorAll('[data-theme-pick]').forEach(function(x){x.setAttribute('aria-pressed',String(x.getAttribute('data-theme-pick')===(v||'system')))})}
show(t);vtSend('PUT','/api/v1/me/theme',{theme:t}).catch(function(){show(was)})});
})();`;

/** Hide and show in the Spaces panel (VAN-5017): the reader's choice is saved to their preferences and the page draws the new panel. */
export const HIDE_SCRIPT = `document.addEventListener('click',function(e){var b=e.target.closest('[data-space-act]');if(!b)return;e.preventDefault();var p=document.querySelector('[data-spaces-hidden]');if(!p)return;
var h=JSON.parse(p.getAttribute('data-spaces-hidden')||'{"hide":[],"show":[]}'),s=b.getAttribute('data-space-slug'),hide=b.getAttribute('data-space-act')==='hide',no=function(x){return x!==s};
h.hide=h.hide.filter(no);h.show=h.show.filter(no);(hide?h.hide:h.show).push(s);b.disabled=true;vtSend('PUT','/api/v1/me/prefs',{'spaces.hidden':h}).then(function(){location.reload()}).catch(function(){b.disabled=false})});`;

/** Starred (VAN-5012): a star adds, removes, hides, or shows a space again, and the page draws the new lists; the reader's own are dragged, or moved with Alt and an arrow, and their order is saved. */
export const FAVORITES_SCRIPT = `(function(){function send(mine,hidden){var b={mine:mine};if(hidden)b.hidden=hidden;return vtSend('PUT','/api/v1/me/favorites',b)}
function mine(){return Array.prototype.map.call(document.querySelectorAll('[data-favorites] [data-own]'),function(x){return x.getAttribute('data-fav')})}
function hidden(){var f=document.querySelector('[data-favorites]'),v=f?f.getAttribute('data-hidden'):'';return v?v.split(' '):[]}
document.addEventListener('click',function(e){var b=e.target.closest('[data-fav-act]');if(!b)return;e.preventDefault();var s=b.getAttribute('data-fav-slug'),a=b.getAttribute('data-fav-act'),m=mine(),h=hidden();
if(a==='add')m.push(s);else if(a==='remove')m=m.filter(function(x){return x!==s});else if(a==='hide')h.push(s);else h=h.filter(function(x){return x!==s});
b.disabled=true;send(m,a==='hide'||a==='unhide'?h:null).then(function(){location.reload()}).catch(function(){b.disabled=false})});
var nav=document.querySelector('nav[data-favorites]'),drag=null;if(!nav)return;function save(){send(mine(),null).catch(function(){location.reload()})}
nav.addEventListener('dragstart',function(e){var r=e.target.closest&&e.target.closest('[data-own]');if(!r)return;drag=r;r.classList.add('dragging');e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',r.getAttribute('data-fav'))});
nav.addEventListener('dragover',function(e){if(!drag)return;e.preventDefault();var r=e.target.closest('.side-row');if(!r||r===drag)return;var box=r.getBoundingClientRect();nav.insertBefore(drag,e.clientY>box.top+box.height/2?r.nextSibling:r)});
nav.addEventListener('drop',function(e){if(drag)e.preventDefault()});
nav.addEventListener('dragend',function(){if(!drag)return;drag.classList.remove('dragging');drag=null;save()});
nav.addEventListener('keydown',function(e){if(!e.altKey||(e.key!=='ArrowUp'&&e.key!=='ArrowDown'))return;var r=e.target.closest('[data-own]');if(!r)return;var t=e.key==='ArrowUp'?r.previousElementSibling:r.nextElementSibling;e.preventDefault();if(!t)return;nav.insertBefore(r,e.key==='ArrowUp'?t:t.nextSibling);e.target.focus();save()})})();`;
