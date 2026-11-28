/**
 * The style builder (VAN-3034): a steward edits a style's colors, face,
 * logo, frame, and rules beside a live preview of every layout and of the
 * real decks that follow the style, each with the slides that would no
 * longer fit. It saves the same `style:` block an agent patches, and
 * publishes an edition with a note. A reader who is not a steward sees it
 * read only. The page is a form; the hub draws every picture.
 */
import { escapeHtml } from './html.ts';

const COLORS: readonly [string, string][] = [
  ['canvas', 'Canvas: the slide behind everything'],
  ['ink', 'Ink: titles and body text'],
  ['muted', 'Muted: captions, labels, the footer'],
  ['accent', 'Accent: rules, markers, the one brand color'],
  ['rule', "Rule: a table's lines (default muted)"],
  ['fill', "Fill: a table's head row (default canvas)"],
];

function colorRow(set: 'colors' | 'dark', key: string, label: string): string {
  const k = `${set}.${key}`;
  return `<div class="sb-color"><label for="sb-${set}-${key}">${escapeHtml(label)}</label><span class="sb-pair"><input type="color" data-k="${k}" aria-label="${escapeHtml(label)} picker"><input class="field" id="sb-${set}-${key}" data-k="${k}" placeholder="#rrggbb" spellcheck="false" autocomplete="off"></span><span class="sb-ratio" data-ratio="${set === 'dark' ? 'dark ' : ''}${key} on ${set === 'dark' ? 'dark ' : ''}canvas"></span></div>`;
}

function face(weight: string, note: string): string {
  return `<div class="sb-file"><span class="caps">${weight}</span><code data-path="font.${weight}">none</code><label class="btn sm">Upload .ttf<input type="file" accept=".ttf,font/ttf" data-file="font.${weight}" data-dir="fonts" hidden></label><span class="f-hint">${note}</span></div>`;
}

/** The builder for one style document; the script fills it from the hub. */
export function styleBuilderBody(address: string, title: string): string {
  const back = `/w/${escapeHtml(address.split('/')[0]!)}`;
  return `<div class="sb" data-style-builder data-address="${escapeHtml(address)}">
<header class="sb-head"><div><nav class="crumbs"><a href="${back}">${escapeHtml(address.split('/')[0]!)}</a> <span>style</span></nav><h1>${escapeHtml(title)}</h1><p class="sb-meta"><code>${escapeHtml(address)}</code> <span data-edition></span> <span data-role class="pill"></span></p></div>
<div class="sb-acts"><span class="sb-say" data-say role="status"></span><button class="btn" type="button" data-save disabled>Save draft</button></div></header>
<div class="sb-grid"><form class="sb-form" data-form autocomplete="off">
<fieldset><legend>Colors</legend><p class="f-hint">Ink and muted must read at 4.5:1 on the canvas, the accent at 3:1. Each says how it reads now.</p>${COLORS.map(([k, l]) => colorRow('colors', k, l)).join('')}</fieldset>
<fieldset><legend>Dark colors</legend><label class="sb-check"><input type="checkbox" data-dark> Draw decks in these colors in the dark theme</label><div data-dark-rows hidden>${COLORS.slice(0, 4).map(([k, l]) => colorRow('dark', k, l)).join('')}</div></fieldset>
<fieldset><legend>Face</legend>
<div class="sb-row"><label for="sb-family">Family</label><input class="field" id="sb-family" data-k="font.family" placeholder="The name PowerPoint and a browser know it by"></div>
${face('regular', 'Needed: the hub measures every slide with it.')}${face('medium', 'Defaults to regular.')}${face('semibold', 'Defaults to medium.')}
<div class="sb-row"><label for="sb-fallback">Fallbacks</label><input class="field" id="sb-fallback" data-k="font.fallback" data-list="," placeholder="Helvetica Neue, Arial"></div>
<div class="sb-row"><label for="sb-licence">Licence</label><select class="field" id="sb-licence" data-k="font.licence"><option value="unknown">Unknown: treated as web only</option><option value="web-only">Web only: the browser draws it; a PDF uses the house face</option><option value="web-and-embed">Web and embed: a PDF carries the face too</option></select></div>
<p class="f-hint">The hub cannot check a face's licence. Say only what the licence you hold allows.</p></fieldset>
<fieldset><legend>Logo</legend><div class="sb-file"><span class="caps">File</span><code data-path="logo.file">none</code><label class="btn sm">Upload svg or png<input type="file" accept=".svg,.png,image/svg+xml,image/png" data-file="logo.file" data-dir="assets" hidden></label><span class="f-hint">Shapes only: words inside a logo picture are not drawn in every export.</span></div>
<div class="sb-row"><label for="sb-place">Place</label><select class="field" id="sb-place" data-k="logo.place"><option value="top-right">Top right</option><option value="top-left">Top left</option><option value="bottom-right">Bottom right</option><option value="bottom-left">Bottom left</option></select></div>
<div class="sb-row"><label for="sb-height">Height</label><input class="field" id="sb-height" type="number" min="24" max="64" step="2" data-k="logo.height" data-num></div>
<label class="sb-check"><input type="checkbox" data-k="logo.cover" data-bool> The cover carries it too</label></fieldset>
<fieldset><legend>Frame</legend>
<div class="sb-row"><label for="sb-footer">Footer</label><input class="field" id="sb-footer" data-k="frame.footer" data-keep placeholder="{deck} is the deck's title; empty hides it"></div>
<div class="sb-row"><label for="sb-line">Fixed line</label><input class="field" id="sb-line" data-k="frame.line" maxlength="120" placeholder="Such as a confidentiality notice"></div>
<label class="sb-check"><input type="checkbox" data-k="frame.number" data-bool> Number every slide</label></fieldset>
<fieldset><legend>Rules for authors</legend><p class="f-hint">What every deck in this style must do, one a line. An agent reads them before it writes a deck.</p><textarea class="field" rows="4" data-k="rules" data-list="\n"></textarea></fieldset>
<fieldset data-publish hidden><legend>Publish</legend><p class="f-hint">Publishing makes the saved draft the next edition. Every deck that follows the style draws in it at once.</p><div data-impact></div><div class="sb-row"><label for="sb-note">Note</label><input class="field" id="sb-note" data-note placeholder="What changed, for the people who use the style"></div><button class="btn primary" type="button" data-go-publish>Publish edition</button></fieldset>
</form>
<section class="sb-preview" aria-label="Preview"><div data-problems></div><h2 class="sec">Every layout</h2><div class="sb-sheet" data-sample><p class="none-line">Drawing the sample deck.</p></div><h2 class="sec">Decks that follow this style</h2><div data-decks></div><h2 class="sec">Editions</h2><ul class="sb-eds" data-editions></ul></section></div></div>`;
}

