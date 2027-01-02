/**
 * A workspace's own Authority, for its Settings tab (VAN-2017): the ruling
 * policy that applies to its records with the layer each field comes from,
 * who rules them now, who reads and authors it, and whether the person
 * looking may change its own layer. Read through the gate's own functions.
 */
import { stakeholdersIn } from '../filers.ts';
import { rosters, type DeskRole } from '../service-desk/roster.ts';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { authorityOf } from '../decisions/authority.ts';
import { chainOf, heldChain, policyRows, resolve, type Effective, type Layer } from '../decisions/policy.ts';
import { PolicySchema, type Policy } from '../decisions/policy-schema.ts';
import { scopeOwner, workspaceScope } from '../decisions/owner.ts';
import { overrides } from '../roles.ts';
import { grants, labelOf, people, teams, type HeldGrant } from '../shared/facts.ts';
import { scopeRows } from '../scopes/repo.ts';

export interface AuthorityView {
  readonly slug: string;
  /** Whether the person may change this workspace's own layer: its owner or an admin, with no lock above. */
  readonly canEdit: boolean;
  readonly lockedBy: Layer | null;
  /** This workspace's own policy; null when it sets none. */
  readonly own: Policy | null;
  readonly records: Effective;
  readonly lines: Effective;
  /** A person's name for each layer the policy reads from. */
  readonly layerNames: Readonly<Record<string, string>>;
  readonly rulers: readonly string[];
  readonly lineRulers: readonly string[];
  /** Who reads and authors it: its owner, then each grant, then its stakeholders, who read its queue and its roadmap in public (VAN-3155). */
  readonly audience: readonly { readonly who: string; readonly role: 'owner' | 'author' | 'viewer' | 'stakeholder' | DeskRole }[];
}

export async function workspaceAuthority(db: Db, p: Principal, ws: { readonly id: string; readonly slug: string; readonly owner_user_id: string | null }): Promise<AuthorityView> {
  const rows = await policyRows(db, p.orgId);
  const policies = new Map<string, Policy>(rows.map((r) => [r.layer, r.policy]));
  const chain = await chainOf(db, p.orgId, ws.id);
  const lock = heldChain(chain, policies).lockedBy;
  const ownRow = policies.get(`workspace:${ws.id}`);
  const owner = await scopeOwner(db, p.orgId, await workspaceScope(db, ws.id));
  const probe = (position: boolean) => ({
    id: position ? 'line' : 'plain',
    deciders: [],
    workspace_id: ws.id,
    owner,
    promotion: null,
    status: 'proposed' as const,
    position: position ? { line: 'probe', binding: 'must', binds: ['people'], reach: { below: true, facets: [], paths: [] }, enforced_by: [], checked_by: [], locked: false } : null,
  });
  const a = await authorityOf(db, p.orgId, [probe(false), probe(true)]);
  const [folk, crews, held, granted] = await Promise.all([people(db, p.orgId), teams(db, p.orgId), scopeRows(db, p.orgId), grants(db, p.orgId)]);
  const users = new Map([...folk.byId].map(([id, u]) => [id, labelOf(u)]));
  const label = (ids: readonly string[]): string[] => ids.map((id) => users.get(id) ?? id).sort();
  const scopes = new Map(held.map((s) => [s.id, s.name]));
  const layerNames: Record<string, string> = {};
  for (const l of chain) layerNames[l] = l === 'estate' ? 'the estate' : l.startsWith('kind:') ? `every ${l.slice(5)}` : l.startsWith('scope:') ? `the scope ${scopes.get(l.slice(6)) ?? l.slice(6)}` : 'this space';
  // Each grant by who it names, viewers before authors, then by that name.
  const whoOf = (g: Pick<HeldGrant, 'subject_kind' | 'subject_id'>): string => {
    if (g.subject_kind === 'org') return 'everyone in the organization';
    if (g.subject_kind === 'team') return crews.byId.has(g.subject_id) ? `team ${crews.byId.get(g.subject_id)!.name}` : g.subject_id;
    const u = folk.byId.get(g.subject_id);
    return u ? (u.email?.toLowerCase() ?? u.subject) : g.subject_id;
  };
  const audienceOf = (granted.get(ws.id) ?? []).map((g) => ({ role: g.role, who: whoOf(g) }));
  audienceOf.sort((a, b) => (a.role === b.role ? (a.who < b.who ? -1 : a.who > b.who ? 1 : 0) : a.role < b.role ? 1 : -1));
  const stakes = (await stakeholdersIn(db, p.orgId, ws.id)).map((s) => ({ role: 'stakeholder' as const, who: whoOf({ subject_kind: s.kind, subject_id: s.id }) }));
  const desk = (await rosters(db, p.orgId)).filter((d) => d.workspace_id === ws.id).map((d) => ({ role: `desk ${d.standing}` as const, who: whoOf({ subject_kind: d.kind, subject_id: d.id }) }));
  return {
    slug: ws.slug,
    canEdit: !p.agent && (overrides(p) || ws.owner_user_id === p.userId) && (!lock || lock === `workspace:${ws.id}`),
    lockedBy: lock && lock !== `workspace:${ws.id}` ? lock : null,
    own: ownRow ? PolicySchema.parse(ownRow) : null,
    records: resolve(chain, policies),
    lines: resolve(chain, policies, true),
    layerNames,
    rulers: label(a.get('plain')?.rulers ?? []),
    lineRulers: label(a.get('line')?.rulers ?? []),
    // The owner once, as the owner, whatever grant also names them.
    audience: [...(ws.owner_user_id ? [{ who: users.get(ws.owner_user_id) ?? ws.owner_user_id, role: 'owner' as const }] : []), ...audienceOf.filter((g) => !ws.owner_user_id || g.who !== users.get(ws.owner_user_id)), ...stakes, ...desk],
  };
}
