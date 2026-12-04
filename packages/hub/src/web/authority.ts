/**
 * Who rules records, as pages show it (VAN-2016, VAN-2017): the policy that
 * applies with the layer each field comes from, a form that sets one
 * layer's own policy and previews who gains and loses the right to rule
 * before it saves, and a workspace's Authority section on its Settings tab.
 * The form posts to /api/v1/policies/form, the same service the text verbs call.
 */
import type { Effective } from '../decisions/policy.ts';
import type { FieldName, Policy } from '../decisions/policy-schema.ts';
import type { AuthorityView } from '../governance/workspace-authority.ts';
import { escapeHtml } from './html.ts';
import { who } from './people.ts';

/**
 * Sends a policy form: Preview answers what saving would change and saves nothing; Save saves and reloads.
 * An empty field is left to the layer above.
 */
export const POLICY_SCRIPT = `document.addEventListener('submit',function(e){var f=e.target.closest('form[data-policy]');if(!f)return;e.preventDefault();var b=e.submitter,o={layer:f.getAttribute('data-policy'),dryRun:!!b&&b.value==='preview'},out=f.querySelector('output'),m=document.querySelector('meta[name=csrf]'),h={'content-type':'application/json'};if(m)h['x-csrf-token']=m.content;
Array.prototype.forEach.call(f.elements,function(el){if(!el.name)return;o[el.name]=el.type==='checkbox'?el.checked:el.type==='number'?(el.value===''?null:Number(el.value)):el.value});if(b)b.disabled=true;out.textContent='';
fetch('/api/v1/policies/form',{method:'POST',headers:h,credentials:'same-origin',body:JSON.stringify(o)}).then(function(r){return r.json().then(function(j){if(!r.ok)throw new Error((j.details&&j.details.say)||j.error||'That did not work.');if(o.dryRun){out.textContent=j.message;if(b)b.disabled=false;return}location.reload()})}).catch(function(x){out.textContent=x.message||'The hub did not answer. Try again.';if(b)b.disabled=false})});`;

const FIELD_WORDS: Readonly<Record<FieldName, string>> = {
  rulers: 'Who rules',
  needs: 'How many must accept',
  separate: 'Writer kept out',
  agents: 'Agents may rule',
  escalate_days: 'Escalates after',
};

/** One field of the policy that applies, in words. */
function valueWords(e: Effective, f: FieldName): string {
  switch (f) {
    case 'rulers':
      return e.rulers ? e.rulers.join(', ') : 'The default: the record’s owner, else its decision makers, else the workspace owner';
    case 'needs':
      return String(e.needs);
    case 'separate':
      return e.separate ? 'Yes: whoever wrote a proposal does not rule on it' : 'No';
    case 'agents':
      return e.agents ? 'Yes: an agent acting for a ruler accepts, supersedes, and retires' : 'No: only people take the rule act';
    case 'escalate_days':
      return e.escalateDays ? `${e.escalateDays} days, then the layer above rules too` : 'Never';
  }
}

/** The policy that applies, each field with where it comes from. */
export function effectiveHtml(e: Effective, names: Readonly<Record<string, string>>): string {
  const fields: FieldName[] = ['rulers', 'needs', 'separate', 'agents', 'escalate_days'];
  const from = (f: FieldName): string => {
    const l = e.from[f];
    return l ? `set by ${names[l] ?? l}` : 'the default';
  };
  return `<dl class="rules">${fields.map((f) => `<div><dt>${FIELD_WORDS[f]}</dt><dd>${escapeHtml(valueWords(e, f))}<span class="pol-from">${escapeHtml(from(f))}</span></dd></div>`).join('')}</dl>`;
}

const yesNo = (name: string, v: boolean | undefined, label: string): string =>
  `<label class="pol-f"><span>${label}</span><select class="field" name="${name}"><option value=""${v === undefined ? ' selected' : ''}>As the layer above</option><option value="yes"${v === true ? ' selected' : ''}>Yes</option><option value="no"${v === false ? ' selected' : ''}>No</option></select></label>`;

