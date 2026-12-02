/**
 * The Governance screen, at /governance (VAN-3091): the scope tree with
 * each domain a scope hands out and each scope that takes its house lines
 * from somewhere other than its parent (VAN-3092). Who may change a scope
 * changes it here: a preview names the lines that would come into or
 * leave each scope and the editions that would change, Save makes it, and
 * each batch in the history undoes in one act. An admin makes a home for
 * a department that has none (VAN-3093). Org readers read it.
 */
import type { GovernanceView } from '../scopes/governance-write.ts';
import type { Scope } from '../scopes/repo.ts';
import { escapeHtml } from './html.ts';
import { pageHeader } from './grammar.ts';
import { plural } from './library.ts';

const nameOf = (v: GovernanceView, id: string): string => v.scopes.find((s) => s.id === id)?.name ?? id;

/** Each scope's depth under the roots, for the tree's indent. */
function depths(scopes: readonly Scope[]): Map<string, number> {
  const byId = new Map(scopes.map((s) => [s.id, s]));
  const out = new Map<string, number>();
  const depth = (s: Scope, seen = new Set<string>()): number => {
    if (out.has(s.id)) return out.get(s.id)!;
    const up = s.parent !== undefined && byId.has(s.parent) && !seen.has(s.parent) ? depth(byId.get(s.parent)!, new Set([...seen, s.id])) + 1 : 0;
    out.set(s.id, up);
    return up;
  };
  for (const s of scopes) depth(s);
  return out;
}

function handOffs(v: GovernanceView, s: Scope): string {
  const rows = Object.entries(s.topics).map(([topic, g]) => {
    const to = g.owner !== undefined ? nameOf(v, g.owner) : `workspace ${g.workspace}`;
    return `<li><span class="pill info">${escapeHtml(topic)}</span> ${escapeHtml(`to ${to}${g.steward ? `, steward ${g.steward}` : ''}`)}${g.applies ? `<br><span class="pol-from">${escapeHtml(`Applies ${g.applies}`)}</span>` : '<br><span class="pol-from">Says nothing yet of when it applies.</span>'}</li>`;
  });
  return rows.length ? `<ul class="gov-hand">${rows.join('')}</ul>` : '';
}

/** One scope's editor: where it takes house lines from, and a topic it hands out, set or taken back. */
function editor(v: GovernanceView, s: Scope): string {
  const others = v.scopes.filter((x) => x.id !== s.id);
  const options = (selected: string | undefined, none: string): string => `<option value="">${escapeHtml(none)}</option>${others.map((x) => `<option value="${escapeHtml(x.id)}"${x.id === selected ? ' selected' : ''}>${escapeHtml(x.name)}</option>`).join('')}`;
  return `<form class="gov-edit pol-form" data-gov-scope="${escapeHtml(s.id)}">
<label class="pol-f pol-wide">House lines from<select class="field" name="rules_from">${options(s.rulesFrom, `Its parent${s.parent ? ` (${nameOf(v, s.parent)})` : ''}`)}</select></label>
<label class="pol-f">Domain to hand out, change, or take back<input class="field" name="topic" placeholder="platform" pattern="[a-z][a-z0-9-]{0,39}"></label>
<label class="pol-f">Held by scope<select class="field" name="owner">${options(undefined, 'Take it back')}</select></label>
<label class="pol-f">Steward<input class="field" name="steward" placeholder="the scope's steward when empty"></label>
<label class="pol-f pol-wide">Applies<input class="field" name="applies" maxlength="200" placeholder="when you build on or change the cloud platform"></label>
<div class="pol-acts"><button class="btn sm" data-gov-act="preview">Preview</button><button class="btn sm primary" data-gov-act="save">Save</button></div>
<p class="pol-out gov-answer" aria-live="polite"></p></form>`;
}

function tree(v: GovernanceView): string {
  const d = depths(v.scopes);
  const governs = new Set(v.governs);
  const rows = v.scopes.map((s) => {
    const from = s.rulesFrom !== undefined ? `<span class="pill warn">${escapeHtml(`house lines from ${nameOf(v, s.rulesFrom)}`)}</span>` : '';
    const count = Object.keys(s.topics).length;
    const sum = `<b>${escapeHtml(s.name)}</b><span class="pill">${escapeHtml(s.kind)}</span>${from}${count ? `<span class="gov-sets">${escapeHtml(`hands out ${plural(count, 'domain')}`)}</span>` : ''}`;
    const home = s.home !== undefined ? `<p class="gov-home">Home: <a class="link" href="/scopes/${encodeURIComponent(s.id)}">${escapeHtml(s.home)}</a>, its front page</p>` : v.admin && v.homeKinds.includes(s.kind) ? `<p class="gov-home"><button class="btn sm" data-gov-home="${escapeHtml(s.id)}">Make its home</button> No home yet: the hub makes a workspace ${escapeHtml(s.name)} owns.</p>` : '';
    return `<li style="--d:${d.get(s.id) ?? 0}"><details${count || s.rulesFrom || s.home ? ' open' : ''}><summary>${sum}</summary>${home}${handOffs(v, s)}${governs.has(s.id) ? editor(v, s) : ''}</details></li>`;
  });
  return rows.length ? `<ul class="gov-tree">${rows.join('')}</ul>` : '<p class="none-line">No scope tree yet. An admin writes it at scopes.</p>';
}

