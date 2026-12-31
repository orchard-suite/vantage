/**
 * The scope rows and each workspace's owner scope. A tree is replaced as a
 * whole for one origin: what the new tree lacks is deleted, and a
 * workspace that named a deleted scope belongs to the whole estate again.
 */
import { dropContacts, holdsContacts } from '../tracking/contacts.ts';
import { queueRules } from '../jobs/rule-queue.ts';
import { shared } from '../shared/held.ts';
import type { Db } from '../db/db.ts';
import { stewardPeople } from '../auth/identity.ts';
import { silentLogger, type Logger } from '../log.ts';
import type { TopicGrant } from './topics.ts';
import { governanceState, type GovernanceState } from './governance.ts';
import { followMoved } from './moved.ts';

export type ScopeOrigin = 'catalog' | 'hub';

export interface Scope {
  readonly id: string;
  readonly name: string;
  /** The estate's own word for the level: organization, division, department, team, program. */
  readonly kind: string;
  readonly parent?: string;
  /** The owner the catalog names for it, as the catalog names them. */
  readonly steward?: string;
  /** The addresses the steward's own catalog entry lists, when the catalog names them by its key (VAN-3024). */
  readonly stewardAddresses?: readonly string[];
  /** The name the steward's own catalog entry gives them, read each time the tree is: a pending person goes by it (VAN-3024). Never kept on the row. */
  readonly stewardName?: string;
  /** The tags that let rules from elsewhere reach it. */
  readonly facets: readonly string[];
  /** The scope's page in the catalog. */
  readonly url?: string;
  /** The profile fields it states, by the names the estate's setting gives; an empty one is left out. */
  readonly profile: Readonly<Record<string, string>>;
  /** Facets the catalog gave it that are longer than a line can name; kept aside, never reached. */
  readonly refusedFacets?: readonly string[];
  /** The topics it hands out, by name (VAN-3075): the hub's governance, read beside the tree (VAN-3091). */
  readonly topics: Readonly<Record<string, TopicGrant>>;
  /** The scope it takes house lines from, when it names one beside its parent (VAN-3092): the hub's governance too. */
  readonly rulesFrom?: string;
  /** The slug of its home workspace, the department's front door (VAN-3093): the hub's governance too. */
  readonly home?: string;
  /** The identity groups its people sign in with, as the sign-in's groups claim names them. */
  readonly groups?: readonly string[];
  /** The scopes it works for beside its parent, such as the programs a team builds. */
  readonly serves?: readonly string[];
  /** The ids the catalog knew it by before, read each time the tree is: what the hub kept under one moves to this scope (`moved.ts`). Never kept on the row. */
  readonly formerly?: readonly string[];
}

interface ScopeRow {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
  readonly parent: string | null;
  readonly steward: string | null;
  readonly steward_addresses?: string[];
  readonly facets: string[];
  readonly url: string | null;
  readonly profile: Record<string, string>;
  readonly refused_facets?: string[];
  readonly groups?: string[];
  readonly serves?: string[];
}

const fromRow = (r: ScopeRow): Scope => ({
  id: r.id,
  name: r.name,
  kind: r.kind,
  ...(r.parent ? { parent: r.parent } : {}),
  ...(r.steward ? { steward: r.steward } : {}),
  ...(r.steward_addresses?.length ? { stewardAddresses: r.steward_addresses } : {}),
  facets: r.facets,
  ...(r.url ? { url: r.url } : {}),
  // Keys in one order, so a copy read back compares equal to the one written.
  profile: Object.fromEntries(Object.entries(r.profile ?? {}).sort(([a], [b]) => a.localeCompare(b))),
  ...(r.refused_facets?.length ? { refusedFacets: r.refused_facets } : {}),
  topics: {},
  ...(r.groups?.length ? { groups: r.groups } : {}),
  ...(r.serves?.length ? { serves: r.serves } : {}),
});

