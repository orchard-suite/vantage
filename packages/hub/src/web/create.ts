/**
 * Create (VAN-5017): C anywhere but in a field, "+ New" in the top bar, or
 * the bottom bar's round button. Title first, then what it is (an item of
 * any kind the reader may file in, a record in a registry they write, a
 * page, or a diagram), and the space. An item may go straight to the
 * reader's agents. It writes through the hub's own APIs and opens what it
 * made. The full diagram editor and Import stay one link away. A project
 * (VAN-0007) is a name and a starter, in a new space or one the reader
 * writes; the hub writes the kinds behind it.
 */
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { spaceTile } from './shell-panel.ts';
import type { FrameWorkspace, PageAction } from './frame.ts';
import type { ShellSpace } from './shell-data.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import { PROJECT_STARTERS } from '../tracking/project-starters.ts';

/** A space the reader may write in, as create offers it. */
export interface CreateSpace {
  readonly slug: string;
  readonly name: string;
  readonly kinds: ShellSpace['kinds'];
  readonly registries: ShellSpace['registries'];
  /** The plans it starts from (VAN-0007), each a link to its Start one like this. */
  readonly starters: NonNullable<ShellSpace['starters']>;
}

/** The spaces create offers, the one the page is in first, then the reader's own, then the rest by name; a space's task lists lead its kinds, so one line adds a task. */
export function createSpaces(workspaces: readonly FrameWorkspace[], spaces: Readonly<Record<string, ShellSpace>>, open: string | undefined): CreateSpace[] {
  const rank = (slug: string): number => (slug === open ? 0 : spaces[slug]?.own ? 1 : 2);
  return workspaces
    .filter((w) => spaces[w.slug]?.author && !w.mirror)
    .sort((a, b) => rank(a.slug) - rank(b.slug) || a.name.localeCompare(b.name))
    .map((w) => ({ slug: w.slug, name: w.name, kinds: [...spaces[w.slug]!.kinds].sort((a, b) => Number(b.task ?? false) - Number(a.task ?? false)), registries: spaces[w.slug]!.registries, starters: spaces[w.slug]!.starters ?? [] }));
}

const FORMS = [
  ['item', 'Item', ico('board', 14)],
  ['record', 'Record', '<span class="seal" aria-hidden="true"></span>'],
  ['page', 'Page', ico('page', 14)],
  ['diagram', 'Diagram', ico('diagram', 14)],
  ['project', 'Project', ico('layers', 14)],
] as const;

