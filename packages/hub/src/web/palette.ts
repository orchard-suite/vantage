/**
 * The palette (VAN-5017): Cmd K or `/` anywhere, or the search field in the
 * top bar. Live results as the reader types, from /api/v1/palette, grouped
 * by kind with their marks and key chips, then commands that match. Arrow
 * keys move, Enter opens; Enter with nothing chosen opens the full search.
 */
import { escapeHtml } from './html.ts';
import { ico, type IconName } from './icons.ts';
import { RAIL } from './shell-rail.ts';

interface Command {
  readonly label: string;
  readonly icon: IconName;
  /** Where it goes, or what it does on this page. */
  readonly href?: string;
  readonly act?: 'theme' | 'panel' | `create:${'item' | 'record' | 'diagram' | 'page'}`;
}

const COMMANDS: readonly Command[] = [
  { label: 'Go to your Desk', icon: 'desk', href: RAIL.desk },
  { label: 'Go to the Floor', icon: 'floor', href: RAIL.floor },
  { label: 'Go to the Library', icon: 'book', href: RAIL.library },
  { label: 'Open my starred documents', icon: 'star', href: '/library?show=starred' },
  { label: 'Go to Settings', icon: 'gear', href: RAIL.settings },
  { label: 'Open what waits for my answer', icon: 'check', href: '/?tab=answer' },
  { label: 'Open mentions of me', icon: 'at', href: '/?tab=mentioned' },
  { label: 'Open what others shared with me', icon: 'users', href: '/library?show=shared' },
  { label: 'Open analytics across my spaces', icon: 'chart', href: '/analytics/~' },
  { label: 'Create an item', icon: 'plus', act: 'create:item' },
  { label: 'Write a record', icon: 'record', act: 'create:record' },
  { label: 'Start a diagram', icon: 'diagram', act: 'create:diagram' },
  { label: 'Write a page', icon: 'page', act: 'create:page' },
  { label: 'Switch between light and dark', icon: 'sun', act: 'theme' },
  { label: 'Fold or open the Spaces panel', icon: 'spaces', act: 'panel' },
];

const MARK_ICONS: readonly IconName[] = ['diagram', 'page', 'deck', 'road', 'gear', 'search'];

/** The dialog, empty until the reader types; the commands and the icons the results draw ride along as data. */
export function paletteDialog(query = ''): string {
  const data = JSON.stringify({ commands: COMMANDS.map((c) => ({ ...c, icon: ico(c.icon, 14) })), icons: Object.fromEntries(MARK_ICONS.map((i) => [i, ico(i, 14)])) }).replace(/</g, '\\u003c');
  return `<dialog class="pal" id="palette" aria-label="Search or run a command"><div class="pin">${ico('search', 16)}<input type="search" role="combobox" aria-expanded="true" aria-controls="pal-res" aria-autocomplete="list" placeholder="Search or run a command" value="${escapeHtml(query)}" autocomplete="off" spellcheck="false" aria-label="Search or run a command"><kbd>esc</kbd></div><div class="res" id="pal-res" role="listbox" aria-label="Results"></div><div class="foot"><span><kbd>↑</kbd> <kbd>↓</kbd> move</span><span><kbd>↵</kbd> open</span><span><kbd>↵</kbd> with nothing chosen searches everything</span></div><script type="application/json" id="pal-data">${data}</script></dialog>`;
}