export const STYLE_BUILDER_CSS = `
.wrap:has(>.sb){max-width:1600px}
.sb{display:flex;flex-direction:column;gap:20px;min-width:0}
.sb-head{display:flex;align-items:flex-end;justify-content:space-between;gap:12px 24px;flex-wrap:wrap}
.sb-head h1{margin:2px 0 0;font-size:var(--fs-3xl);line-height:1.15;font-weight:600;letter-spacing:var(--tight)}
.sb-head .crumbs{font-size:var(--fs-s);color:var(--muted);display:flex;gap:6px}
.sb-meta{margin:6px 0 0;color:var(--muted);font-size:var(--fs-m);display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.sb-acts{display:flex;gap:10px;align-items:center}
.sb-say{font-size:var(--fs-s);color:var(--muted)}
.sb-say.bad{color:var(--bad-ink);font-weight:600}
.sb-grid{display:grid;grid-template-columns:minmax(320px,420px) minmax(0,1fr);gap:24px;align-items:start}
.sb-form{display:flex;flex-direction:column;gap:14px;min-width:0}
.sb-form fieldset{margin:0;border:1px solid var(--line);border-radius:var(--r-l);padding:12px 14px;display:flex;flex-direction:column;gap:10px;background:var(--panel);min-width:0}
.sb-form legend{font-weight:600;font-size:var(--fs-l);padding:0 4px}
.sb-form .f-hint{margin:0;font-size:var(--fs-s);color:var(--muted)}
.sb-color{display:grid;grid-template-columns:1fr auto;gap:4px 8px;align-items:center}
.sb-color label{grid-column:1/-1;font-size:var(--fs-s);color:var(--ink2)}
.sb-pair{display:flex;gap:6px;align-items:center}
.sb-pair input[type=color]{width:34px;height:30px;padding:0;border:1px solid var(--line);border-radius:var(--r-s);background:none}
.sb-pair .field{width:110px;font-family:var(--mono)}
.sb-ratio{font:500 var(--fs-s) var(--mono);color:var(--muted)}
.sb-ratio.ok{color:var(--ok-ink)}
.sb-ratio.bad{color:var(--bad-ink);font-weight:600}
.sb-row{display:flex;flex-direction:column;gap:4px}
.sb-row label{font-size:var(--fs-s);color:var(--ink2)}
.sb-file{display:grid;grid-template-columns:80px 1fr auto;gap:4px 8px;align-items:center}
.sb-file code{font-size:var(--fs-s);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sb-file .f-hint{grid-column:1/-1}
.sb-check{display:flex;gap:8px;align-items:center;font-size:var(--fs-m)}
.sb-preview{display:flex;flex-direction:column;gap:10px;min-width:0;position:sticky;top:12px}
.sb-sheet{border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);overflow:hidden}
.sb-sheet img{display:block;width:100%;height:auto}
.sb-deck{display:flex;flex-direction:column;gap:6px;margin-bottom:12px}
.sb-deck h3{margin:0;font-size:var(--fs-m);font-weight:600;display:flex;gap:8px;align-items:center}
.sb-problems{margin:0;padding:10px 14px;border:1px solid var(--bad-line);border-radius:var(--r-m);background:var(--bad-bg);color:var(--bad-ink);font-size:var(--fs-s)}
.sb-problems li{margin:2px 0}
.sb-eds{margin:0;padding-left:18px;font-size:var(--fs-s);color:var(--ink2)}
@media (max-width:900px){.sb-grid{grid-template-columns:1fr}.sb-preview{position:static}}
`;

