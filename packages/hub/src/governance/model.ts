/**
 * What the Governance page and the `governance` address read (VAN-2017):
 * every layer of the tree with the ruling policy it sets and the lock above
 * it, each workspace that keeps records with who rules them now, proposals
 * waiting oldest first, recent policy changes, the standard's settings, and
 * the findings worth a look. Nothing here decides: it asks the same
 * functions the gate does (decisions/authority.ts, decisions/policy.ts).
 */
import type { Db } from '../db/db.ts';
import { authorityOf, RULED, type Ruled } from '../decisions/authority.ts';
import { chainOf, heldChain, policyRows, resolve, type Effective, type Layer } from '../decisions/policy.ts';
import { type Policy } from '../decisions/policy-schema.ts';
import { scopeOwner, workspaceScope } from '../decisions/owner.ts';
import { recordUrl } from '../decisions/read.ts';
import { refOf } from '../decisions/repo.ts';
import { depthFirst, listScopes } from '../scopes/repo.ts';
import { scopeSetting } from '../scopes/setting.ts';
import { standardSetting, type StandardSetting } from '../standards/setting.ts';
import { findingsOf, type Finding } from './findings.ts';

export interface LayerView {
  readonly layer: Layer;
  /** A person's name for it: the estate, a kind, a scope's name, a workspace's name. */
  readonly name: string;
  readonly kind: 'estate' | 'kind' | 'scope' | 'workspace';
  /** How deep it sits in the scope tree, for the page's indent. */
  readonly depth: number;
  /** The scope or workspace slug the page links. */
  readonly key: string;
  readonly policy: Policy | null;
  /** A locked layer above it, whose policy holds here. */
  readonly lockedBy: Layer | null;
  readonly updatedBy: string | null;
  readonly updatedAt: Date | null;
}

export interface WorkspaceRule {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly scope: string | null;
  readonly owner: string | null;
  readonly registries: readonly string[];
  /** The policy for a plain record and for one that sets a line. */
  readonly records: Effective;
  readonly lines: Effective;
  /** Who rules a new plain record here now, by address. */
  readonly rulers: readonly string[];
  readonly lineRulers: readonly string[];
}

export interface WaitingView {
  readonly ref: string;
  readonly title: string;
  readonly workspace: string;
  readonly url: string;
  readonly days: number;
  readonly rulers: readonly string[];
  readonly needs: number;
  readonly approvals: number;
  readonly escalated: boolean;
  readonly escalateDays: number | null;
}

export interface PolicyChangeView {
  readonly who: string;
  readonly at: Date;
  readonly changes: readonly string[];
  readonly shift: readonly string[];
}

export interface Governance {
  readonly layers: readonly LayerView[];
  readonly workspaces: readonly WorkspaceRule[];
  readonly waiting: readonly WaitingView[];
  readonly changes: readonly PolicyChangeView[];
  readonly standard: StandardSetting;
  /** Rulings an admin made for an owner in the last 30 days (VAN-3073). */
  readonly adminRulings: number;
  readonly findings: readonly Finding[];
}

const DAY = 86_400_000;
const WAITING_SHOWN = 100;
const CHANGES_SHOWN = 30;

/** Every person's address, by id, for the page to name rulers. */
async function addresses(db: Db, orgId: string): Promise<Map<string, string>> {
  return new Map((await db.query<{ id: string; label: string }>('select id, coalesce(lower(email), display_name, subject) as label from users where org_id = $1', [orgId])).map((u) => [u.id, u.label]));
}

