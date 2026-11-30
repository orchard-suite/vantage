/**
 * The admin console's setting for favorites (VAN-5012): the workspaces the
 * organization pins to the top of everyone's sidebar, each at its position
 * among a person's own favorites, and whether a person may hide one. It
 * saves through PUT /api/v1/favorites, the same write as the API and the
 * text address `favorites`.
 */
import { escapeHtml } from './html.ts';
import type { FavoritesSetting } from '../favorites/model.ts';

export interface PinTarget {
  readonly slug: string;
  readonly name: string;
}

function pinRow(targets: readonly PinTarget[], pin: { workspace: string; at: number } | undefined): string {
  const options = targets.map((t) => `<option value="${escapeHtml(t.slug)}"${pin?.workspace === t.slug ? ' selected' : ''}>${escapeHtml(t.name)} (${escapeHtml(t.slug)})</option>`).join('');
  return `<li class="fav-pin"><select class="field" name="workspace" aria-label="Pinned workspace">${options}</select><label class="fav-at">Position <input class="field" type="number" name="at" min="0" max="1000" step="1" value="${pin?.at ?? 0}"></label><button type="button" class="btn ghost sm" data-pin-remove>Remove</button></li>`;
}

export function favoritesSettingSection(setting: FavoritesSetting, targets: readonly PinTarget[]): string {
  const rows = setting.pinned.map((p) => pinRow(targets, p)).join('');
  return `<section class="adm-sec" aria-labelledby="s-favorites"><h2 class="sec" id="s-favorites">Favorites for everyone</h2><p class="sec-note">A pinned workspace sits in the Favorites of everyone who may open it, at the position you set: 0 is first, before a person's own favorites. People cannot remove a pin unless you let them hide one. It stays in their Spaces list too.</p>
<form class="fav-form" data-favorites-form><ol class="fav-pins" data-pins>${rows}</ol><p class="none-line" data-pins-none${rows ? ' hidden' : ''}>Nothing pinned.</p><template data-pin-row>${pinRow(targets, undefined)}</template>
<div class="fav-foot"><button type="button" class="btn sm" data-pin-add>Pin a workspace</button><label class="fav-hide"><input type="checkbox" name="hideable"${setting.hideable ? ' checked' : ''}> People may hide a pinned workspace</label><button class="btn primary sm">Save</button></div></form></section>`;
}

/** Adds and removes pin rows, and saves the whole setting with the console's send. */
export const FAVORITES_ADMIN_SCRIPT = `(function(){var f=document.querySelector('form[data-favorites-form]');if(!f)return;var list=f.querySelector('[data-pins]'),none=f.querySelector('[data-pins-none]');function tidy(){none.hidden=!!list.children.length}
f.addEventListener('click',function(e){if(e.target.closest('[data-pin-add]')){list.appendChild(f.querySelector('template[data-pin-row]').content.cloneNode(true));tidy();return}var r=e.target.closest('[data-pin-remove]');if(r){r.closest('li').remove();tidy()}});
f.addEventListener('submit',function(e){e.preventDefault();var pinned=Array.prototype.map.call(list.children,function(li){return{workspace:li.querySelector('select').value,at:Number(li.querySelector('input[name=at]').value)||0}});send(f.querySelector('button:not([type=button])'),'/api/v1/favorites','PUT',JSON.stringify({pinned:pinned,hideable:f.querySelector('input[name=hideable]').checked}))})})();`;