const num = (name: string, v: number | undefined, label: string, max: number): string =>
  `<label class="pol-f"><span>${label}</span><input class="field" type="number" min="1" max="${max}" name="${name}" value="${v ?? ''}" placeholder="As the layer above"></label>`;

/** A form that sets one layer's own policy. `layer` is how the API names it: estate, kind:<kind>, scope:<id>, workspace:<slug>. */
export function policyForm(layer: string, own: Policy | null, opts: { readonly lockable?: boolean } = {}): string {
  const p = own ?? {};
  return `<form class="pol-form" data-policy="${escapeHtml(layer)}">
<label class="pol-f pol-wide"><span>Who rules</span><input class="field" name="rulers" value="${escapeHtml((p.rulers ?? []).join(', '))}" placeholder="As the layer above. person:you@example.com, team:leads, steward, owner, record-owner, deciders"></label>
${num('needs', p.needs, 'How many must accept', 20)}
${yesNo('separate', p.separate, 'Keep the writer out')}
${yesNo('agents', p.agents, 'Agents may rule')}
${num('escalate_days', p.escalate_days, 'Escalate after days', 365)}
<label class="pol-f pol-wide"><span>Who rules a record that sets a line</span><input class="field" name="lines_rulers" value="${escapeHtml((p.lines?.rulers ?? []).join(', '))}" placeholder="As for any record"></label>
${num('lines_needs', p.lines?.needs, 'How many must accept a line', 20)}
${opts.lockable ? `<label class="pol-f pol-check"><input type="checkbox" name="locked"${p.locked ? ' checked' : ''}> Lock: every layer under this one takes this policy</label>` : ''}
<div class="pol-acts"><button class="btn sm" value="preview">Preview</button><button class="btn sm primary" value="save">Save</button></div>
<output class="pol-out" aria-live="polite"></output>
</form>`;
}

/** The Authority section of a team workspace's Settings tab. */
export function authoritySection(v: AuthorityView): string {
  const rulers = v.rulers.length ? escapeHtml(v.rulers.join(', ')) : '<b>Nobody</b>: its policy names no one who can rule, so proposals wait forever';
  const lines = v.lineRulers.join() !== v.rulers.join() ? `<p class="sec-note">A record that sets a line in a standard is ruled by ${v.lineRulers.length ? escapeHtml(v.lineRulers.join(', ')) : 'nobody'}.</p>` : '';
  const audience = v.audience.length ? `<ul class="pol-aud">${v.audience.map((a) => `<li><span class="pill${a.role === 'owner' ? ' info' : ''}">${a.role === 'owner' ? 'Owner' : a.role === 'author' ? 'Author' : 'Viewer'}</span> ${who(a.who)}</li>`).join('')}</ul>` : '<p class="none-line">Only its owner.</p>';
  const edit = v.lockedBy
    ? `<p class="none-line">${escapeHtml(`${v.layerNames[v.lockedBy] ?? v.lockedBy} locks its policy, so this workspace takes it as it is. Ask its steward or an admin to change it.`)}</p>`
    : v.canEdit
      ? `<h3 class="pol-h">This workspace's own policy</h3><p class="sec-note">Set only what differs from the layers above; an empty field takes theirs. Preview names who gains and who loses the right to rule.</p>${policyForm(`workspace:${v.slug}`, v.own)}`
      : `<p class="sec-note">Its owner or an admin changes this workspace's policy.</p>`;
  return `<section class="lib pol" id="authority" aria-labelledby="s-authority"><div class="lib-head"><h2 id="s-authority">Authority</h2></div>
<p class="sec-note">Who rules this workspace's decision records: who accepts, declines, supersedes, and retires them. A person who does not rule writes proposals, and the hub refuses anything more.</p>
<p class="pol-now"><span class="caps">Rules its records now</span> ${rulers}</p>${lines}
${effectiveHtml(v.records, v.layerNames)}
${edit}
<h3 class="pol-h">Who reads and writes it</h3>${audience}
</section>`;
}
