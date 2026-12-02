/**
 * What the grammar's pieces do in the browser (grammar.ts): a menu button
 * opens its menu and reports a pick; a segmented control presses one
 * option; a key chip with a card opens its hover card; a row marked
 * data-peek opens the thing's pane beside the list; a Display button opens
 * its popover. Every piece closes on Escape and on a click outside. A pick
 * fires `vt-pick` on its control, with `detail.value`, for the page to act on.
 */
export const GRAMMAR_SCRIPT = `(function(){
function closeMenus(except){document.querySelectorAll('.select .menu.open').forEach(function(m){if(m===except)return;m.classList.remove('open');var b=m.parentElement.querySelector('.selbtn');if(b)b.setAttribute('aria-expanded','false')})}
function closePops(except){document.querySelectorAll('.pop.open').forEach(function(p){if(p===except)return;p.classList.remove('open');var b=document.querySelector('[data-pop="'+p.id+'"]');if(b)b.setAttribute('aria-expanded','false')})}
function fire(el,value){el.dispatchEvent(new CustomEvent('vt-pick',{bubbles:true,detail:{value:value}}))}
document.addEventListener('click',function(e){var t=e.target;
var sb=t.closest('.select > .selbtn');if(sb){var m=sb.parentElement.querySelector('.menu'),on=!m.classList.contains('open');closeMenus(m);m.classList.toggle('open',on);sb.setAttribute('aria-expanded',String(on));if(on){var f=m.querySelector('[aria-checked=true],[role^=menuitem]');if(f)f.focus()}return}
var mi=t.closest('.select .menu [role^=menuitem]');if(mi){var sel=mi.closest('.select');if(mi.tagName!=='A'){if(mi.hasAttribute('aria-checked')){sel.querySelectorAll('[aria-checked]').forEach(function(x){x.setAttribute('aria-checked',String(x===mi))});var l=sel.querySelector('.selbtn .lbl');if(l&&!sel.closest('[data-create-form]'))l.textContent=mi.textContent.trim()}fire(sel,mi.getAttribute('data-value'))}closeMenus();sel.querySelector('.selbtn').focus();return}
if(!t.closest('.menu'))closeMenus();
var sg=t.closest('.vt-seg > button');if(sg&&!sg.disabled){sg.parentElement.querySelectorAll('button').forEach(function(x){x.setAttribute('aria-pressed',String(x===sg))});fire(sg.parentElement,sg.getAttribute('data-value'));return}
var pb=t.closest('[data-pop]');if(pb){var p=document.getElementById(pb.getAttribute('data-pop'));if(!p)return;var o=!p.classList.contains('open');closePops(p);p.classList.toggle('open',o);pb.setAttribute('aria-expanded',String(o));return}
if(!t.closest('.pop'))closePops()});
document.addEventListener('keydown',function(e){if(e.key==='Escape'){if(document.querySelector('.select .menu.open')){closeMenus();return}if(document.querySelector('.pop.open')){closePops();return}}
var m=e.target.closest&&e.target.closest('.select .menu.open');if(m&&(e.key==='ArrowDown'||e.key==='ArrowUp')){e.preventDefault();var it=[].slice.call(m.querySelectorAll('[role^=menuitem]')),i=it.indexOf(document.activeElement);var n=it[(i+(e.key==='ArrowDown'?1:it.length-1))%it.length];if(n)n.focus()}});
/* The hover card: a key chip with data-card-title, after a short rest, beside the chip. */
var card=null,timer=0;function hideCard(){clearTimeout(timer);if(card){card.remove();card=null}}
function showCard(a){hideCard();timer=setTimeout(function(){card=document.createElement('div');card.className='hcard';card.setAttribute('role','tooltip');var mk=a.getAttribute('data-card-mark'),ln=a.getAttribute('data-card-line');
var h=document.createElement('div');h.className='hc-h';if(mk){var s=document.createElement('span');s.className=mk;h.appendChild(s)}var k=document.createElement('span');k.className='key';k.textContent=a.textContent;h.appendChild(k);card.appendChild(h);
var b=document.createElement('b');b.textContent=a.getAttribute('data-card-title');card.appendChild(b);if(ln){var p=document.createElement('p');p.textContent=ln;card.appendChild(p)}document.body.appendChild(card);
var r=a.getBoundingClientRect(),w=card.offsetWidth,x=Math.max(8,Math.min(r.left,innerWidth-w-8)),y=r.bottom+6;if(y+card.offsetHeight>innerHeight-8)y=r.top-card.offsetHeight-6;card.style.left=x+'px';card.style.top=y+'px'},350)}
document.addEventListener('mouseover',function(e){var a=e.target.closest&&e.target.closest('a.key[data-card-title]');if(a)showCard(a)});
document.addEventListener('mouseout',function(e){if(e.target.closest&&e.target.closest('a.key[data-card-title]'))hideCard()});
document.addEventListener('focusin',function(e){var a=e.target.closest&&e.target.closest('a.key[data-card-title]');if(a)showCard(a);else hideCard()});
document.addEventListener('scroll',hideCard,true);
/* The peek: a row with data-peek="<url>" opens the thing's pane beside the list. */
function split(){return document.querySelector('.work-split.peek-on')}
function openPeek(row){var s=row.closest('.work-split');if(!s)return;var pk=s.querySelector('.peek'),body=pk.querySelector('.peek-b'),href=row.getAttribute('data-peek');s.querySelectorAll('[data-peek]').forEach(function(r){r.setAttribute('aria-current',String(r===row))});s.classList.add('peek-on');pk.querySelector('[data-peek-open]').href=href;body.setAttribute('aria-busy','true');
fetch(href+(href.indexOf('?')<0?'?':'&')+'pane=1',{credentials:'same-origin'}).then(function(r){return r.ok?r.text():Promise.reject()}).then(function(h){if(row.getAttribute('aria-current')==='true')body.innerHTML=h}).catch(function(){body.textContent='This did not load. Open it on its own page.'}).finally(function(){body.removeAttribute('aria-busy')})}
function closePeek(s){if(!s)return;s.classList.remove('peek-on');s.querySelectorAll('[data-peek]').forEach(function(r){r.setAttribute('aria-current','false')})}
function step(dir){var s=split();if(!s)return;var rows=[].slice.call(s.querySelectorAll('[data-peek]')).filter(function(r){return r.offsetParent!==null});var i=rows.findIndex(function(r){return r.getAttribute('aria-current')==='true'});var n=rows[Math.max(0,Math.min(rows.length-1,i+dir))];if(n){openPeek(n);n.scrollIntoView({block:'nearest'})}}
document.addEventListener('click',function(e){var t=e.target;var st=t.closest('[data-peek-step]');if(st){step(+st.getAttribute('data-peek-step'));return}if(t.closest('[data-peek-close]')){closePeek(t.closest('.work-split'));return}
var row=t.closest('[data-peek]');if(row&&!t.closest('a,button,input,label')){e.preventDefault();openPeek(row)}});
document.addEventListener('keydown',function(e){var s=split();if(!s||e.metaKey||e.ctrlKey||e.altKey||(e.target.closest&&e.target.closest('input,textarea,select,[contenteditable]'))||document.querySelector('dialog[open]'))return;
if(e.key==='Escape'){closePeek(s);return}if(e.key==='j'||e.key==='k'){e.preventDefault();step(e.key==='j'?1:-1);return}if(e.key==='Enter'){var o=s.querySelector('[data-peek-open]');if(o&&o.getAttribute('href')!=='#')location.href=o.getAttribute('href')}});
})();`;