/** The dialog; its spaces ride along as data, so picking one redraws the kinds and registries it offers. A project may start in a new space only for a reader the hub lets make one (TEAM_WORKSPACES); everyone else starts it in a space they write. Absent when the reader can write nowhere. */
export function createDialog(list: readonly CreateSpace[], makesSpaces: boolean): string {
  if (!list.length) return '';
  const first = list[0]!;
  const tiles = Object.fromEntries(list.map((s) => [s.slug, spaceTile(s)]));
  const data = JSON.stringify({ spaces: list, tiles, starters: PROJECT_STARTERS, newSpace: makesSpaces }).replace(/</g, '\\u003c');
  const spaceItems = list.map((s, i) => `<button type="button" role="menuitemradio" aria-checked="${i === 0}" data-value="${escapeHtml(s.slug)}">${spaceTile(s)}${escapeHtml(s.name)}</button>`).join('');
  const starters = PROJECT_STARTERS.map((s, i) => `<button type="button" aria-pressed="${i === 0}" data-starter="${s.id}">${escapeHtml(s.name)}</button>`).join('');
  const forms = FORMS.map(([id, label, icon], i) => `<button type="button" aria-pressed="${i === 0}" data-value="${id}">${icon}${label}</button>`).join('');
  return `<dialog class="create" id="create" aria-label="Create"><form class="sheet" data-create-form novalidate>
<div class="sh"><div class="select left" data-name="space"><button type="button" class="selbtn" aria-haspopup="menu" aria-expanded="false" aria-label="Space"><span class="lbl">${spaceTile(first)}${escapeHtml(first.name)}</span>${ico('chevron', 12)}</button><div class="menu" role="menu">${makesSpaces ? `<button type="button" class="for-project" role="menuitemradio" aria-checked="false" data-value="">${ico('plus', 14)}A new space</button>` : ''}${spaceItems}</div></div><span class="crumb-sep" aria-hidden="true">${ico('right', 12)}</span><div class="seg vt-seg typeseg" role="group" aria-label="What to create" data-name="form">${forms}</div><span class="sp"></span><button type="button" class="ib" data-create-close aria-label="Close">${ico('close', 16)}</button></div>
<label class="sr-only" for="create-title">Title</label><textarea class="tt" id="create-title" name="title" rows="1" maxlength="300" placeholder="Title" required></textarea>
<label class="sr-only" for="create-desc">Description</label><textarea class="desc" id="create-desc" name="desc" rows="2" maxlength="20000" placeholder="Add a description, what done looks like"></textarea>
<div class="chips"><span class="for-item" data-kinds></span><span class="for-record" data-registries></span><span class="for-record" data-cats></span></div>
<div class="who for-item"><div class="who-h"><b>Who does it</b><div class="whoseg" role="group" aria-label="Who does it"><button type="button" aria-pressed="true" data-who="self">${ico('user', 14)}I hold it</button><button type="button" aria-pressed="false" data-who="agent">${ico('floor', 14)}Hand to an agent</button></div></div><p class="f-hint" data-who-hint>You own it. Nobody holds it until someone claims it.</p></div>
<p class="f-hint for-item" data-starters></p>
<div class="who for-project"><div class="who-h"><b>Start from</b><div class="whoseg" role="group" aria-label="Start from">${starters}</div></div><p class="f-hint" data-starter-hint>${escapeHtml(PROJECT_STARTERS[0].blurb)} The hub sets up what it needs; nobody writes a file.</p></div>
<div class="who for-diagram"><p class="f-hint">Starts with one box to change. <a class="link" data-create-editor href="/new?in=${encodeURIComponent(first.slug)}">Open the full editor</a> or <a class="link" data-create-import href="/import/${encodeURIComponent(first.slug)}">import a drawing</a> instead.</p></div>
<p class="f-hint bad" role="alert" hidden></p>
<div class="sf"><span class="sp"></span><button type="button" class="btn" data-create-close>Cancel</button><button type="submit" class="btn primary" data-create-go>Create<kbd>⌘↵</kbd></button></div>
</form><script type="application/json" id="create-data">${data}</script></dialog>`;
}

/**
 * The first text of a new page or diagram, as create sends it: a page is one
 * doc view with the description as its words; a diagram is one box in one
 * view. Kept apart from the script so a test sends exactly this to the API.
 */
export const DOC_YAML = `function vtDocYaml(form,title,desc){function slugWord(t){return t.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,40)||'page'}
function yamlText(t){return JSON.stringify(t)}
function indent(t){return t.split('\\n').map(function(l){return '      '+l}).join('\\n')}
return form==='page'?'title: '+yamlText(title)+'\\nviews:\\n  - id: '+slugWord(title)+'\\n    kind: doc\\n    title: '+yamlText(title)+'\\n    text: |\\n'+indent(desc||'Write here.')+'\\n':'title: '+yamlText(title)+'\\n'+(desc?'description: '+yamlText(desc.split('\\n')[0])+'\\n':'')+'nodes:\\n  - name: First box\\nviews:\\n  - id: overview\\n    title: Overview\\n'}`;

