/**
 * The analytics grants as text at `analytics-grants` (VAN-3094): who reads
 * numbers about people in each workspace and under each scope, and whether
 * each scope's numbers by person go into the dataset tables. Read and
 * changed with the five verbs like every other thing (VAN-5002).
 *
 * A workspace's grants are its owner's or a Platform admin's to change; a
 * scope's grants and its sharing are its steward's, a steward's above it,
 * or an admin's. An agent under a standing delegation changes none of it.
 * A reader sees the grants of the workspaces they may open and every
 * scope's; a write leaves the rest as they stand.
 */
import { parse, stringify } from 'yaml';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { audit, type Surface } from '../audit.ts';
import { accessibleWorkspaces, isWorkspaceOwner } from '../authz.ts';
import { badRequest, forbidden } from '../http.ts';
import { randomId, sha256 } from '../crypto.ts';
import { maybe } from '../db/db.ts';
import { personByAddress } from '../auth/people.ts';
import { delegated } from '../decisions/policy-text.ts';
import { whoOf } from '../decisions/write.ts';
import { maySteer } from '../steering/text.ts';

/** The address of every analytics grant. */
export const ANALYTICS_GRANTS = 'analytics-grants';

const Who = z.string().trim().min(1).max(254).describe('A person by email, or a team as team:<slug>');
const ScopeEntrySchema = z
  .object({
    grants: z.array(Who).max(200).optional().describe("Who reads numbers about people in every workspace this scope owns"),
    share: z.boolean().optional().describe('Whether its numbers by person go into the dataset tables; unset, the nearest scope above that says decides, and none says no'),
  })
  .strict();
type ScopeEntry = z.output<typeof ScopeEntrySchema>;

export const GrantsDocSchema = z
  .object({
    workspaces: z.record(z.string().min(1), z.array(Who).max(200)).optional().describe('By workspace slug: who reads numbers about its people'),
    scopes: z.record(z.string().min(1), ScopeEntrySchema).optional().describe('By scope id'),
  })
  .strict();
export type GrantsDoc = z.output<typeof GrantsDocSchema>;

interface GrantRow {
  readonly workspace_id: string | null;
  readonly scope: string | null;
  readonly subject_kind: 'user' | 'team';
  readonly subject_id: string;
  readonly name: string | null;
}

const sortedNames = (xs: readonly string[]): string[] => [...new Set(xs.map((x) => x.trim().toLowerCase()))].sort();

/** The grants as the caller may see them: the workspaces they may open, and every scope. */
export async function grantsDoc(ctx: AppContext, p: Principal): Promise<GrantsDoc> {
  const open = new Map((await accessibleWorkspaces(ctx.db, p)).map((w) => [w.id, w.slug]));
  const rows = await ctx.db.query<GrantRow>(
    `select g.workspace_id, g.scope, g.subject_kind, g.subject_id,
            case when g.subject_kind = 'team' then 'team:' || t.slug else coalesce(u.email, u.id) end as name
       from analytics_grants g left join users u on g.subject_kind = 'user' and u.id = g.subject_id left join teams t on g.subject_kind = 'team' and t.id = g.subject_id
      where g.org_id = $1`,
    [p.orgId],
  );
  const sharing = await ctx.db.query<{ scope: string; people: boolean }>('select scope, people from scope_sharing where org_id = $1', [p.orgId]);
  const workspaces: Record<string, string[]> = {};
  const scopes: Record<string, ScopeEntry> = {};
  for (const r of rows) {
    const name = r.name ?? r.subject_id;
    if (r.workspace_id) {
      const slug = open.get(r.workspace_id);
      if (slug) workspaces[slug] = sortedNames([...(workspaces[slug] ?? []), name]);
    } else if (r.scope) scopes[r.scope] = { ...scopes[r.scope], grants: sortedNames([...(scopes[r.scope]?.grants ?? []), name]) };
  }
  for (const s of sharing) scopes[s.scope] = { ...scopes[s.scope], share: s.people };
  const sortKeys = <T>(o: Record<string, T>): Record<string, T> => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
  return { ...(Object.keys(workspaces).length ? { workspaces: sortKeys(workspaces) } : {}), ...(Object.keys(scopes).length ? { scopes: sortKeys(scopes) } : {}) };
}