/** Opens on Cmd K, `/`, or anything marked data-palette; fetches as the reader types, a little after they pause, and drops answers that arrive out of turn. */
export const PALETTE_SCRIPT = `(function(){var d=document.getElementById('palette');if(!d)return;var input=d.querySelector('input'),res=d.querySelector('.res'),data=JSON.parse(document.getElementById('pal-data').textContent),timer=0,turn=0,sel=-1,rows=[];
function esc(s){return String(s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function hi(text,q){var t=esc(text);if(!q)return t;var i=text.toLowerCase().indexOf(q.toLowerCase());if(i<0)return t;return esc(text.slice(0,i))+'<mark>'+esc(text.slice(i,i+q.length))+'</mark>'+esc(text.slice(i+q.length))}
function mark(m){if(m.ring)return '<span class="ring '+esc(m.ring)+'"></span>';if(m.seal)return '<span class="seal '+esc(m.seal)+'"></span>';if(m.space)return '<span class="spacetile fam-'+esc(m.fam)+'">'+esc(m.letter)+'</span>';if(m.person)return '<span class="avatar face sm fam-'+esc(m.fam)+'">'+esc(m.initials)+'</span>';return data.icons[m.icon]||''}
function row(h,q){return '<div class="it" role="option" aria-selected="false" data-href="'+esc(h.href)+'"><span class="mk">'+mark(h.mark)+'</span><span class="t">'+(h.key?'<a class="key" href="'+esc(h.href)+'" tabindex="-1">'+hi(h.key,q)+'</a> ':'')+hi(h.title,q)+'</span><span class="r">'+(h.where?esc(h.where):'')+'</span></div>'}
function cmd(c,q){return '<div class="it" role="option" aria-selected="false"'+(c.href?' data-href="'+esc(c.href)+'"':' data-act="'+esc(c.act)+'"')+'><span class="mk">'+c.icon+'</span><span class="t">'+hi(c.label,q)+'</span><span class="r"></span></div>'}
function group(name,list,q){return list.length?'<div class="gh">'+name+'</div>'+list.map(function(h){return row(h,q)}).join(''):''}
function commands(q){var l=q.toLowerCase();return data.commands.filter(function(c){return !l||c.label.toLowerCase().indexOf(l)>=0})}
function draw(a,q){var c=commands(q),h='';if(a){h+=group('Spaces',a.spaces,q)+group('Items',a.items,q)+group('Records',a.records,q)+group('Docs',a.docs,q)+group('People',a.people,q);if(!h)h='<p class="none">Nothing you can open matches. Press Enter to search everything.</p>'}
if(c.length)h+='<div class="gh">Commands</div>'+c.map(function(x){return cmd(x,q)}).join('');res.innerHTML=h;rows=[].slice.call(res.querySelectorAll('.it'));rows.forEach(function(r,i){r.id='pal-'+i});pick(-1)}
function pick(i){sel=i;rows.forEach(function(r,j){r.setAttribute('aria-selected',String(j===i));r.classList.toggle('on',j===i)});if(i>=0){input.setAttribute('aria-activedescendant',rows[i].id);rows[i].scrollIntoView({block:'nearest'})}else input.removeAttribute('aria-activedescendant')}
function ask(){var q=input.value.trim(),me=++turn;if(!q){draw(null,'');return}clearTimeout(timer);timer=setTimeout(function(){fetch('/api/v1/palette?q='+encodeURIComponent(q),{credentials:'same-origin'}).then(function(r){return r.ok?r.json():null}).then(function(a){if(me===turn&&a)draw(a,q)}).catch(function(){})},120)}
function run(r){var href=r.getAttribute('data-href'),act=r.getAttribute('data-act');if(href){location.href=href;return}d.close();if(act==='theme'){var dark=document.documentElement.getAttribute('data-theme')==='dark'||(!document.documentElement.getAttribute('data-theme')&&matchMedia('(prefers-color-scheme: dark)').matches);var b=document.querySelector('[data-theme-pick='+(dark?'light':'dark')+']');if(b)b.click()}else if(act==='panel'){var t=document.querySelector('[data-panel-toggle]');if(t)t.click()}else if(act&&act.indexOf('create:')===0&&window.vtCreate)window.vtCreate({form:act.slice(7)})}
function open(){if(!d.open)d.showModal();input.focus();input.select();ask()}
window.vtPalette=open;
input.addEventListener('input',ask);
input.addEventListener('keydown',function(e){if(e.key==='ArrowDown'){e.preventDefault();pick(Math.min(rows.length-1,sel+1))}else if(e.key==='ArrowUp'){e.preventDefault();pick(Math.max(-1,sel-1))}else if(e.key==='Enter'){e.preventDefault();if(sel>=0)run(rows[sel]);else if(input.value.trim())location.href='/search?q='+encodeURIComponent(input.value.trim())}});
res.addEventListener('click',function(e){var r=e.target.closest('.it');if(!r)return;e.preventDefault();run(r)});
res.addEventListener('mousemove',function(e){var r=e.target.closest('.it');if(r&&rows.indexOf(r)!==sel)pick(rows.indexOf(r))});
d.addEventListener('click',function(e){if(e.target===d)d.close()});
document.addEventListener('click',function(e){if(e.target.closest('[data-palette]')){e.preventDefault();open()}});
document.addEventListener('keydown',function(e){if((e.key==='k'||e.key==='K')&&(e.metaKey||e.ctrlKey)){e.preventDefault();open();return}if(e.key!=='/'||e.metaKey||e.ctrlKey||e.altKey||vtTyping(e.target))return;e.preventDefault();open()});
})();`;
