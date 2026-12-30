/**
 * The Records and standards room's Rulers tab (VAN-2017), as a model
 * the app draws: findings first, then who rules each workspace's records,
 * the tree of layers with the policy each sets and an editor for it,
 * deputies, proposals waiting oldest first, recent policy changes, and the
 * standard's settings. It reads the model the `governance` address reads,
 * and edits through the same policy service the text verbs call.
 */
import type { Governance } from '../governance/model.ts';
import type { Finding } from '../governance/findings.ts';
import type { Policy } from '../decisions/policy-schema.ts';
import type { DeputyRow } from '../governance/access.ts';
import { plural } from './library.ts';

/** A layer of the tree: what it sets in a line, and the policy its editor starts from. */
export interface LayerLine {
  readonly id: string;
  /** The address the policy API takes: estate, kind:…, scope:…, or workspace:…. */
  readonly api: string;
  readonly name: string;
  readonly kind: string;
  readonly depth: number;
  readonly lock?: { readonly text: string; readonly tone: 'warn' | 'info' };
  readonly sets: string;
  readonly by?: string;
  readonly held?: string;
  readonly policy: Policy | null;
}

export interface AdminGovernanceModel {
  readonly sum: string;
  readonly findings: readonly Finding[];
  readonly workspaces: readonly { readonly slug: string; readonly name: string; readonly registries: string; readonly rulers: readonly string[]; readonly needs: number; readonly separate: boolean; readonly agents: boolean; readonly lines: string }[];
  readonly layers: readonly LayerLine[];
  readonly deputies: readonly DeputyRow[];
  readonly waiting: readonly { readonly ref: string; readonly title: string; readonly url: string; readonly days: number; readonly rulers: readonly string[]; readonly escalated: boolean; readonly approvals: string }[];
  readonly changes: readonly { readonly at: string; readonly who: string; readonly what: string; readonly shift: string }[];
  readonly standard: readonly (readonly [string, string])[];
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
    p.work ? `items for ${p.work === 'all' ? 'every change' : 'every new feature'}` : '',
    p.locked ? 'locked' : '',
  ];
  return parts.filter(Boolean).join(' · ');
}

function layers(g: Governance): LayerLine[] {
  return g.layers.map((l) => ({
    id: l.layer,
    api: l.kind === 'workspace' ? `workspace:${l.key}` : l.kind === 'scope' ? `scope:${l.key}` : l.kind === 'kind' ? `kind:${l.key}` : 'estate',
    name: l.name,
    kind: l.kind,
    depth: l.depth,
    ...(l.lockedBy ? { lock: { text: `set by ${l.lockedBy}`, tone: 'warn' as const }, held: `${l.lockedBy} is locked, so nothing set here applies.` } : l.policy?.locked ? { lock: { text: 'locked', tone: 'info' as const } } : {}),
    sets: policyLine(l.policy),
    ...(l.updatedBy ? { by: `set by ${l.updatedBy}${l.updatedAt ? ` on ${l.updatedAt.toISOString().slice(0, 10)}` : ''}` } : {}),
    policy: l.policy,
  }));
}

export function adminGovernanceModel(g: Governance, deputies: readonly DeputyRow[]): AdminGovernanceModel {
  const high = g.findings.filter((f) => f.severity === 'high').length;
  const s = g.standard;
  const ex = Object.entries(s.exceptions.rules);
  return {
    sum: `${plural(g.findings.length, 'finding')}${high ? `, ${high} high` : ''}. ${plural(g.workspaces.length, 'space')} keep records, and ${plural(g.waiting.length, 'proposal')} ${g.waiting.length === 1 ? 'waits' : 'wait'}.`,
    findings: g.findings,
    workspaces: g.workspaces.map((w) => ({ slug: w.slug, name: w.name, registries: w.registries.join(', '), rulers: w.rulers, needs: w.records.needs, separate: w.records.separate, agents: w.records.agents, lines: w.lineRulers.join() === w.rulers.join() ? 'The same' : w.lineRulers.join(', ') || 'Nobody' })),
    layers: layers(g),
    deputies,
    waiting: g.waiting.map((w) => ({ ref: w.ref, title: w.title, url: w.url, days: w.days, rulers: w.rulers, escalated: w.escalated, approvals: w.needs > 1 ? `${w.approvals} of ${w.needs}` : '' })),
    changes: g.changes.map((c) => ({ at: c.at.toISOString(), who: c.who, what: c.changes.join('; '), shift: c.shift.join('; ') || 'Nobody' })),
    standard: [
      ['Lead approval', s.steward_gate ? 'An area’s own changes wait for its lead' : 'Off'],
      ['When rules clash', s.clash],
      ['Exceptions', ex.length ? ex.map(([k, r]) => `${k}: ${JSON.stringify(r)}`).join('; ') : 'Granted by each rule’s lead'],
      ['Admin rulings for owners, 30 days', String(g.adminRulings)],
    ],
  };
}