export const grantsText = (doc: GrantsDoc): string => (Object.keys(doc).length ? stringify(doc, { lineWidth: 0 }) : '{}\n');

const versionOf = async (text: string): Promise<string> => (await sha256(text)).slice(0, 16);

export async function grantsThing(ctx: AppContext, p: Principal): Promise<{ address: string; version: string; text: string }> {
  const text = grantsText(await grantsDoc(ctx, p));
  return { address: ANALYTICS_GRANTS, version: await versionOf(text), text };
}

export function parseGrantsText(text: string): GrantsDoc {
  let raw: unknown;
  try {
    raw = parse(text) ?? {};
  } catch (err) {
    throw badRequest(`${ANALYTICS_GRANTS} is not YAML: ${(err as Error).message}`);
  }
  const r = GrantsDocSchema.safeParse(raw);
  if (!r.success) throw badRequest(`${ANALYTICS_GRANTS} does not read: ${r.error.issues.map((i) => `${i.path.join('.') || 'text'}: ${i.message}`).join('; ')}`);
  return r.data;
}

/** The person or team a grant names, or a refusal that says why. */
async function subjectOf(ctx: AppContext, p: Principal, where: string, who: string): Promise<{ kind: 'user' | 'team'; id: string }> {
  if (who.startsWith('team:')) {
    const t = await maybe<{ id: string }>(ctx.db, 'select id from teams where org_id = $1 and slug = $2', [p.orgId, who.slice(5)]);
    if (!t) throw badRequest(`${where}: no team ${who.slice(5)} in this organization`);
    return { kind: 'team', id: t.id };
  }
  const id = await personByAddress(ctx.db, p.orgId, who);
  if (!id) throw badRequest(`${where}: no person ${who} in this organization; a grant names a person who has signed in, by email, or team:<slug>`);
  return { kind: 'user', id };
}