/** Topics in name order, each grant's keys in one order, so a copy read back compares equal to the one written. */
export function sortedTopics(t: Readonly<Record<string, TopicGrant>>): Record<string, TopicGrant> {
  return Object.fromEntries(Object.keys(t).sort().map((k) => [k, { ...(t[k]!.owner !== undefined ? { owner: t[k]!.owner } : {}), ...(t[k]!.workspace !== undefined ? { workspace: t[k]!.workspace } : {}), ...(t[k]!.steward !== undefined ? { steward: t[k]!.steward } : {}), ...(t[k]!.name !== undefined ? { name: t[k]!.name } : {}), ...(t[k]!.applies !== undefined ? { applies: t[k]!.applies } : {}) }]));
}

/** A scope as the tree's rows hold it, with the origin that wrote it. */
export type ScopeOfOrigin = Scope & { readonly origin: ScopeOrigin };

/** Every scope of every origin, by name, as its rows hold it; held while the tree stands still (VAN-3123 point 4). */
export function scopeRows(db: Db, orgId: string): Promise<readonly ScopeOfOrigin[]> {
  return shared(db, orgId, ['scopes'], 'scope-rows', async () =>
    (await db.query<ScopeRow & { origin: ScopeOrigin }>('select id, name, kind, parent, steward, steward_addresses, facets, url, profile, refused_facets, groups, serves, origin from scopes where org_id = $1 order by name, id', [orgId])).map((r) => ({ ...fromRow(r), origin: r.origin })),
  );
}

/** The tree of one origin, parents before children, then by name, with the governance the hub keeps for each scope laid over it (VAN-3091). */
export async function listScopes(db: Db, orgId: string, origin: ScopeOrigin): Promise<Scope[]> {
  const tree = await shared(db, orgId, ['scopes'], `scopes:${origin}`, async () => {
    const [rows, g] = await Promise.all([scopeRows(db, orgId), governanceState(db, orgId)]);
    return depthFirst(rows.filter((r) => r.origin === origin).map(({ origin: _, ...r }) => withGovernance(r, g)));
  });
  return [...tree];
}

/** A chart's scope with the topics it hands out and where it takes house lines from. */
export function withGovernance(s: Scope, g: GovernanceState): Scope {
  const from = g.rulesFrom.get(s.id);
  const home = g.homes.get(s.id);
  return { ...s, topics: sortedTopics(g.topics.get(s.id) ?? {}), ...(from !== undefined ? { rulesFrom: from } : {}), ...(home !== undefined ? { home } : {}) };
}

/** Parents before their children; a scope whose parent is not in the tree is a root. */
export function depthFirst(scopes: readonly Scope[]): Scope[] {
  const ids = new Set(scopes.map((s) => s.id));
  const children = new Map<string | undefined, Scope[]>();
  for (const s of scopes) {
    const up = s.parent !== undefined && ids.has(s.parent) ? s.parent : undefined;
    children.set(up, [...(children.get(up) ?? []), s]);
  }
  const out: Scope[] = [];
  const seen = new Set<string>();
  const walk = (up: string | undefined): void => {
    for (const s of children.get(up) ?? []) {
      if (seen.has(s.id)) continue;
      seen.add(s.id);
      out.push(s);
      walk(s.id);
    }
  };
  walk(undefined);
  // A cycle has no root to start from; its scopes still answer, after the rest.
  for (const s of scopes) if (!seen.has(s.id)) out.push(s);
  return out;
}

