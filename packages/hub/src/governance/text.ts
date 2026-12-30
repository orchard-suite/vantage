/**
 * Governance as text at `governance` (VAN-2017): the same model the admin
 * page shows, for an agent. Read only: who rules is changed at `policies`,
 * and who reads a workspace on its Members tab or in the tree. An admin
 * reads all of it; anyone else is refused, as the page is.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { forbidden } from '../http.ts';
import type { Effective } from '../decisions/policy.ts';
import { governance, type Governance } from './model.ts';
import { can } from '../roles.ts';

export const GOVERNANCE = 'governance';

const policyWords = (e: Effective): string =>
  [`rulers ${e.rulers ? e.rulers.join(', ') : 'by the default chain (owner, decision makers, space owner)'}`, `needs ${e.needs}`, e.separate ? 'separate' : '', e.agents ? 'agents rule' : '', e.escalateDays ? `escalates after ${e.escalateDays} days` : '', e.work === 'all' ? 'every change needs an item' : '', e.lockedBy ? `locked by ${e.lockedBy}` : ''].filter(Boolean).join('; ');

export function governanceText(g: Governance, base: string): string {
  const lines: string[] = ['# Governance', '', `${g.findings.length} finding${g.findings.length === 1 ? '' : 's'}, ${g.workspaces.length} spaces keep records, ${g.waiting.length} proposals wait. Change who rules at policies.`, ''];
  lines.push('## Findings', '');
  for (const f of g.findings) lines.push(`- ${f.severity}: ${f.title}. ${f.detail} ${base}${f.href}`);
  if (!g.findings.length) lines.push('none');
  lines.push('', '## Workspaces', '');
  for (const w of g.workspaces) lines.push(`- ${w.slug} (${w.registries.join(', ')}): ruled by ${w.rulers.join(', ') || 'nobody'}; ${policyWords(w.records)}${w.lineRulers.join() !== w.rulers.join() ? `; a record that sets a line: ${w.lineRulers.join(', ') || 'nobody'}` : ''}`);
  lines.push('', '## Layers', '');
  for (const l of g.layers.filter((x) => x.policy || x.lockedBy)) lines.push(`- ${l.layer} (${l.name}): ${l.policy ? JSON.stringify(l.policy) : 'sets nothing'}${l.lockedBy ? `; held by ${l.lockedBy}` : ''}${l.updatedBy ? `; set by ${l.updatedBy}` : ''}`);
  lines.push('', '## Waiting', '');
  for (const w of g.waiting) lines.push(`- ${w.ref} ${w.title}: ${w.days} days, on ${w.rulers.join(', ') || 'nobody'}${w.needs > 1 ? `, ${w.approvals} of ${w.needs} approvals` : ''}${w.escalated ? ', escalated' : ''} ${base}${w.url}`);
  if (!g.waiting.length) lines.push('none');
  lines.push('', '## Changes', '');
  for (const c of g.changes) lines.push(`- ${c.at.toISOString()} ${c.who}: ${c.changes.join('; ')}${c.shift.length ? `; ${c.shift.join('; ')}` : ''}`);
  if (!g.changes.length) lines.push('none');
  lines.push('', '## Standard', '', `steward gate ${g.standard.steward_gate ? 'on' : 'off'}; clash ${g.standard.clash}; admin rulings for owners in 30 days ${g.adminRulings}`);
  return `${lines.join('\n')}\n`;
}

export async function governanceThing(ctx: AppContext, p: Principal): Promise<{ address: string; version: string; text: string }> {
  if (!can(p, 'organization', 'read')) throw forbidden('governance is for whoever reads the Organization room; a space owner reads their own at policies and on the space Settings tab');
  const text = governanceText(await governance(ctx.dbRead, p.orgId), ctx.config.PUBLIC_URL);
  return { address: GOVERNANCE, version: String(text.length), text };
}
