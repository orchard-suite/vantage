/**
 * The admin Governance page, at /admin/governance (VAN-2017): findings
 * first, then who rules each workspace's records, the tree of layers with
 * the policy each sets and an editor for it, deputies, proposals waiting
 * oldest first, recent policy changes, and the standard's settings. It
 * reads the model the `governance` address reads, and edits through the
 * same policy service the text verbs call.
 */
import type { Governance } from '../governance/model.ts';
import type { Finding } from '../governance/findings.ts';
import type { Policy } from '../decisions/policy.ts';
import type { DeputyRow } from '../governance/access.ts';
import { escapeHtml } from './html.ts';
import { pageHeader } from './grammar.ts';
import { plural } from './library.ts';
import { adminPage, type AdminFrame } from './admin-kit.ts';
import { policyForm } from './authority.ts';
import { who } from './people.ts';

export interface GovernanceModel extends AdminFrame {
  readonly g: Governance;
  readonly deputies: readonly DeputyRow[];
}

const SEV_TONE: Readonly<Record<Finding['severity'], string>> = { high: 'bad', medium: 'warn', low: '' };

function findings(list: readonly Finding[]): string {
  if (!list.length) return '<p class="none-line">Nothing worth a look. Every workspace that keeps records has someone to rule them.</p>';
  return `<ul class="gov-find">${list.map((f) => `<li><span><span class="pill gov-sev ${SEV_TONE[f.severity]}">${f.severity}</span></span><span><a class="link" href="${escapeHtml(f.href)}"><b>${escapeHtml(f.title)}</b></a></span><span>${escapeHtml(f.detail)}</span></li>`).join('')}</ul>`;
}

const yes = (b: boolean): string => (b ? 'Yes' : 'No');

function workspaces(g: Governance): string {
  if (!g.workspaces.length) return '<p class="none-line">No workspace keeps decision records yet.</p>';
  const rows = g.workspaces.map(
    (w) =>
      `<tr><td><a class="link" href="/settings/spaces/${encodeURIComponent(w.slug)}#sp-authority"><b>${escapeHtml(w.name)}</b></a><br><span class="pol-from">${escapeHtml(w.registries.join(', '))}</span></td><td>${w.rulers.length ? escapeHtml(w.rulers.join(', ')) : '<span class="pill bad">Nobody</span>'}</td><td>${w.records.needs}</td><td>${yes(w.records.separate)}</td><td>${yes(w.records.agents)}</td><td>${w.lineRulers.join() === w.rulers.join() ? 'The same' : escapeHtml(w.lineRulers.join(', ') || 'Nobody')}</td></tr>`,
  );
  return `<div class="gov-scroll"><table class="gov-table"><thead><tr><th>Workspace</th><th>Rules its records now</th><th>Needs</th><th>Writer kept out</th><th>Agents rule</th><th>A record that sets a line</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
}

/** A policy's fields in a line, for a layer's summary. */
export function policyLine(p: Policy | null): string {
  if (!p) return 'Sets nothing; takes the layers above';
  const parts = [
    p.rulers ? `rulers ${p.rulers.join(', ')}` : '',
    p.needs ? `needs ${p.needs}` : '',
    p.separate !== undefined ? `writer kept out: ${p.separate ? 'yes' : 'no'}` : '',
    p.agents !== undefined ? `agents rule: ${p.agents ? 'yes' : 'no'}` : '',
    p.escalate_days ? `escalates after ${p.escalate_days} days` : '',
    p.lines ? `lines: ${[p.lines.rulers ? p.lines.rulers.join(', ') : '', p.lines.needs ? `needs ${p.lines.needs}` : ''].filter(Boolean).join(', ')}` : '',
    p.locked ? 'locked' : '',
  ];
  return parts.filter(Boolean).join(' · ');
}

function tree(g: Governance): string {
  const rows = g.layers.map((l) => {
    const api = l.kind === 'workspace' ? `workspace:${l.key}` : l.kind === 'scope' ? `scope:${l.key}` : l.kind === 'kind' ? `kind:${l.key}` : 'estate';
    const lock = l.lockedBy ? `<span class="pill warn">held by ${escapeHtml(l.lockedBy)}</span>` : l.policy?.locked ? '<span class="pill info">locked</span>' : '';
    const who = l.updatedBy ? `<span class="pol-from">set by ${escapeHtml(l.updatedBy)}${l.updatedAt ? ` on ${escapeHtml(l.updatedAt.toISOString().slice(0, 10))}` : ''}</span>` : '';
    return `<li id="${escapeHtml(l.layer)}" style="--d:${l.depth}"><details><summary><b>${escapeHtml(l.name)}</b><span class="pill">${escapeHtml(l.kind)}</span>${lock}<span class="gov-sets">${escapeHtml(policyLine(l.policy))}</span></summary>${who}${l.lockedBy ? `<p class="sec-note">${escapeHtml(`${l.lockedBy} is locked, so nothing set here applies.`)}</p>` : ''}${policyForm(api, l.policy, { lockable: true })}</details></li>`;
  });
  return `<ul class="gov-tree">${rows.join('')}</ul>`;
}

function deputies(list: readonly DeputyRow[]): string {
  if (!list.length) return '<p class="none-line">No deputies in force. A person names theirs in their Preferences, or at policies.</p>';
  return `<div class="gov-scroll"><table class="gov-table"><thead><tr><th>Rules for</th><th>Deputy</th><th>Until</th></tr></thead><tbody>${list.map((d) => `<tr><td>${who(d.ruler)}</td><td>${who(d.deputy)}</td><td>${escapeHtml(d.until)}</td></tr>`).join('')}</tbody></table></div>`;
}

function waiting(g: Governance): string {
  if (!g.waiting.length) return '<p class="none-line">No proposal waits.</p>';
  const rows = g.waiting.map(
    (w) =>
      `<tr><td><a class="link" href="${escapeHtml(w.url)}"><b>${escapeHtml(w.ref)}</b></a> ${escapeHtml(w.title)}</td><td>${w.days}</td><td>${w.rulers.length ? escapeHtml(w.rulers.join(', ')) : '<span class="pill bad">Nobody</span>'}${w.escalated ? ' <span class="pill warn">escalated</span>' : ''}</td><td>${w.needs > 1 ? `${w.approvals} of ${w.needs}` : ''}</td></tr>`,
  );
  return `<div class="gov-scroll"><table class="gov-table"><thead><tr><th>Record</th><th>Days</th><th>Waits on</th><th>Approvals</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
}

