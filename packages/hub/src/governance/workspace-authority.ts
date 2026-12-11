/**
 * A workspace's own Authority, for its Settings tab (VAN-2017): the ruling
 * policy that applies to its records with the layer each field comes from,
 * who rules them now, who reads and authors it, and whether the person
 * looking may change its own layer. Read through the gate's own functions.
 */
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { authorityOf } from '../decisions/authority.ts';
import { chainOf, heldChain, policyRows, resolve, type Effective, type Layer } from '../decisions/policy.ts';
import { PolicySchema, type Policy } from '../decisions/policy-schema.ts';
import { scopeOwner, workspaceScope } from '../decisions/owner.ts';
import { overrides } from '../roles.ts';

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
  /** Who reads and authors it: its owner, then each grant. */
  readonly audience: readonly { readonly who: string; readonly role: 'owner' | 'author' | 'viewer' }[];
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
  const users = new Map((await db.query<{ id: string; label: string }>('select id, coalesce(lower(email), display_name, subject) as label from users where org_id = $1', [p.orgId])).map((u) => [u.id, u.label]));
  const label = (ids: readonly string[]): string[] => ids.map((id) => users.get(id) ?? id).sort();
  const scopes = new Map((await db.query<{ id: string; name: string }>('select id, name from scopes where org_id = $1', [p.orgId])).map((s) => [s.id, s.name]));
  const layerNames: Record<string, string> = {};
  for (const l of chain) layerNames[l] = l === 'estate' ? 'the estate' : l.startsWith('kind:') ? `every ${l.slice(5)}` : l.startsWith('scope:') ? `the scope ${scopes.get(l.slice(6)) ?? l.slice(6)}` : 'this workspace';
  const grants = await db.query<{ role: 'viewer' | 'author'; who: string }>(
    `select g.role, case g.subject_kind when 'org' then 'everyone in the organization' when 'team' then coalesce((select 'team ' || t.name from teams t where t.id = g.subject_id), g.subject_id)
       else coalesce((select coalesce(lower(u.email), u.subject) from users u where u.id = g.subject_id), g.subject_id) end as who
       from grants g where g.workspace_id = $1 order by g.role desc, 2`,
    [ws.id],
  );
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
    audience: [...(ws.owner_user_id ? [{ who: users.get(ws.owner_user_id) ?? ws.owner_user_id, role: 'owner' as const }] : []), ...grants.filter((g) => !ws.owner_user_id || g.who !== users.get(ws.owner_user_id))],
  };
}