/** Reads the draft from the form, asks the hub to draw it, and saves and publishes it. */
export const STYLE_BUILDER_SCRIPT = `(function(){var root=document.querySelector('[data-style-builder]');if(!root)return;
var api='/api/v1/styles/'+root.getAttribute('data-address').split('/').map(encodeURIComponent).join('/'),m=document.querySelector('meta[name=csrf]'),H={'content-type':'application/json'};if(m)H['x-csrf-token']=m.content;
var st={style:{},files:{},version:null,edit:false,dirty:false,urls:[]},timer,q=function(s){return root.querySelector(s)},qa=function(s){return root.querySelectorAll(s)};
function get(p){return p.split('.').reduce(function(a,k){return a==null?undefined:a[k]},st.style)}
function set(p,v){var ks=p.split('.'),o=st.style;for(var i=0;i<ks.length-1;i++){if(o[ks[i]]==null||typeof o[ks[i]]!=='object')o[ks[i]]={};o=o[ks[i]]}var k=ks[ks.length-1];if(v===undefined)delete o[k];else o[k]=v;if(ks.length>1&&!Object.keys(o).length)set(ks.slice(0,-1).join('.'),undefined)}
function say(t,bad){var s=q('[data-say]');s.textContent=t;s.className='sb-say'+(bad?' bad':'')}
function call(path,method,body){return fetch(api+path,{method:method,headers:H,credentials:'same-origin',body:body===undefined?undefined:JSON.stringify(body)}).then(function(r){return r.json().then(function(j){if(!r.ok)throw new Error(j.message||j.error||'That did not work.');return j})})}
function fill(){qa('[data-k]').forEach(function(el){var v=get(el.getAttribute('data-k')),l=el.getAttribute('data-list');if(el.type==='checkbox')el.checked=v===undefined||!!v;else if(l!==null)el.value=(v||[]).join(l==='\\n'?'\\n':', ');else if(el.type==='color'){if(/^#[0-9a-f]{6}$/i.test(v||''))el.value=v}else el.value=v==null?'':v;el.disabled=!st.edit});
qa('[data-path]').forEach(function(el){el.textContent=get(el.getAttribute('data-path'))||'none'});qa('[data-file]').forEach(function(el){el.disabled=!st.edit});
var d=!!st.style.dark;q('[data-dark]').checked=d;q('[data-dark]').disabled=!st.edit;q('[data-dark-rows]').hidden=!d;q('[data-save]').disabled=!st.edit||!st.dirty;q('[data-publish]').hidden=!st.edit}
function read(el){var k=el.getAttribute('data-k'),l=el.getAttribute('data-list');if(el.type==='checkbox')return set(k,el.checked);if(l!==null){var xs=el.value.split(l==='\\n'?/\\n/:/,/).map(function(x){return x.trim()}).filter(Boolean);return set(k,xs.length?xs:undefined)}
if(el.hasAttribute('data-num'))return set(k,el.value?Number(el.value):undefined);if(el.value===''&&!el.hasAttribute('data-keep'))return set(k,undefined);set(k,el.value);
if(el.type==='color'||/^#[0-9a-f]{6}$/i.test(el.value))qa('[data-k="'+k+'"]').forEach(function(o){if(o!==el)o.value=el.value})}
function changed(){st.dirty=true;q('[data-save]').disabled=!st.edit;say('Not saved yet.');clearTimeout(timer);timer=setTimeout(preview,450)}
function svgImg(svg,alt){var u=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));st.urls.push(u);var i=document.createElement('img');i.src=u;i.alt=alt;return i}
function list(items,cls){var ul=document.createElement('ul');ul.className=cls;items.forEach(function(t){var li=document.createElement('li');li.textContent=t;ul.appendChild(li)});return ul}
function preview(){call('/preview','POST',{style:st.style,files:st.files}).then(function(p){st.urls.forEach(URL.revokeObjectURL);st.urls=[];
qa('[data-ratio]').forEach(function(el){var c=p.contrast.find(function(x){return x.name===el.getAttribute('data-ratio')});el.textContent=c?c.ratio.toFixed(2)+':1, needs '+c.needs+':1':'';el.className='sb-ratio'+(c?(c.ok?' ok':' bad'):'')});
var pr=q('[data-problems]');pr.replaceChildren();if(p.problems.length)pr.appendChild(list(p.problems,'sb-problems'));
var s=q('[data-sample]');s.replaceChildren(p.sample?svgImg(p.sample,'Every layout drawn in this style'):document.createTextNode(''));
var ds=q('[data-decks]'),over=[];ds.replaceChildren();if(!p.decks.length){var n=document.createElement('p');n.className='none-line';n.textContent='No deck follows this style yet. A deck names it with style: '+root.getAttribute('data-address')+', or its scope makes it the default.';ds.appendChild(n)}
p.decks.forEach(function(d){var w=document.createElement('div');w.className='sb-deck';var h=document.createElement('h3'),a=document.createElement('a');a.href='/w/'+d.address;a.textContent=d.address;h.appendChild(a);var c=document.createElement('span');c.className='pill';c.textContent=d.problems.length?d.problems.length+' would not fit':d.slides+' slides fit';h.appendChild(c);w.appendChild(h);if(d.problems.length){w.appendChild(list(d.problems,'sb-problems'));over.push(d.address+': '+d.problems.length)}if(d.sheet){var sh=document.createElement('div');sh.className='sb-sheet';sh.appendChild(svgImg(d.sheet,'The first slides of '+d.address));w.appendChild(sh)}ds.appendChild(w)});
if(p.more){var mo=document.createElement('p');mo.className='f-hint';mo.textContent='And '+p.more+' more decks, checked when you publish.';ds.appendChild(mo)}
var im=q('[data-impact]');im.replaceChildren();if(over.length){im.appendChild(list(['Slides in these decks would not fit this draft. Their authors must cut before it reads well:'].concat(over),'sb-problems'))}
}).catch(function(e){say(e.message,true)})}
function load(){return call('','GET').then(function(j){st.style=j.style;st.version=j.version;st.edit=j.canEdit;st.files={};st.dirty=false;
q('[data-role]').textContent=j.canEdit?'Steward':'Read only';q('[data-edition]').textContent=j.editions.length?'Edition '+j.editions[0].edition+' published':'Never published';
var eds=q('[data-editions]');eds.replaceChildren();j.editions.forEach(function(e){var li=document.createElement('li');li.textContent='Edition '+e.edition+', '+e.publishedAt.slice(0,10)+': '+(e.note||'no note');eds.appendChild(li)});
if(!j.editions.length){var li=document.createElement('li');li.textContent='None yet. Decks cannot name the style until it is published.';eds.appendChild(li)}fill();preview()}).catch(function(e){say(e.message,true)})}
root.addEventListener('input',function(e){var el=e.target.closest('[data-k]');if(!el)return;read(el);changed()});
root.addEventListener('change',function(e){var el=e.target;if(el.matches('[data-dark]')){if(el.checked)st.style.dark=Object.assign({},st.style.colors||{});else delete st.style.dark;fill();return changed()}
if(el.matches('[data-k]')){read(el);return changed()}
if(!el.matches('[data-file]')||!el.files[0])return;var f=el.files[0],path=el.getAttribute('data-dir')+'/'+f.name.replace(/[^A-Za-z0-9._-]+/g,'-'),r=new FileReader();r.onload=function(){st.files[path]=String(r.result).split(',')[1];set(el.getAttribute('data-file'),path);if(el.getAttribute('data-file')==='font.regular'&&!get('font.family'))set('font.family',f.name.replace(/[-_ ]?(Regular)?\\.ttf$/i,''));fill();changed()};r.readAsDataURL(f)});
q('[data-save]').addEventListener('click',function(){var b=this;b.disabled=true;say('Saving.');call('','PUT',{style:st.style,files:st.files,expectedVersion:st.version}).then(function(j){say(j.message.split('\\n')[0]);return load()}).catch(function(e){say(e.message,true);b.disabled=false})});
q('[data-go-publish]').addEventListener('click',function(){if(st.dirty)return say('Save the draft first; an edition is the saved draft.',true);var b=this,note=q('[data-note]').value.trim();b.disabled=true;say('Publishing.');
call('/publish','POST',{note:note}).then(function(j){var bad=j.decks.filter(function(d){return d.problems.length}).length;say('Published edition '+j.edition.edition+'. '+(bad?bad+' deck(s) now have slides that do not fit.':'Every deck that follows it fits.'),bad>0);b.disabled=false;q('[data-note]').value='';return load()}).catch(function(e){say(e.message,true);b.disabled=false})});
load()})();`;
