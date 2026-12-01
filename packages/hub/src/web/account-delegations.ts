/**
 * The Delegations section of the Account page (VAN-2010): the standing
 * delegations a person granted and the ones their agents hold, each with
 * what it covers, its policy, and its end, a revoke button, and a form
 * that grants one to one of their agents. Both go through the API.
 */
import type { Db } from '../db/db.ts';
import { agentLabel, agentLabels, type AgentListed } from '../auth/agents.ts';
import { ACT_WORDS, POLICY_ACTS, QUIET_DAYS, standingsFor, standingState, type Standing } from '../tracking/standing.ts';
import { dayOf } from '../day.ts';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { who } from './people.ts';

/** One delegation as the Account page lists it. */
export interface DelegationRow {
  readonly number: number;
  readonly state: string;
  readonly agent: string;
  readonly forPerson: string;
  readonly over: string;
  readonly policy: readonly string[];
  readonly ends: string;
  readonly from: string;
}

export async function delegationRows(db: Db, orgId: string, userId: string): Promise<DelegationRow[]> {
  const { rows } = await standingsFor(db, orgId, userId, false);
  const people = new Map((await db.query<{ id: string; label: string }>('select id, coalesce(email, display_name, subject) as label from users where id = any($1::text[])', [[...new Set(rows.flatMap((s) => [s.grantedBy, s.agentUser]))]])).map((r) => [r.id, r.label]));
  const kinds = new Map((await db.query<{ id: string; prefix: string }>('select id, prefix from item_kinds where id = any($1::text[])', [rows.flatMap((s) => ('kindId' in s.over ? [s.over.kindId] : []))])).map((r) => [r.id, r.prefix]));
  const agents = await agentLabels(db, rows.map((s) => s.agentId));
  const over = (s: Standing): string => ('scope' in s.over ? `Scope ${s.over.scope} and those under it` : `Kind ${kinds.get(s.over.kindId) ?? 'deleted'}`);
  return rows.map((s) => ({ number: s.number, state: standingState(s), agent: agents.get(s.agentId) ?? 'an agent', forPerson: people.get(s.agentUser) ?? 'a person', over: over(s), policy: s.policy, ends: s.ends, from: people.get(s.grantedBy) ?? 'a person' }));
}

function row(d: DelegationRow): string {
  const live = d.state === 'in force';
  return `<li><span class="tk-name">${ico('link', 15)}<b>${escapeHtml(d.agent)}</b>${live ? '' : `<span class="pill warn">${escapeHtml(d.state === 'revoked' ? 'Revoked' : 'Ended')}</span>`}</span><span class="tk-when">${escapeHtml(d.over)} · May ${escapeHtml(d.policy.join(', '))} alone · Ends ${escapeHtml(d.ends)} · From ${escapeHtml(d.from)} for ${who(d.forPerson)}</span>${live ? `<button class="btn ghost sm" type="button" data-revoke="${d.number}" data-what="delegations">Revoke</button>` : ''}</li>`;
}

/** The section's HTML. */
export function delegationsSection(rows: readonly DelegationRow[], agents: readonly AgentListed[]): string {
  const acts = POLICY_ACTS.map((a) => `<label class="hear-k"><input type="checkbox" name="act" value="${a}"> ${escapeHtml(ACT_WORDS[a])}</label>`).join('');
  const form = agents.length
    ? `<form class="hear" data-grant><label class="sr-only" for="dg-agent">Agent</label><select class="field" id="dg-agent" name="agent">${agents.map((a) => `<option value="${escapeHtml(a.id)}">${escapeHtml(agentLabel(a))}</option>`).join('')}</select>
<label class="sr-only" for="dg-over">Scope or kind</label><input class="field" id="dg-over" name="over" maxlength="200" placeholder="A scope (payments) or a kind (kind:PLAN)" autocomplete="off" required>
<label class="sr-only" for="dg-ends">Last day</label><input class="field" id="dg-ends" name="ends" type="date" min="${dayOf()}" required>
<label class="sr-only" for="dg-quiet">Days with no change before it may close an item</label><input class="field" id="dg-quiet" name="quiet" type="number" min="1" max="365" value="${QUIET_DAYS}">
${acts}<button class="btn primary sm">${ico('plus', 15)}Grant</button><p class="f-hint bad" role="alert" hidden></p></form>`
    : '<p class="f-hint">Connect an agent first; then you can give it a scope or a kind here.</p>';
  return `<section class="acct-sec" aria-labelledby="dg-h"><header><h2 id="dg-h">Delegations</h2><p>Give one of your agents a scope you steward, or a kind you own, with the acts it may take there alone until a day you pick. Everything else it may only propose, and approvals stay with you. Revoke one to end it now.</p></header>
${form}<ul class="tk-list">${rows.map(row).join('')}</ul>${rows.length ? '' : '<p class="f-hint">No delegations yet.</p>'}</section>`;
}

/** Grants from the form through the API, then shows the page again. */
export const DELEGATION_SCRIPT = `(function(){var m=document.querySelector('meta[name=csrf]'),h={'content-type':'application/json'};if(m)h['x-csrf-token']=m.content;
var f=document.querySelector('form[data-grant]');if(!f)return;f.addEventListener('submit',function(e){e.preventDefault();var say=f.querySelector('[role=alert]'),o=f.querySelector('input[name=over]').value.trim(),b={agent:f.querySelector('select[name=agent]').value,ends:f.querySelector('input[name=ends]').value,quiet:Number(f.querySelector('input[name=quiet]').value)||${QUIET_DAYS},policy:[].map.call(f.querySelectorAll('input[name=act]:checked'),function(x){return x.value})};
if(o.indexOf('kind:')===0)b.kind=o.slice(5);else b.scope=o;say.hidden=true;
fetch('/api/v1/delegations',{method:'POST',headers:h,credentials:'same-origin',body:JSON.stringify(b)}).then(function(r){return r.json().then(function(j){if(!r.ok)throw new Error(j.error||'That did not work.');location.reload()})}).catch(function(x){say.textContent=x.message;say.hidden=false})})})();`;
