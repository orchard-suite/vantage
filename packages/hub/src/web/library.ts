/**
 * What every list of documents shares: whose space is whose, how long ago,
 * a document's state pill, its star, and its menu (move to a folder,
 * delete), with the script that acts on them. The Library draws the cards
 * (library-page.ts).
 */
import { ownSpace } from '../areas/area.ts';
import { AREA_NAME } from '../areas/words.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import type { HomeDocument } from './home-data.ts';
import { escapeHtml } from './html.ts';
import { updatedLabel } from '../day.ts';
import { ico } from './icons.ts';

export type Sort = 'recent' | 'name';
export type Layout = 'grid' | 'list';

export const isMine = (w: AccessibleWorkspace, userId: string): boolean => w.kind === 'personal' && w.owner_user_id === userId;

/** Whether a space is the reader's own: their personal space, or the restricted area inside it (VAN-2025). */
export const isOwn = (w: AccessibleWorkspace, userId: string): boolean => ownSpace(w) && w.owner_user_id === userId;
export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** "3h ago" for a card; the exact time rides in the title. */
export function when(d: Date, now: number): string {
  return updatedLabel(d, now).replace(/^Updated /, '').replace(/^just now$/, 'Just now');
}

/** Your own space is "Your space" and the area inside it Restricted; everyone else's keeps its name. */
export function spaceName(w: Pick<AccessibleWorkspace, 'kind' | 'owner_user_id' | 'name'>, userId: string): string {
  if (w.owner_user_id === userId && w.kind === 'personal') return 'Your space';
  return w.owner_user_id === userId && w.kind === 'area' ? AREA_NAME : w.name;
}

/** What a card says about its state: still drawing, out of step with its sources, or live from them. */
export function statusPill(d: HomeDocument): string {
  if (!d.rendered) return '<span class="pill info busy">Rendering</span>';
  if (d.drift) return `<span class="pill warn" title="Boxes that no longer match what the sources found">${d.drift} drifted</span>`;
  if (d.sources.length) return `<span class="pill ok" title="${escapeHtml(d.sources.join(', '))}">Live from ${escapeHtml(d.sources[0]!)}${d.sources.length > 1 ? ` +${d.sources.length - 1}` : ''}</span>`;
  return '';
}

export function docUrl(w: Pick<AccessibleWorkspace, 'slug'>, d: Pick<HomeDocument, 'slug'>): string {
  return `/w/${encodeURIComponent(w.slug)}/${encodeURIComponent(d.slug)}`;
}

/** The star toggle; the script below flips it through the API. */
export function starButton(d: HomeDocument): string {
  return `<button class="star-btn" type="button" data-star="${escapeHtml(d.id)}" aria-pressed="${d.starred}" aria-label="${d.starred ? 'Remove the star from' : 'Star'} ${escapeHtml(d.name)}" title="${d.starred ? 'Starred' : 'Star'}">${ico('star', 15)}</button>`;
}

/** The card's menu: move to a folder (authors, on a workspace page) and delete (as the workspace's rule lets), with a second step to confirm. */
export function moreMenu(d: HomeDocument, folders: readonly LibraryFolder[] | undefined, deletable: boolean, restricted = false): string {
  if (!folders && !deletable && !restricted) return '';
  const id = escapeHtml(d.id);
  const name = escapeHtml(d.name);
  let move = '';
  if (folders) {
    const items = folders.map((f) => `<button type="button" role="menuitem" data-move="${id}" data-folder="${escapeHtml(f.id)}"${f.id === d.folderId ? ' aria-current="true"' : ''}>${ico('layers', 14)}<span>${escapeHtml(f.name)}</span>${f.id === d.folderId ? `<span class="k">${ico('check', 13)}</span>` : ''}</button>`).join('');
    const out = d.folderId ? `<div role="separator"></div><button type="button" role="menuitem" data-move="${id}" data-folder="">Take out of the folder</button>` : '';
    const none = folders.length ? '' : '<p class="group f-hint">No folders yet. Make one above the list.</p>';
    move = `<div class="group caps">Move to</div>${none}${items}${out}`;
  }
  const del = deletable
    ? `${move ? '<div role="separator"></div>' : ''}<button type="button" role="menuitem" class="bad" data-ask-delete>${ico('trash', 14)}<span>Delete diagram</span></button><div class="del-ask" hidden><p>Delete <b>${name}</b> with its history, comments, and links? You cannot undo this.</p><div class="del-acts"><button class="btn ghost sm" type="button" data-ask-cancel>Keep it</button><button class="btn danger sm" type="button" data-delete="/api/v1/documents/${encodeURIComponent(d.id)}">Delete</button></div></div>`
    : '';
  // In a person's own restricted area: a copy in their personal space without the restricted blocks (VAN-2025).
  const open = restricted ? `<button type="button" role="menuitem" data-open-copy="${id}" title="A copy in your space, without the restricted blocks">${ico('copy', 14)}<span>Make an open copy</span></button>${move || del ? '<div role="separator"></div>' : ''}` : '';
  return `<details class="card-more"><summary class="btn ghost sm icon" aria-label="More for ${name}" title="More">${ico('more', 15)}</summary><div class="menu" role="menu">${open}${move}${del}</div></details>`;
}