/** Replaces one origin's tree with `next`, in one transaction. */
export async function replaceScopes(db: Db, orgId: string, origin: ScopeOrigin, next: readonly Scope[], log: Logger = silentLogger): Promise<{ added: number; changed: number; removed: number; pending: number; moved: number }> {
  return db.transaction(async (tx) => {
    const before = new Map((await tx.query<ScopeRow>('select id, name, kind, parent, steward, steward_addresses, facets, url, profile, refused_facets, groups, serves from scopes where org_id = $1 and origin = $2', [orgId, origin])).map((r) => [r.id, JSON.stringify(fromRow(r))]));
    // Another origin's rows give way: the tree has one source at a time.
    await tx.query('delete from scopes where org_id = $1 and origin <> $2', [orgId, origin]);
    let added = 0;
    let changed = 0;
    for (const s of next) {
      const was = before.get(s.id);
      before.delete(s.id);
      if (was === JSON.stringify(fromRow(toRow(s)))) continue;
      // The chart alone: topics and rules_from are governance the hub keeps apart (VAN-3091).
      if (was === undefined) added += 1;
      else changed += 1;
      await tx.query(
        `insert into scopes (org_id, id, name, kind, parent, steward, facets, origin, url, profile, refused_facets, steward_addresses, groups, serves) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
         on conflict (org_id, id) do update set name = excluded.name, kind = excluded.kind, parent = excluded.parent, steward = excluded.steward, facets = excluded.facets, origin = excluded.origin, url = excluded.url, profile = excluded.profile, refused_facets = excluded.refused_facets, steward_addresses = excluded.steward_addresses, groups = excluded.groups, serves = excluded.serves, updated_at = now()`,
        [orgId, s.id, s.name, s.kind, s.parent ?? null, s.steward ?? null, [...s.facets], origin, s.url ?? null, JSON.stringify(s.profile), [...(s.refusedFacets ?? [])], [...(s.stewardAddresses ?? [])], [...(s.groups ?? [])], [...(s.serves ?? [])]],
      );
    }
    // A scope the catalog reads under a new id takes what the hub kept under its old one, before that row goes (ORC-1029).
    const followed = await followMoved(tx, orgId, next.flatMap((s) => (s.formerly?.length ? [{ id: s.id, formerly: s.formerly }] : [])), new Set(next.map((s) => s.id)), log);
    const gone = [...before.keys()];
    if (gone.length) await tx.query('delete from scopes where org_id = $1 and id = any($2::text[])', [orgId, gone]);
    // Each steward is a person with every address the tree knows them by; one who never signed in is a pending person, so what serves their scope has an owner (VAN-3024).
    const pending = await stewardPeople(tx, log, orgId, next.map((s) => ({ addresses: [...(s.steward ? [s.steward] : []), ...(s.stewardAddresses ?? [])], ...(s.stewardName ? { name: s.stewardName } : {}) })));
    // A former id the tree never held, with nothing kept under it, moved nothing.
    return { added, changed, removed: gone.length, pending, moved: followed.moves.filter((m) => before.has(m.from) || m.rows > 0).length };
  });
}

/** Moves every row to `origin`: an estate that leaves the catalog starts from its copy. */
export async function adoptScopes(db: Db, orgId: string, origin: ScopeOrigin): Promise<void> {
  await db.query('update scopes set origin = $2, updated_at = now() where org_id = $1', [orgId, origin]);
}

const toRow = (s: Scope): ScopeRow => ({ id: s.id, name: s.name, kind: s.kind, parent: s.parent ?? null, steward: s.steward ?? null, steward_addresses: [...(s.stewardAddresses ?? [])], facets: [...s.facets], url: s.url ?? null, profile: { ...s.profile }, refused_facets: [...(s.refusedFacets ?? [])], groups: [...(s.groups ?? [])], serves: [...(s.serves ?? [])] });

/** Each workspace that names a scope, by slug. */
export async function workspaceScopes(db: Db, orgId: string): Promise<Map<string, string>> {
  const rows = await db.query<{ slug: string; scope: string }>('select slug, scope from workspaces where org_id = $1 and scope is not null and disabled_at is null order by slug', [orgId]);
  return new Map(rows.map((r) => [r.slug, r.scope]));
}

/** Each workspace that names the program it serves, by slug. */
export async function workspacePrograms(db: Db, orgId: string): Promise<Map<string, string>> {
  const rows = await db.query<{ slug: string; program: string }>('select slug, program from workspaces where org_id = $1 and program is not null and disabled_at is null order by slug', [orgId]);
  return new Map(rows.map((r) => [r.slug, r.program]));
}

export async function setWorkspaceProgram(db: Db, orgId: string, workspaceId: string, program: string | null): Promise<void> {
  await db.query('update workspaces set program = $3 where org_id = $1 and id = $2', [orgId, workspaceId, program]);
  await queueRules(db, orgId, workspaceId);
}