/** Opens on C (never while typing), "+ New", or anything marked data-create (with data-create-space to pick a space); writes through the API and opens what it made. */
export const CREATE_SCRIPT = `${DOC_YAML}
(function(){var d=document.getElementById('create');if(!d)return;var f=d.querySelector('form'),data=JSON.parse(document.getElementById('create-data').textContent),form='item',space=data.spaces[0].slug,kind='',reg='',cat='',who='self',starter=data.starters[0].id,NEW={slug:'',name:'A new space',kinds:[],registries:[],starters:[]},say=f.querySelector('[role=alert]'),go=f.querySelector('[data-create-go]');
function esc(s){return String(s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function sp(){return data.spaces.filter(function(s){return s.slug===space})[0]||NEW}
function menu(name,label,list,cur){if(!list.length)return '<span class="f-hint">'+esc(sp().name)+' has no '+label+'</span>';return '<div class="select left" data-name="'+name+'"><button type="button" class="selbtn" aria-haspopup="menu" aria-expanded="false" aria-label="'+label+'"><span class="lbl"><span class="key">'+esc(cur.prefix)+'</span> '+esc(cur.name)+'</span>'+d.querySelector('.selbtn svg').outerHTML+'</button><div class="menu" role="menu">'+list.map(function(k){return '<button type="button" role="menuitemradio" aria-checked="'+(k.prefix===cur.prefix)+'" data-value="'+esc(k.prefix)+'"><span class="key">'+esc(k.prefix)+'</span>'+esc(k.name)+'</button>'}).join('')+'</div></div>'}
function draw(){var s=sp();if(!s.kinds.some(function(k){return k.prefix===kind}))kind=s.kinds[0]?s.kinds[0].prefix:'';if(!s.registries.some(function(r){return r.prefix===reg}))reg=s.registries[0]?s.registries[0].prefix:'';
f.querySelector('[data-kinds]').innerHTML=menu('kind','kinds of work',s.kinds,s.kinds.filter(function(k){return k.prefix===kind})[0]||{});
f.querySelector('[data-registries]').innerHTML=menu('registry','decision registries',s.registries,s.registries.filter(function(r){return r.prefix===reg})[0]||{});
var r=s.registries.filter(function(x){return x.prefix===reg})[0],cats=r?r.categories.map(function(c){return{prefix:String(c.digit),name:c.name}}):[];if(!cats.some(function(c){return c.prefix===cat}))cat=cats[0]?cats[0].prefix:'';f.querySelector('[data-cats]').innerHTML=r?menu('category','categories',cats,cats.filter(function(c){return c.prefix===cat})[0]||{}):'';
var st=s.starters||[],sl=f.querySelector('[data-starters]');sl.hidden=!st.length;sl.innerHTML=st.length?'Or start a plan like one you ran before: '+st.map(function(x){return '<a class="link" href="/w/'+encodeURIComponent(s.slug)+'/work/'+encodeURIComponent(x.key)+'#stamp-title">'+esc(x.title)+'</a>'}).join(', ')+'.':'';
f.setAttribute('data-form',form);f.querySelector('textarea[name=title]').placeholder=form==='project'?'Project name':'Title';f.querySelector('[data-create-editor]').href='/new?in='+encodeURIComponent(space);f.querySelector('[data-create-import]').href='/import/'+encodeURIComponent(space);
f.querySelector('textarea[name=desc]').placeholder=form==='record'?'The decision in a sentence or two':form==='page'?'The first words of the page':form==='diagram'?'What the diagram shows':'Add a description, what done looks like';
go.firstChild.textContent=form==='item'&&who==='agent'?'Create and hand off':form==='project'?'Start project':'Create';go.disabled=(form==='item'&&!kind)||(form==='record'&&!reg)||(form!=='project'&&!space)}
function pickSpace(slug){space=slug;var b=d.querySelector('[data-name=space] .selbtn .lbl');b.innerHTML=(slug?data.tiles[slug]:'')+esc(sp().name);d.querySelectorAll('[data-name=space] [role=menuitemradio]').forEach(function(x){x.setAttribute('aria-checked',String(x.getAttribute('data-value')===slug))});draw()}
function pickForm(v){form=v;if(v!=='project'&&!space)pickSpace(data.spaces[0].slug);d.querySelectorAll('[data-name=form] button').forEach(function(x){x.setAttribute('aria-pressed',String(x.getAttribute('data-value')===v))});draw()}
function open(o){o=o||{};say.hidden=true;delete f.dataset.key;if(o.space&&data.spaces.some(function(s){return s.slug===o.space}))pickSpace(o.space);if(o.form)pickForm(o.form);if(o.form==='project'&&!o.space)pickSpace(data.newSpace?'':data.spaces[0].slug);draw();if(!d.open)d.showModal();f.querySelector('textarea[name=title]').focus()}
window.vtCreate=open;
d.addEventListener('vt-pick',function(e){var n=e.target.getAttribute('data-name'),v=e.detail.value;if(n==='space')pickSpace(v);else if(n==='form')pickForm(v);else if(n==='kind')kind=v,draw();else if(n==='registry')reg=v,draw();else if(n==='category')cat=v,draw()});
d.addEventListener('click',function(e){if(e.target===d||e.target.closest('[data-create-close]')){d.close();return}var st=e.target.closest('[data-starter]');if(st){starter=st.getAttribute('data-starter');d.querySelectorAll('[data-starter]').forEach(function(x){x.setAttribute('aria-pressed',String(x===st))});f.querySelector('[data-starter-hint]').textContent=data.starters.filter(function(s){return s.id===starter})[0].blurb+' The hub sets up what it needs; nobody writes a file.';return}var w=e.target.closest('[data-who]');if(w){who=w.getAttribute('data-who');d.querySelectorAll('[data-who]').forEach(function(x){x.setAttribute('aria-pressed',String(x===w))});f.querySelector('[data-who-hint]').textContent=who==='agent'?'You own it. Your first free agent picks it up and starts.':'You own it. Nobody works on it until someone picks it up.';draw()}});
document.addEventListener('click',function(e){var b=e.target.closest('[data-create]');if(!b)return;e.preventDefault();open({space:b.getAttribute('data-create-space')||undefined,form:b.getAttribute('data-create-as')||undefined})});
document.addEventListener('keydown',function(e){if(e.key!=='c'||e.metaKey||e.ctrlKey||e.altKey||vtTyping(e.target)||document.querySelector('dialog[open]'))return;e.preventDefault();open()});
f.addEventListener('keydown',function(e){if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)){e.preventDefault();f.requestSubmit()}else if(e.key==='Enter'&&e.target.name==='title'){e.preventDefault();f.requestSubmit()}});
f.addEventListener('submit',function(e){e.preventDefault();var title=f.querySelector('textarea[name=title]').value.trim(),desc=f.querySelector('textarea[name=desc]').value.trim(),done;
if(!title){say.textContent='Give it a title first.';say.hidden=false;f.querySelector('textarea[name=title]').focus();return}go.disabled=true;say.hidden=true;var key=f.dataset.key||(f.dataset.key=(crypto.randomUUID?crypto.randomUUID():String(Date.now())+Math.random()));
if(form==='project')done=vtSend('POST','/api/v1/projects',Object.assign({name:title,starter:starter},space?{space:space}:{})).then(function(j){return '/w/'+encodeURIComponent(j.space)+'?tab=work&kind='+encodeURIComponent(j.kinds[0].prefix)});
else if(form==='item')done=vtSend('PUT','/api/v1/items',Object.assign({kind:kind,title:title,owner:'me'},desc?{body:desc}:{},who==='agent'?{delegate:true}:{}),{'idempotency-key':key}).then(function(j){if(!j.key)throw new Error(j.line||'Could not save. Try again.');return '/w/'+encodeURIComponent(space)+'/work/'+encodeURIComponent(j.key)});
else if(form==='record')done=vtSend('POST','/api/v1/registries/'+encodeURIComponent(reg)+'/decisions',{title:title,status:'proposed',category:Number(cat),decidedOn:new Date().toLocaleDateString('en-CA'),context:'',decision:desc,consequences:''}).then(function(j){return '/w/'+encodeURIComponent(space)+'/decisions/'+encodeURIComponent(j.decision.ref)});
else{var y=vtDocYaml(form,title,desc);
done=vtSend('POST','/api/v1/workspaces/'+encodeURIComponent(space)+'/documents',{name:title,yaml:y,message:'Created in Vantage'}).then(function(j){return '/w/'+encodeURIComponent(space)+'/'+encodeURIComponent(j.document.slug)})}
done.then(function(href){location.href=href}).catch(function(x){say.textContent=x.message;say.hidden=false;go.disabled=false})});
})();`;

/** New project on the Desk: the create dialog as a project, in a new space for a reader who may make one, else in the first space create offers. */
export const NEW_PROJECT: PageAction = { label: 'New project', icon: 'plus', primary: true, data: { create: '', 'create-as': 'project' } };

/** New project on a space the reader writes: the create dialog as a project, in that space. */
export const newProjectIn = (slug: string): PageAction => ({ ...NEW_PROJECT, data: { ...NEW_PROJECT.data, 'create-space': slug } });

/** Whether a space's pages offer New project: the reader writes it, it is no copy of another system, and it is no restricted area. */
export const startsProjects = (ws: Pick<AccessibleWorkspace, 'role' | 'kind'>, visiting: boolean, mirrored: boolean): boolean => ws.role === 'author' && !visiting && !mirrored && ws.kind !== 'area';