export interface LibraryFolder {
  readonly id: string;
  readonly name: string;
  readonly count: number;
}

/**
 * Stars, folder moves, and deletes through the API with the page's CSRF
 * token. A star flips in place; a move or a delete reloads, since the card
 * may leave the list shown. A delete asks once more inside the menu. A form
 * with `data-submit` posts its named fields there; a form with its own
 * script keeps `data-api`, so this one never takes it.
 */
export const LIBRARY_SCRIPT = `(function(){var m=document.querySelector('meta[name=csrf]');function call(method,url,body){var h={};if(m)h['x-csrf-token']=m.content;if(body)h['content-type']='application/json';return fetch(url,{method:method,headers:h,credentials:'same-origin',body:body?JSON.stringify(body):undefined}).then(function(r){if(!r.ok)return r.json().then(function(j){throw new Error((j.details&&j.details.say)||j.error||'That did not work.')});return r})}
function say(t){var x=document.getElementById('toast');if(!x)return;x.querySelector('span').textContent=t;x.hidden=false;setTimeout(function(){x.hidden=true},3500)}
document.addEventListener('click',function(e){var s=e.target.closest('[data-star]');if(s){e.preventDefault();var on=s.getAttribute('aria-pressed')!=='true';s.setAttribute('aria-pressed',String(on));call(on?'PUT':'DELETE','/api/v1/documents/'+encodeURIComponent(s.getAttribute('data-star'))+'/star').then(function(){s.title=on?'Starred':'Star'}).catch(function(x){s.setAttribute('aria-pressed',String(!on));say(x.message)});return}
var oc=e.target.closest('[data-open-copy]');if(oc){e.preventDefault();oc.disabled=true;call('POST','/api/v1/documents/'+encodeURIComponent(oc.getAttribute('data-open-copy'))+'/open-copy').then(function(r){return r.json()}).then(function(j){location.href=j.url}).catch(function(x){oc.disabled=false;say(x.message)})}
var mv=e.target.closest('[data-move]');if(mv){e.preventDefault();var f=mv.getAttribute('data-folder');call('PUT','/api/v1/documents/'+encodeURIComponent(mv.getAttribute('data-move'))+'/folder',{folderId:f||null}).then(function(){location.reload()}).catch(function(x){say(x.message)})}});
document.addEventListener('submit',function(e){var f=e.target.closest('form[data-submit]');if(!f)return;e.preventDefault();var b={};[].forEach.call(f.elements,function(el){if(el.name)b[el.name]=el.value});var go=f.querySelector('button[type=submit],button:not([type])');if(go)go.disabled=true;
call(f.getAttribute('data-method')||'POST',f.getAttribute('data-submit'),b).then(function(r){return r.status===204?{}:r.json()}).then(function(j){var next=f.getAttribute('data-next');if(next){location.href=next}else{location.reload()}}).catch(function(x){say(x.message);if(go)go.disabled=false})});
document.addEventListener('click',function(e){var a=e.target.closest('[data-ask-delete]');if(a){e.preventDefault();var q=a.nextElementSibling;a.hidden=true;q.hidden=false;q.querySelector('[data-delete]').focus();return}var k=e.target.closest('[data-ask-cancel]');if(k){e.preventDefault();var w=k.closest('.del-ask');w.hidden=true;w.previousElementSibling.hidden=false;w.previousElementSibling.focus()}});
document.addEventListener('click',function(e){var d=e.target.closest('[data-delete]');if(!d)return;e.preventDefault();d.disabled=true;call('DELETE',d.getAttribute('data-delete')).then(function(){var n=d.getAttribute('data-next');if(n)location.href=n;else location.reload()}).catch(function(x){say(x.message);d.disabled=false})});
document.addEventListener('click',function(e){[].forEach.call(document.querySelectorAll('details.card-more[open]'),function(x){if(x.contains(e.target))return;x.open=false;var q=x.querySelector('.del-ask');if(q){q.hidden=true;q.previousElementSibling.hidden=false}})})})();`;