export async function setWorkspaceScope(db: Db, orgId: string, workspaceId: string, scope: string | null): Promise<void> {
  await db.query('update workspaces set scope = $3 where org_id = $1 and id = $2', [orgId, workspaceId, scope]);
  await queueRules(db, orgId, workspaceId);
}

/** A scope and the scopes above it, nearest first: what a workspace in it inherits from. */
export async function lineage(db: Db, orgId: string, id: string): Promise<Scope[]> {
  const all = await shared(db, orgId, ['scopes'], 'scope-tree', async () => {
    const [rows, g] = await Promise.all([scopeRows(db, orgId), governanceState(db, orgId)]);
    return new Map(rows.map(({ origin: _, ...r }) => [r.id, withGovernance(r, g)]));
  });
  const out: Scope[] = [];
  for (let at = all.get(id); at && !out.some((s) => s.id === at!.id); at = at.parent ? all.get(at.parent) : undefined) out.push(at);
  return out;
}

/** Each named scope the tree holds, with every scope under it, from the held tree. */
export async function scopesUnder(db: Db, orgId: string, roots: readonly string[]): Promise<string[]> {
  if (!roots.length) return [];
  const rows = await scopeRows(db, orgId);
  const kids = new Map<string, string[]>();
  for (const r of rows) if (r.parent) kids.set(r.parent, [...(kids.get(r.parent) ?? []), r.id]);
  const held = new Set(rows.map((r) => r.id));
  const out = new Set<string>();
  const walk = (id: string): void => {
    if (out.has(id)) return;
    out.add(id);
    for (const k of kids.get(id) ?? []) walk(k);
  };
  for (const r of roots) if (held.has(r)) walk(r);
  return [...out];
}

/** A scope's name and kind from the tree, for words a person reads; undefined for one the tree does not hold. */
export async function scopeNamed(db: Db, orgId: string, id: string): Promise<{ readonly name: string; readonly kind: string } | undefined> {
  const s = (await scopeRows(db, orgId)).find((r) => r.id === id);
  return s ? { name: s.name, kind: s.kind } : undefined;
}

/** A scope as a person says it: "Payments, a team". */
export const scopeText = (s: { readonly name: string; readonly kind: string }): string => `${s.name}, ${/^[aeiou]/i.test(s.kind) ? 'an' : 'a'} ${s.kind}`;

/** Each workspace that states its classification level, by slug. */
export async function workspaceLevels(db: Db, orgId: string): Promise<Map<string, string>> {
  const rows = await db.query<{ slug: string; level: string }>('select slug, level from workspaces where org_id = $1 and level is not null order by slug', [orgId]);
  return new Map(rows.map((r) => [r.slug, r.level]));
}

/** Each workspace that names its work kind, by slug. */
export async function workspaceWorkKinds(db: Db, orgId: string): Promise<Map<string, string>> {
  const rows = await db.query<{ slug: string; work_kind: string }>('select slug, work_kind from workspaces where org_id = $1 and work_kind is not null order by slug', [orgId]);
  return new Map(rows.map((r) => [r.slug, r.work_kind]));
}

export async function setWorkspaceLevel(db: Db, orgId: string, workspaceId: string, level: string | null): Promise<void> {
  await db.query('update workspaces set level = $3 where org_id = $1 and id = $2', [orgId, workspaceId, level]);
  // Contact details leave with the level that let the space hold them; one that may hold them now reads its tracker again for them.
  if (!holdsContacts(level)) await dropContacts(db, workspaceId);
  else await db.query("update workspace_mirrors set read_all = true where workspace_id = $1 and live and tracker <> 'confluence'", [workspaceId]);
}

export async function setWorkspaceWorkKind(db: Db, orgId: string, workspaceId: string, kind: string | null): Promise<void> {
  await db.query('update workspaces set work_kind = $3 where org_id = $1 and id = $2', [orgId, workspaceId, kind]);
}