function historyTable(v: GovernanceView): string {
  if (!v.history.length) return '<p class="none-line">Nothing has changed yet.</p>';
  const undo = (b: string): string => (v.governs.length ? `<button class="btn sm" data-gov-undo="${escapeHtml(b)}">Undo</button>` : '');
  const rows = v.history.map((h) => `<tr><td>${escapeHtml(h.at.toISOString().slice(0, 16).replace('T', ' '))} UTC</td><td>${escapeHtml(h.by)}</td><td>${escapeHtml(h.changes.join('; '))}${h.undoes ? ' <span class="pill">undo</span>' : ''}</td><td>${undo(h.batch)}</td></tr>`);
  return `<div class="gov-scroll"><table class="gov-table"><thead><tr><th>When</th><th>Who</th><th>What changed</th><th></th></tr></thead><tbody>${rows.join('')}</tbody></table><p class="pol-out gov-answer" data-gov-undo-answer aria-live="polite"></p></div>`;
}

export function governanceHtml(v: GovernanceView): string {
  const readOnly = !v.governs.length;
  const head = pageHeader({ tile: { form: 'icon', icon: 'org' }, title: 'Governance', sub: ['Which scope holds each domain, and where each scope takes its house lines from.', readOnly ? 'You read it; admins and stewards change it.' : ''] });
  return `<div class="governance">${head}
<section class="adm-sec" aria-labelledby="g-tree"><h2 class="sec" id="g-tree">The tree</h2><p class="sec-note">A domain line names its topic and binds every scope under the scope that hands the domain out. A house line names none and binds its own scope, the scopes below it, and the scopes that take house lines from it. Who reads a workspace still follows the parent. Preview a change to see the lines it moves before you save it.</p>${tree(v)}</section>
<section class="adm-sec" aria-labelledby="g-hist"><h2 class="sec" id="g-hist">Changes <span class="tally">${v.history.length}</span></h2>${historyTable(v)}</section></div>`;
}

/** Preview and Save send one batch from a scope's form; Undo previews, then undoes on a second press. */
export const GOVERNANCE_SCRIPT = `(function(){function show(box,j){var m=(j.moves||[]).map(function(x){return x.scope+' edition '+x.edition+(x.added.length?': gains '+x.added.join(', '):'')+(x.removed.length?(x.added.length?';':':')+' loses '+x.removed.join(', '):'')});box.textContent=(j.status==='unchanged'?'Nothing changes.':(j.status==='dry run'?'Would change: ':'Saved: ')+j.changes.join('; ')+'. '+(m.length?m.join('. ')+'.':'No line moves.')+' '+j.editions+' editions build.')}
function changes(f){var s=f.getAttribute('data-gov-scope'),out=[],rf=f.querySelector('[name=rules_from]');if(rf.value!==(rf.getAttribute('data-was')||''))out.push({what:'rules_from',scope:s,from:rf.value||null});var t=f.querySelector('[name=topic]').value.trim();if(t){var o=f.querySelector('[name=owner]').value,st=f.querySelector('[name=steward]').value.trim(),ap=f.querySelector('[name=applies]').value.trim();out.push({what:'topic',scope:s,topic:t,grant:o?Object.assign({owner:o},st?{steward:st}:{},ap?{applies:ap}:{}):null})}return out}
document.querySelectorAll('.gov-edit [name=rules_from]').forEach(function(x){x.setAttribute('data-was',x.value)});
document.addEventListener('click',function(e){var b=e.target.closest('[data-gov-act],[data-gov-undo],[data-gov-home]');if(!b)return;e.preventDefault();
if(b.hasAttribute('data-gov-home')){vtSend('POST','/api/v1/governance/domains/homes',{scope:b.getAttribute('data-gov-home')}).then(function(){location.reload()}).catch(function(x){b.parentNode.textContent=(x&&x.message)||'That did not land; try again.'});return}
if(b.hasAttribute('data-gov-undo')){var box=document.querySelector('[data-gov-undo-answer]'),dry=!b.hasAttribute('data-armed');vtSend('POST','/api/v1/governance/domains/undo',{batch:b.getAttribute('data-gov-undo'),dry_run:dry}).then(function(j){if(dry){show(box,j);b.setAttribute('data-armed','');b.textContent='Undo it'}else location.reload()}).catch(function(x){box.textContent=(x&&x.message)||'That did not land; try again.'});return}
var f=b.closest('form'),box=f.querySelector('.gov-answer'),c=changes(f);if(!c.length){box.textContent='Nothing to change yet.';return}var save=b.getAttribute('data-gov-act')==='save';
vtSend('POST','/api/v1/governance/domains/changes',{changes:c,dry_run:!save}).then(function(j){show(box,j);if(save&&j.status==='saved')setTimeout(function(){location.reload()},900)}).catch(function(x){box.textContent=(x&&x.message)||'That did not land; try again.'})})})();`;