function changes(g: Governance): string {
  if (!g.changes.length) return '<p class="none-line">No ruling policy has changed yet.</p>';
  return `<div class="gov-scroll"><table class="gov-table"><thead><tr><th>When</th><th>Who</th><th>What changed</th><th>Who gained or lost the right to rule</th></tr></thead><tbody>${g.changes.map((c) => `<tr><td>${escapeHtml(c.at.toISOString().slice(0, 16).replace('T', ' '))} UTC</td><td>${who(c.who)}</td><td>${escapeHtml(c.changes.join('; '))}</td><td>${escapeHtml(c.shift.join('; ') || 'Nobody')}</td></tr>`).join('')}</tbody></table></div>`;
}

function standard(g: Governance): string {
  const rule = (label: string, value: string): string => `<div><dt>${label}</dt><dd>${value}</dd></div>`;
  const s = g.standard;
  const ex = Object.entries(s.exceptions.rules);
  return `<dl class="rules">${rule('Steward gate', s.steward_gate ? 'A scope’s own changes wait for its steward' : 'Off')}${rule('When lines clash', escapeHtml(s.clash))}${rule('Exceptions', ex.length ? escapeHtml(ex.map(([k, r]) => `${k}: ${JSON.stringify(r)}`).join('; ')) : 'Granted by each line’s steward')}${rule('Admin rulings for owners, 30 days', String(g.adminRulings))}</dl><p class="sec-note">The standard's settings are text at <code>standard</code>; an admin changes them there.</p>`;
}

export function adminGovernanceHtml(m: GovernanceModel, script = ''): string {
  const g = m.g;
  const high = g.findings.filter((f) => f.severity === 'high').length;
  const head = `${pageHeader({ tile: { form: 'icon', icon: 'org' }, title: 'Governance', sub: ['Findings, who rules each workspace, and records waiting on a ruling.', 'Domains and where each scope takes its house lines from are on <a class="link" href="/governance">Governance</a>.'] })}<p class="adm-sum">${plural(g.findings.length, 'finding')}${high ? `, <b>${high} high</b>` : ''}. ${plural(g.workspaces.length, 'workspace')} keep records, and ${plural(g.waiting.length, 'proposal')} ${g.waiting.length === 1 ? 'waits' : 'wait'}.</p>`;
  const body = `${head}
<section class="adm-sec" aria-labelledby="s-find"><h2 class="sec" id="s-find">Findings <span class="tally">${g.findings.length}</span></h2>${findings(g.findings)}</section>
<section class="adm-sec" aria-labelledby="s-ws"><h2 class="sec" id="s-ws">Who rules each workspace's records <span class="tally">${g.workspaces.length}</span></h2><p class="sec-note">Worked out by the same gate that refuses a ruling: a new record's rulers, with each workspace's policy.</p>${workspaces(g)}</section>
<section class="adm-sec" aria-labelledby="s-tree"><h2 class="sec" id="s-tree">Policies down the tree</h2><p class="sec-note">A record reads its workspace, its scope and each scope above, the layer for its scope's kind, then the estate; the nearest layer that sets a field wins, and a locked layer holds for everything under it. Open a layer to change it. Preview names who gains and who loses the right to rule.</p>${tree(g)}</section>
<section class="adm-sec" aria-labelledby="deputies"><h2 class="sec" id="deputies">Deputies <span class="tally">${m.deputies.length}</span></h2>${deputies(m.deputies)}</section>
<section class="adm-sec" aria-labelledby="waiting"><h2 class="sec" id="waiting">Proposals waiting <span class="tally">${g.waiting.length}</span></h2><p class="sec-note">Oldest first.</p>${waiting(g)}</section>
<section class="adm-sec" aria-labelledby="s-changes"><h2 class="sec" id="s-changes">Policy changes</h2>${changes(g)}</section>
<section class="adm-sec" aria-labelledby="s-std"><h2 class="sec" id="s-std">The standard's settings</h2>${standard(g)}</section>`;
  return adminPage(m, 'governance', 'Governance', [], body, script);
}
