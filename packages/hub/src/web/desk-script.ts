/**
 * The Desk's one script (desk-page.ts, desk-stage.ts). A row opens its
 * stage in place and keeps the address in the bar, so a reload or a shared
 * link opens the same row. An act sends its call once with its own key
 * until it fails; on success its row leaves the queue, the counts drop, and
 * the next row opens. Keys on a desktop: j and k step, a approves, d
 * declines or sends back, n rules a conflict not one, r goes to the note,
 * Enter opens the full page. None of them fires while the reader types.
 */
export const DESK_SCRIPT = `(function(){var desk=document.querySelector('.desk');if(!desk)return;var stage=document.getElementById('desk-stage');
function rows(){return [].slice.call(document.querySelectorAll('.dq-row'))}
function cur(){return document.querySelector('.dq-row[aria-current]')}
function tab(){return desk.getAttribute('data-tab')||'all'}
function addr(id){var p=new URLSearchParams();if(tab()!=='all')p.set('tab',tab());if(id)p.set('open',id);var q=p.toString();return location.pathname+(q?'?'+q:'')}
function place(){var l=rows(),c=cur(),o=document.querySelector('.dq-of'),s=stage.querySelector('.sg-of');var t=l.length?(l.indexOf(c)+1)+' of '+l.length:'';if(o)o.textContent=t;if(s)s.textContent=t}
function open(r,focus){if(!r)return;rows().forEach(function(x){x.removeAttribute('aria-current')});r.setAttribute('aria-current','true');var a=r.querySelector('.dq-open');history.replaceState(null,'',addr(r.getAttribute('data-row')));stage.setAttribute('aria-busy','true');
return fetch(a.getAttribute('data-stage'),{credentials:'same-origin'}).then(function(x){if(!x.ok)throw 0;return x.text()}).then(function(h){stage.innerHTML=h;stage.removeAttribute('aria-busy');stage.scrollTop=0;place();ticks();if(focus&&matchMedia('(max-width:899px)').matches)stage.scrollIntoView({block:'start'})}).catch(function(){location.href=a.href})}
document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('.dq-open');if(!a||e.metaKey||e.ctrlKey||e.shiftKey||e.button)return;e.preventDefault();open(a.closest('.dq-row'),true)});
function count(lane){[].forEach.call(document.querySelectorAll('.dq .vt-seg>a'),function(a){var n=a.querySelector('.seg-n');if(!n)return;var href=a.getAttribute('href');if(href==='/'||href.indexOf('tab='+lane)>=0)n.textContent=Math.max(0,Number(n.textContent)-1)});var h=document.querySelector('.dq-head h1');var all=document.querySelector('.dq .vt-seg>a .seg-n');if(h&&all)var c=Number(all.textContent);h.textContent=c?c+(c===1?' waits':' wait')+' on you':'Nothing waits on you'}
function done(){var r=cur();if(!r){location.reload();return}var l=rows(),i=l.indexOf(r),lane=(r.querySelector('.dq-lane')||{}).className||'';var m=/lane-(\\w+)/.exec(lane);r.remove();if(m)count(m[1]);var next=rows()[Math.min(i,rows().length-1)];if(next)open(next,false);else{history.replaceState(null,'',addr());stage.innerHTML='<article class="stage sg-empty"><h2 class="sg-title">All clear.</h2><p class="sg-meta"><span>Nothing else waits here.</span></p></article>';place()}}
function err(t){var p=stage.querySelector('.sg-err');if(p){p.textContent=t;p.hidden=false}}
function set(o,path,v){var k=path.split('.'),x=o;for(var i=0;i<k.length-1;i++){x[k[i]]=Object.assign({},x[k[i]]);x=x[k[i]]}x[k[k.length-1]]=v}
function ticks(){var b=stage.querySelector('[data-desk-act*="ticks"] .lbl');if(!b)return;var all=stage.querySelectorAll('[data-tick]'),on=stage.querySelectorAll('[data-tick]:checked');b.textContent=on.length===all.length?(all.length===1?'Approve':'Approve all '+all.length+' parts'):'Approve '+on.length+' of '+all.length;var btn=b.closest('button');btn.disabled=!on.length}
stage.addEventListener('change',function(e){if(e.target.matches('[data-tick]'))ticks()});
function act(b){var spec=JSON.parse(b.getAttribute('data-desk-act')),body=JSON.parse(JSON.stringify(spec.body||{})),note=stage.querySelector('[data-desk-note]'),words=note?note.value.trim():'';
if(spec.needsNote&&!words){err(/answer|reply/i.test(b.textContent)?'Write your answer first.':'Say why first, in the note.');if(note)note.focus();return}
if(spec.note&&words)set(body,spec.note,words);
if(spec.ticks){var all=stage.querySelectorAll('[data-tick]'),on=[].slice.call(stage.querySelectorAll('[data-tick]:checked')).map(function(x){return x.value});set(body,spec.ticks,on.length===all.length?true:on)}
if(!b.dataset.key)b.dataset.key=crypto.randomUUID();var bs=stage.querySelectorAll('.sg-bar button');[].forEach.call(bs,function(x){x.disabled=true});
vtSend('POST',spec.api,body,{'idempotency-key':b.dataset.key}).then(function(j){if(j&&j.state==='failed')throw new Error(j.message||'It did not go through.');done()}).catch(function(e){delete b.dataset.key;[].forEach.call(bs,function(x){x.disabled=false});ticks();err(e.message)})}
stage.addEventListener('click',function(e){var b=e.target.closest('[data-desk-act]');if(b)act(b)});
document.addEventListener('keydown',function(e){if(e.metaKey||e.ctrlKey||e.altKey||vtTyping(e.target)||document.querySelector('dialog[open]'))return;var k=e.key;
if(k==='j'||k==='k'){var l=rows(),i=l.indexOf(cur()),n=l[Math.max(0,Math.min(l.length-1,i+(k==='j'?1:-1)))];if(n&&n!==cur()){e.preventDefault();open(n,false);n.scrollIntoView({block:'nearest'})}return}
if(k==='a'||k==='d'||k==='n'){var b=stage.querySelector('.sg-bar [data-key="'+k+'"]');if(b&&!b.disabled){e.preventDefault();act(b)}return}
if(k==='r'){var t=stage.querySelector('[data-desk-note]');if(t){e.preventDefault();t.focus()}return}
if(k==='Enter'&&!(e.target.closest&&e.target.closest('a,button'))){var o=stage.querySelector('[data-open]');if(o){e.preventDefault();location.href=o.href}}});
ticks();place()})();`;
