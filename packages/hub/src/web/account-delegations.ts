/**
 * The Delegations section of Tokens and connections (VAN-2010): the standing
 * delegations a person granted and the ones their agents hold, each with
 * what it covers, how each act stands, and its end, with a link to edit it
 * and a revoke button, and a link per agent to grant one in the delegation
 * editor (delegation-editor.ts).
 */
import type { Db } from '../db/db.ts';
import { agentLabel, agentLabels, type AgentListed } from '../auth/agents.ts';
import { ACT_WORDS, standingsFor, standingState, type PolicyAct, type Standing } from '../tracking/standing.ts';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { who } from './people.ts';

/** One delegation as Tokens and connections lists it. */
export interface DelegationRow {
  readonly number: number;
  readonly state: string;
  readonly agentId: string;
  readonly agent: string;
  readonly forPerson: string;
  readonly over: string;
  readonly policy: readonly PolicyAct[];
  readonly never: readonly PolicyAct[];
  readonly ends: string;
  readonly from: string;
}

export async function delegationRows(db: Db, orgId: string, userId: string): Promise<DelegationRow[]> {
  const { rows } = await standingsFor(db, orgId, userId, false);
  const people = new Map((await db.query<{ id: string; label: string }>('select id, coalesce(email, display_name, subject) as label from users where id = any($1::text[])', [[...new Set(rows.flatMap((s) => [s.grantedBy, s.agentUser]))]])).map((r) => [r.id, r.label]));
  const kinds = new Map((await db.query<{ id: string; prefix: string }>('select id, prefix from item_kinds where id = any($1::text[])', [rows.flatMap((s) => ('kindId' in s.over ? [s.over.kindId] : []))])).map((r) => [r.id, r.prefix]));
  const agents = await agentLabels(db, rows.map((s) => s.agentId));
  const over = (s: Standing): string => ('scope' in s.over ? `Scope ${s.over.scope} and those under it` : `Kind ${kinds.get(s.over.kindId) ?? 'deleted'}`);
  return rows.map((s) => ({ number: s.number, state: standingState(s), agentId: s.agentId, agent: agents.get(s.agentId) ?? 'an agent', forPerson: people.get(s.agentUser) ?? 'a person', over: over(s), policy: s.policy, never: s.never, ends: s.ends, from: people.get(s.grantedBy) ?? 'a person' }));
}

/** How each act stands, in one line: what it does alone, and what never; every other act it asks first. */
function termsText(d: DelegationRow): string {
  const words = (a: PolicyAct): string => ACT_WORDS[a].split(' (')[0]!;
  return `Alone: ${d.policy.map(words).join(', ')}${d.never.length ? `. Never: ${d.never.map(words).join(', ')}` : ''}. Everything else it asks first`;
}

function row(d: DelegationRow): string {
  const live = d.state === 'in force';
  return `<li><span class="tk-name">${ico('link', 15)}<b>${escapeHtml(d.agent)}</b>${live ? '' : `<span class="pill warn">${escapeHtml(d.state === 'revoked' ? 'Revoked' : 'Ended')}</span>`}</span><span class="tk-when">${escapeHtml(d.over)} · ${escapeHtml(termsText(d))} · Ends ${escapeHtml(d.ends)} · From ${escapeHtml(d.from)} for ${who(d.forPerson)}</span>${live ? `<span class="dg-row-acts"><a class="btn ghost sm" href="/agents/${encodeURIComponent(d.agentId)}/delegations/${d.number}">Edit</a><button class="btn ghost sm" type="button" data-revoke="${d.number}" data-what="delegations">Revoke</button></span>` : ''}</li>`;
}

/** The section's HTML: each delegation with its terms, and a way to give each of the person's agents one in the editor. */
export function delegationsSection(rows: readonly DelegationRow[], agents: readonly AgentListed[]): string {
  const give = agents.length
    ? `<div class="dg-give">${agents.map((a) => `<a class="btn sm" href="/agents/${encodeURIComponent(a.id)}/delegations/new">${ico('plus', 15)}Give ${escapeHtml(agentLabel(a))} a delegation</a>`).join('')}</div>`
    : '<p class="f-hint">Connect an agent first; then you can give it a scope or a kind here.</p>';
  return `<section class="acct-sec" aria-labelledby="dg-h"><header><h2 id="dg-h">Delegations</h2><p>Give one of your agents a scope you steward, or a kind you own, until a day you pick. Each act is Alone, Ask first, or Never; approvals stay with you. Revoke one to end it now.</p></header>
${give}<ul class="tk-list">${rows.map(row).join('')}</ul>${rows.length ? '' : '<p class="f-hint">No delegations yet.</p>'}</section>`;
}
