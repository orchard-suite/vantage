/**
 * What the list engine does in the browser. The Display popover saves each
 * change to the reader's preferences (one name per view, keyed by place)
 * and draws the page again; Reset drops the reader's own; an author sets
 * the default for everyone on the space. A view picked from the tabs is
 * remembered once the page has drawn it. A row a person may order drags to
 * its place; a drop on another group asks the hub for the change that
 * group stands for (a move, or a label), through the same verbs the API
 * and the agents call. The board's phone tabs show one column; the tree
 * folds a parent's parts.
 */
export const LIST_SCRIPT = `(function(){
var disp=document.querySelector('.disp');
function prefs(){return fetch('/api/v1/me/prefs',{credentials:'same-origin'}).then(function(r){return r.json()}).then(function(j){return j.prefs||{}})}
function say(t){var s=document.querySelector('.disp .pnote,.ls-say');if(s)s.textContent=t}
function again(){var u=new URL(location.href);u.searchParams.delete('view');location.assign(u.toString())}
function keep(patch,view){var place=disp.dataset.place,v=view||disp.dataset.view;return prefs().then(function(p){var body={};
if(patch){var name='display.'+v,rec=Object.assign({},p[name]||{});rec[place]=Object.assign({},JSON.parse(disp.dataset.now),patch);body[name]=rec}
if(view){var vs=Object.assign({},p['display.view']||{});vs[place]=view;body['display.view']=vs}
return vtSend('PUT','/api/v1/me/prefs',body)})}
if(disp){
disp.addEventListener('vt-pick',function(e){var t=e.target,name=t.dataset&&t.dataset.name,val=e.detail&&e.detail.value;if(!name||!val)return;
var patch={};patch[name]=val;var done=name==='view'?keep(null,val):keep(patch);done.then(again).catch(function(err){say(err.message||'That was not saved.')})});
disp.addEventListener('click',function(e){var c=e.target.closest('[data-prop]');if(c){var now=JSON.parse(disp.dataset.now),id=c.dataset.prop,on=c.getAttribute('aria-pressed')!=='true',props=now.props.filter(function(x){return x!==id});if(on)props.push(id);
var all=[].slice.call(disp.querySelectorAll('[data-prop]')).map(function(x){return x.dataset.prop});props.sort(function(a,b){return all.indexOf(a)-all.indexOf(b)});c.setAttribute('aria-pressed',String(on));keep({props:props}).then(again).catch(function(err){say(err.message||'That was not saved.')});return}
if(e.target.closest('[data-display-reset]')){var place=disp.dataset.place,v=disp.dataset.view;prefs().then(function(p){var body={},name='display.'+v,rec=Object.assign({},p[name]||{}),vs=Object.assign({},p['display.view']||{});delete rec[place];delete vs[place];body[name]=rec;body['display.view']=vs;return vtSend('PUT','/api/v1/me/prefs',body)}).then(again).catch(function(err){say(err.message||'That was not reset.')});return}
if(e.target.closest('[data-display-share]')){vtSend('PUT',disp.dataset.shared,{view:disp.dataset.view,display:JSON.parse(disp.dataset.now)}).then(function(){say('Set as everyone\\'s default. A reader\\'s own choice still wins.')}).catch(function(err){say(err.message||'That was not set.')})}});
var rem=document.querySelector('[data-remember-view]');if(rem)keep(null,rem.dataset.rememberView).catch(function(){});
/* A board's shared view the address opened is the one the reader opens next (VAN-3101). */
var bvr=document.querySelector('[data-remember-board]');if(bvr)prefs().then(function(p){var rec=Object.assign({},p['board.view']||{});rec[disp.dataset.place]=bvr.dataset.rememberBoard;return vtSend('PUT','/api/v1/me/prefs',{'board.view':rec})}).catch(function(){});
}
/* A cell's plus makes an item there: made in the kind, given the cell's labels, then moved to its state through the one gate. */
document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('[data-add]');if(!a)return;var title=(window.prompt('Title of the new item')||'').trim();if(!title)return;
var drops=JSON.parse(a.dataset.add);drops=Array.isArray(drops)?drops:[drops];var labels={},to=null;drops.forEach(function(d){if(d.move!==undefined)to=d.move;else if(d.value!=='')labels[d.label]=d.value});
vtSend('PUT','/api/v1/items',{kind:a.dataset.kind,title:title,labels:labels},once()).then(function(made){var key=made.key,start=a.dataset.start;
if(!to||!key||to===start)return;return vtSend('POST','/api/v1/items/'+encodeURIComponent(key)+'/move',{to:to},once()).catch(function(err){throw new Error(key+' was made in '+start+'; it did not move to '+to+': '+(err.message||'refused'))})}).then(function(){location.reload()}).catch(function(err){sayList(err.message||'That item was not made.')})});
/* An author saves the board as it stands as a shared view, or removes the one open. */
function goView(id){var u=new URL(location.href);u.searchParams.set('bv',id);location.assign(u.toString())}
document.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('[data-bv-save]');if(b){var name=(window.prompt('Name this view. Everyone who opens this board can pick it.')||'').trim();if(!name)return;
var id=name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,40)||'view',body=Object.assign({name:name},JSON.parse(b.dataset.bvNow));
vtSend('PUT',b.dataset.bvSave+'/views/'+id,body).then(function(){goView(id)}).catch(function(err){sayList(err.message||'That view was not saved.')});return}
var r=e.target.closest&&e.target.closest('[data-bv-remove]');if(r){if(!window.confirm('Remove the view '+r.dataset.bvName+' for everyone?'))return;vtSend('DELETE',r.dataset.bvRemove).then(function(){goView('all')}).catch(function(err){sayList(err.message||'That view was not removed.')})}});
/* Filter opens the filter bar and puts the cursor in the query. */
document.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('[data-filter-toggle]');if(!b)return;var bar=document.getElementById(b.getAttribute('aria-controls'));if(!bar)return;var open=bar.hidden;bar.hidden=!open;b.setAttribute('aria-expanded',String(open));if(open){var q=bar.querySelector('input[name=query]');if(q)q.focus()}});
/* A row in focus opens in the peek on Enter, as a click does. */
document.addEventListener('keydown',function(e){if(e.key!=='Enter'&&e.key!==' ')return;var r=e.target;if(!r.matches||!r.matches('.peek-host [data-peek]')||r.getAttribute('aria-current')==='true')return;e.preventDefault();e.stopImmediatePropagation();r.click()},true);
/* Drag to order, and drop on a group to change it. */
var dragged=null;
function once(){return {'idempotency-key':crypto.randomUUID()}}
function sayList(t){var s=document.querySelector('.ls-say');if(s){s.textContent=t;s.hidden=false}}
document.addEventListener('dragstart',function(e){var r=e.target.closest&&e.target.closest('[data-drag]');if(!r)return;dragged=r;r.classList.add('dragging');e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',r.dataset.key)});
document.addEventListener('dragend',function(){if(dragged)dragged.classList.remove('dragging');dragged=null;document.querySelectorAll('.drop-on,.drop-before,.drop-after').forEach(function(x){x.classList.remove('drop-on','drop-before','drop-after')})});
function target(e){var row=e.target.closest&&e.target.closest('[data-key]');var grp=e.target.closest&&e.target.closest('[data-drop]');return {row:row&&row!==dragged&&row.closest('.peek-host')?row:null,grp:grp}}
document.addEventListener('dragover',function(e){if(!dragged)return;var t=target(e);if(!t.row&&!t.grp)return;e.preventDefault();document.querySelectorAll('.drop-on,.drop-before,.drop-after').forEach(function(x){x.classList.remove('drop-on','drop-before','drop-after')});
if(t.row){var b=t.row.getBoundingClientRect();t.row.classList.add(e.clientY<b.top+b.height/2?'drop-before':'drop-after')}else t.grp.classList.add('drop-on')});
document.addEventListener('drop',function(e){if(!dragged)return;var t=target(e);if(!t.row&&!t.grp)return;e.preventDefault();var key=dragged.dataset.key,from=dragged.dataset.drop||'',to=t.row?(t.row.dataset.drop||''):(t.grp.dataset.drop||'');
var list=function(s){if(!s)return [];var v=JSON.parse(s);return Array.isArray(v)?v:[v]},had=list(from).map(function(x){return JSON.stringify(x)}),calls=[];
list(to).forEach(function(d){if(had.indexOf(JSON.stringify(d))>=0)return;calls.push(d.move!==undefined?function(){return vtSend('POST','/api/v1/items/'+encodeURIComponent(key)+'/move',{to:d.move},once())}:function(){var l={};l[d.label]=d.value===''?null:d.value;return vtSend('PUT','/api/v1/items',{item:key,labels:l},once())})});
if(t.row){var b=t.row.getBoundingClientRect(),place=e.clientY<b.top+b.height/2?{before:t.row.dataset.key}:{after:t.row.dataset.key};calls.push(function(){return vtSend('PUT','/api/v1/items',{item:key,place:place},once())})}
if(!calls.length)return;calls.reduce(function(p,f){return p.then(f)},Promise.resolve()).then(function(){location.reload()}).catch(function(err){sayList(err.message||'That did not land.')})});
/* The board's phone tabs: one column at a time. */
document.addEventListener('click',function(e){var tab=e.target.closest('.bd-tabs [data-col]');if(tab){var b=tab.closest('.ls-board');b.querySelectorAll('.bd-tabs [data-col]').forEach(function(x){x.setAttribute('aria-selected',String(x===tab))});b.querySelectorAll('.bd-col').forEach(function(c){var on=c.dataset.col===tab.dataset.col;c.classList.toggle('on',on);if(on&&c.tagName==='DETAILS')c.open=true});return}
/* The tree: a parent folds its parts; expand or collapse them all. */
var tog=e.target.closest('button.tr-tog');if(tog){var row=tog.closest('[data-key]'),open=tog.getAttribute('aria-expanded')!=='true';tog.setAttribute('aria-expanded',String(open));
row.parentElement.querySelectorAll('[data-under~="'+row.dataset.key+'"]').forEach(function(r){if(open){var ups=(r.dataset.under||'').split(' ');var shut=ups.some(function(k){var p=row.parentElement.querySelector('[data-key="'+k+'"] button.tr-tog');return p&&p.getAttribute('aria-expanded')==='false'});r.hidden=shut}else r.hidden=true});return}
var all=e.target.closest('[data-tree]');if(all){var open2=all.dataset.tree==='open',t=all.closest('.ls-tree');t.querySelectorAll('button.tr-tog').forEach(function(b){b.setAttribute('aria-expanded',String(open2))});t.querySelectorAll('[data-under]').forEach(function(r){r.hidden=!open2})}});
})();`;