export interface GrantsChange {
  readonly status: 'saved' | 'unchanged';
  readonly version: string;
  readonly message: string;
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const tidyScope = (x: ScopeEntry | undefined): ScopeEntry | undefined => {
  if (!x) return undefined;
  const out = { ...(x.grants?.length ? { grants: sortedNames(x.grants) } : {}), ...(x.share !== undefined ? { share: x.share } : {}) };
  return Object.keys(out).length ? out : undefined;
};

/** Saves the grants and the sharing a document states for each workspace and scope it changes. */
export async function changeGrants(ctx: AppContext, p: Principal, given: GrantsDoc, surface: Surface): Promise<GrantsChange> {
  const now = await grantsDoc(ctx, p);
  const wsNext = Object.fromEntries(Object.entries(given.workspaces ?? {}).filter(([, v]) => v.length).map(([k, v]) => [k, sortedNames(v)]));
  const scNext = Object.fromEntries(Object.entries(given.scopes ?? {}).flatMap(([k, v]) => (tidyScope(v) ? [[k, tidyScope(v)!] as const] : [])));
  const wsChanged = [...new Set([...Object.keys(now.workspaces ?? {}), ...Object.keys(wsNext)])].sort().filter((k) => !same(now.workspaces?.[k], wsNext[k]));
  const scChanged = [...new Set([...Object.keys(now.scopes ?? {}), ...Object.keys(scNext)])].sort().filter((k) => !same(tidyScope(now.scopes?.[k]), scNext[k]));
  if (!wsChanged.length && !scChanged.length) {
    const v = await versionOf(grantsText(now));
    return { status: 'unchanged', version: v, message: `unchanged: ${ANALYTICS_GRANTS} is still version ${v}` };
  }
  if (await delegated(ctx.db, p)) throw forbidden('an agent under a standing delegation never changes who reads numbers about people; tell the person it acts for');
  const open = new Map((await accessibleWorkspaces(ctx.db, p)).map((w) => [w.slug, w]));
  const writes: { workspace?: string; scope?: string; subjects: { kind: 'user' | 'team'; id: string }[]; share?: boolean | null }[] = [];
  for (const slug of wsChanged) {
    const ws = open.get(slug);
    if (!ws) throw badRequest(`workspaces.${slug}: no workspace ${slug} you may open`);
    if (!isWorkspaceOwner(p, ws)) throw forbidden(`only the owner of ${slug} or a Platform admin gives its analytics grant`);
    writes.push({ workspace: ws.id, subjects: await Promise.all((wsNext[slug] ?? []).map((w) => subjectOf(ctx, p, `workspaces.${slug}`, w))) });
  }
  for (const id of scChanged) {
    if (!(await maybe(ctx.db, 'select 1 as x from scopes where org_id = $1 and id = $2', [p.orgId, id]))) throw badRequest(`scopes.${id}: no scope ${id} in the tree (vantage_outline scopes)`);
    if (!(await maySteer(ctx, p, id))) throw forbidden(`only the steward of ${id}, a steward above it, or an admin gives its analytics grant and sets its sharing`);
    const x = scNext[id];
    writes.push({ scope: id, subjects: await Promise.all((x?.grants ?? []).map((w) => subjectOf(ctx, p, `scopes.${id}`, w))), share: x?.share ?? null });
  }
  await ctx.db.transaction(async (tx) => {
    for (const w of writes) {
      if (w.workspace) await tx.query('delete from analytics_grants where org_id = $1 and workspace_id = $2', [p.orgId, w.workspace]);
      else await tx.query('delete from analytics_grants where org_id = $1 and scope = $2', [p.orgId, w.scope]);
      for (const s of w.subjects) await tx.query('insert into analytics_grants (id, org_id, workspace_id, scope, subject_kind, subject_id, granted_by) values ($1, $2, $3, $4, $5, $6, $7) on conflict do nothing', [randomId(), p.orgId, w.workspace ?? null, w.scope ?? null, s.kind, s.id, p.userId]);
      if (w.scope && w.share === null) await tx.query('delete from scope_sharing where org_id = $1 and scope = $2', [p.orgId, w.scope]);
      else if (w.scope && w.share !== undefined) await tx.query('insert into scope_sharing (org_id, scope, people, set_by) values ($1, $2, $3, $4) on conflict (org_id, scope) do update set people = excluded.people, set_by = excluded.set_by, set_at = now()', [p.orgId, w.scope, w.share, p.userId]);
    }
    await audit(tx, ctx.log, { orgId: p.orgId, who: whoOf(p), what: 'analytics.grants', surface, target: ANALYTICS_GRANTS, details: { workspaces: wsChanged, scopes: scChanged, after: { workspaces: Object.fromEntries(wsChanged.map((k) => [k, wsNext[k] ?? null])), scopes: Object.fromEntries(scChanged.map((k) => [k, scNext[k] ?? null])) } } });
  });
  ctx.log.info('analytics.grants.changed', { workspaces: wsChanged.length, scopes: scChanged.length });
  const v = await versionOf(grantsText(await grantsDoc(ctx, p)));
  return { status: 'saved', version: v, message: `saved ${ANALYTICS_GRANTS} version ${v}: ${[...wsChanged.map((k) => `${k} ${wsNext[k] ? 'set' : 'cleared'}`), ...scChanged.map((k) => `${k} ${scNext[k] ? 'set' : 'cleared'}`)].join('; ')}` };
}

/** The outline of `analytics-grants`: one line per workspace and scope that says anything. */
export function grantsOutline(doc: GrantsDoc): string[] {
  const out = [
    ...Object.entries(doc.workspaces ?? {}).map(([slug, who]) => `workspaces.${slug}  ${who.length} holder${who.length === 1 ? '' : 's'}`),
    ...Object.entries(doc.scopes ?? {}).map(([id, x]) => `scopes.${id}  ${x.grants?.length ?? 0} holder${x.grants?.length === 1 ? '' : 's'}${x.share !== undefined ? `; shares numbers by person: ${x.share ? 'yes' : 'no'}` : ''}`),
  ];
  return out.length ? out : ['no analytics grants: numbers about people open only to the person, their manager, Platform admins, and org readers (guide#analytics)'];
}
