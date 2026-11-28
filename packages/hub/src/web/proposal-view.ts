/**
 * A proposal on its item page (VAN-3028): each change as a line of the
 * diff against the plan now, what the lenses read (the milestones before
 * and after), whether it went stale, and for its owner a form that accepts
 * the changes they check, through the same move every door calls.
 */
import type { ProposalView } from '../tracking/proposal.ts';
import { escapeHtml } from './html.ts';

export function proposalSection(api: string, v: ProposalView, answerable: boolean): string {
  const open = answerable && !v.stale.length;
  const rows = v.changes.map((c) => `<li>${open && c.id !== '-' ? `<label><input type="checkbox" name="change" value="${escapeHtml(c.id)}" checked> ` : ''}<code>${escapeHtml(c.line)}</code>${open && c.id !== '-' ? '</label>' : ''}</li>`).join('');
  const lenses = v.lenses.map((l) => `<h3>${escapeHtml(l.name[0]!.toUpperCase() + l.name.slice(1))}</h3><ul class="dec-links">${l.lines.map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ul>`).join('');
  const stale = v.stale.length ? `<p class="work-error">Stale: ${escapeHtml(v.stale.join(', '))} moved since this was proposed, so it cannot be accepted. It must be proposed again against the plan now.</p>` : '';
  const why = v.reason ? `<p>${escapeHtml(v.reason)}</p>` : '';
  const evidence = v.evidence.length ? `<p class="caps">Evidence: ${v.evidence.map(escapeHtml).join(', ')}</p>` : '';
  const list = `<ul class="dec-links">${rows}</ul>`;
  const body = open ? `<form class="work-accept" data-api="${escapeHtml(api)}/move" data-total="${v.changes.length}">${list}<button class="btn sm primary">Accept the checked changes</button></form>` : list;
  return `<section aria-label="Proposed changes"><h2>Proposed changes</h2>${why}${evidence}${stale}${body}${lenses}</section>`;
}