export async function governance(db: Db, orgId: string, now = Date.now()): Promise<Governance> {
  const rows = await policyRows(db, orgId);
  const policies = new Map<string, Policy>(rows.map((r) => [r.layer, r.policy]));
  const by = new Map(rows.map((r) => [r.layer, r]));
  const names = await addresses(db, orgId);
  const tree = depthFirst(await listScopes(db, orgId, (await scopeSetting(db, orgId)).source));
  const depthOf = new Map<string, number>();
  for (const s of tree) depthOf.set(s.id, s.parent && depthOf.has(s.parent) ? depthOf.get(s.parent)! + 1 : 0);
  const ws = await db.query<{ id: string; slug: string; name: string; scope: string | null; owner: string | null }>(
    `select w.id, w.slug, w.name, w.scope, coalesce(lower(u.email), u.display_name, u.subject) as owner from workspaces w left join users u on u.id = w.owner_user_id
      where w.org_id = $1 and w.kind = 'team' and w.disabled_at is null order by w.name`,
    [orgId],
  );
  const regs = await db.query<{ workspace_id: string; prefix: string }>('select workspace_id, prefix from decision_registries where org_id = $1 order by prefix', [orgId]);
  const layerOf = (layer: Layer, name: string, kind: LayerView['kind'], depth: number, key: string, chain: readonly Layer[]): LayerView => {
    const r = by.get(layer);
    const lock = heldChain(chain, policies).lockedBy;
    return { layer, name, kind, depth, key, policy: r?.policy ?? null, lockedBy: lock && lock !== layer ? lock : null, updatedBy: r?.updated_by ? (names.get(r.updated_by) ?? null) : null, updatedAt: r?.updated_at ?? null };
  };
  const kinds = [...new Set(tree.map((s) => s.kind))];
  const layers: LayerView[] = [layerOf('estate', 'The estate', 'estate', 0, 'estate', ['estate']), ...kinds.map((k) => layerOf(`kind:${k}`, `Every ${k}`, 'kind', 0, k, [`kind:${k}`, 'estate']))];
  for (const s of tree) {
    const above: Layer[] = [];
    for (let at: string | undefined = s.id, hops = 0; at && hops < 20; at = tree.find((x) => x.id === at)?.parent, hops += 1) above.push(`scope:${at}`);
    const chain: Layer[] = [...above, `kind:${s.kind}`, 'estate'];
    layers.push(layerOf(`scope:${s.id}`, s.name, 'scope', depthOf.get(s.id) ?? 0, s.id, chain));
    for (const w of ws.filter((x) => x.scope === s.id)) layers.push(layerOf(`workspace:${w.id}`, w.name, 'workspace', (depthOf.get(s.id) ?? 0) + 1, w.slug, [`workspace:${w.id}`, ...chain]));
  }
  for (const w of ws.filter((x) => !x.scope)) layers.push(layerOf(`workspace:${w.id}`, w.name, 'workspace', 0, w.slug, [`workspace:${w.id}`, 'estate']));

  // Who rules a new record in each workspace that keeps records.
  const keeping = ws.filter((w) => regs.some((r) => r.workspace_id === w.id));
  const probe = async (w: (typeof ws)[number], position: boolean): Promise<Ruled> => ({
    id: `${position ? 'line' : 'plain'}:${w.id}`,
    deciders: [],
    workspace_id: w.id,
    owner: await scopeOwner(db, orgId, await workspaceScope(db, w.id)),
    promotion: null,
    status: 'proposed',
    position: position ? { line: 'probe', binding: 'must', binds: ['people'], reach: { below: true, facets: [], paths: [] }, enforced_by: [], checked_by: [], locked: false } : null,
  });
  const probes = [...(await Promise.all(keeping.map((w) => probe(w, false)))), ...(await Promise.all(keeping.map((w) => probe(w, true))))];
  const authority = await authorityOf(db, orgId, probes);
  const label = (ids: readonly string[]): string[] => ids.map((id) => names.get(id) ?? id).sort();
  const workspaces: WorkspaceRule[] = [];
  for (const w of keeping) {
    const chain = await chainOf(db, orgId, w.id);
    workspaces.push({
      id: w.id,
      slug: w.slug,
      name: w.name,
      scope: w.scope,
      owner: w.owner,
      registries: regs.filter((r) => r.workspace_id === w.id).map((r) => r.prefix),
      records: resolve(chain, policies),
      lines: resolve(chain, policies, true),
      rulers: label(authority.get(`plain:${w.id}`)?.rulers ?? []),
      lineRulers: label(authority.get(`line:${w.id}`)?.rulers ?? []),
    });
  }

  // Proposals waiting, oldest first.
  const proposed = await db.query<Ruled & { number: number; prefix: string; title: string; slug: string; since: Date }>(
    `select ${RULED}, d.number, r.prefix, d.title, w.slug, coalesce((select min(v.created_at) from decision_revisions v where v.decision_id = d.id and v.snapshot->>'status' = 'proposed'), d.created_at) as since
       from decisions d join decision_registries r on r.id = d.registry_id join workspaces w on w.id = r.workspace_id
      where d.org_id = $1 and d.status = 'proposed' and w.disabled_at is null order by since limit ${WAITING_SHOWN}`,
    [orgId],
  );
  const waitingAuthority = await authorityOf(db, orgId, proposed, now);
  const approvals = new Map(
    proposed.length
      ? (
          await db.query<{ decision_id: string; n: number }>(
            `select a.decision_id, count(distinct coalesce(a.for_user, a.user_id))::int as n from decision_approvals a
              where a.decision_id = any($1::text[]) and a.revision_id = (select v.id from decision_revisions v where v.decision_id = a.decision_id order by v.created_at desc, v.id desc limit 1) group by a.decision_id`,
            [proposed.map((r) => r.id)],
          )
        ).map((r) => [r.decision_id, r.n])
      : [],
  );
  const waiting = proposed.map((r): WaitingView => {
    const a = waitingAuthority.get(r.id)!;
    const ref = refOf(r);
    return {
      ref,
      title: r.title,
      workspace: r.slug,
      url: recordUrl(r.slug, ref),
      days: Math.floor((now - new Date(r.since).getTime()) / DAY),
      rulers: label(a.rulers),
      needs: a.needs,
      approvals: approvals.get(r.id) ?? 0,
      escalated: a.escalated,
      escalateDays: a.policy?.escalateDays ?? null,
    };
  });

  const changes = (
    await db.query<{ who: string; at: Date; details: { changes?: string[]; shift?: string[] } }>(
      `select a.who, a.at, a.details from audit a where a.org_id = $1 and a.what = 'policy.change' order by a.at desc limit ${CHANGES_SHOWN}`,
      [orgId],
    )
  ).map((c) => ({ who: names.get(c.who.split(' ')[0]!) ?? c.who, at: c.at, changes: c.details.changes ?? [], shift: c.details.shift ?? [] }));
  const adminRulings = (
    await db.query<{ n: number }>(
      `select count(*)::int as n from decision_revisions where org_id = $1 and message like '%(by an admin, for %' and created_at > now() - interval '30 days'`,
      [orgId],
    )
  )[0]!.n;
  const standard = await standardSetting(db, orgId);
  const findings = await findingsOf(db, orgId, { layers, workspaces, waiting, adminRulings });
  return { layers, workspaces, waiting, changes, standard, adminRulings, findings };
}
