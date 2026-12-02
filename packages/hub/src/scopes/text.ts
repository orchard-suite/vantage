/**
 * The scope tree as text at the address `scopes`: where it comes from, the
 * scopes parents first, and the workspaces that name one. A workspace not
 * listed belongs to the whole estate. One text form, read and written by
 * the five verbs and the REST text routes like every other thing
 * (VAN-5002).
 */
import { parse, stringify } from 'yaml';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { memberWorkspaces } from '../authz.ts';
import { sha256 } from '../crypto.ts';
import { badRequest } from '../http.ts';
import { listScopes, sortedTopics, workspaceLevels, workspacePrograms, workspaceScopes, workspaceWorkKinds, type Scope } from './repo.ts';
import { TopicsSchema } from './topics.ts';
import { AccessSettingSchema, CatalogSettingSchema, DEFAULT_PROFILE, HomesSchema, ProfileFieldsSchema, scopeSetting, type ScopeSetting } from './setting.ts';
import { LevelSchema } from './level.ts';
import { ESTATE } from '../standards/model.ts';
import { FACET_MAX } from '../decisions/types.ts';

/** The address of the tree. */
export const SCOPES = 'scopes';

export interface ScopesState {
  readonly setting: ScopeSetting;
  readonly scopes: readonly Scope[];
  /** Workspace slug to the scope it names, for the workspaces the reader may see. */
  readonly workspaces: ReadonlyMap<string, string>;
  /** Workspace slug to the program it serves, a second axis beside its owner (VAN-3017). */
  readonly programs: ReadonlyMap<string, string>;
  /** Workspace slug to the classification level it states (VAN-2015). */
  readonly levels: ReadonlyMap<string, string>;
  /** Workspace slug to the prefix of its work kind (VAN-2015). */
  readonly work: ReadonlyMap<string, string>;
}

/** The tree as the reader may see it: every scope, and the workspaces of their library that name one. */
export async function scopesState(ctx: AppContext, p: Principal): Promise<ScopesState> {
  const setting = await scopeSetting(ctx.db, p.orgId);
  const [scopes, named, serving, levels, work, mine] = await Promise.all([listScopes(ctx.db, p.orgId, setting.source), workspaceScopes(ctx.db, p.orgId), workspacePrograms(ctx.db, p.orgId), workspaceLevels(ctx.db, p.orgId), workspaceWorkKinds(ctx.db, p.orgId), memberWorkspaces(ctx.db, p)]);
  const seen = new Set(mine.map((w) => w.slug));
  const mineOnly = (m: ReadonlyMap<string, string>): Map<string, string> => new Map([...m].filter(([slug]) => seen.has(slug)));
  return { setting, scopes, workspaces: mineOnly(named), programs: mineOnly(serving), levels: mineOnly(levels), work: mineOnly(work) };
}

export function scopesText(s: ScopesState): string {
  const doc: Record<string, unknown> = { source: s.setting.source };
  if (s.setting.source === 'catalog') doc['catalog'] = s.setting.catalog;
  doc['profile'] = [...s.setting.profile];
  if (s.setting.access) doc['access'] = s.setting.access;
  if (s.setting.homes?.length) doc['homes'] = [...s.setting.homes];
  const fields = s.setting.profile;
  const profileOf = (x: Scope): Record<string, string> => Object.fromEntries([...fields.filter((f) => x.profile[f] !== undefined), ...Object.keys(x.profile).filter((f) => !fields.includes(f)).sort()].map((f) => [f, x.profile[f]!]));
  doc['scopes'] = s.scopes.map((x) => ({ id: x.id, name: x.name, kind: x.kind, ...(x.parent ? { parent: x.parent } : {}), ...(x.steward ? { steward: x.steward } : {}), ...(x.facets.length ? { facets: [...x.facets] } : {}), ...(Object.keys(x.topics).length ? { topics: sortedTopics(x.topics) } : {}), ...(x.rulesFrom !== undefined ? { rules_from: x.rulesFrom } : {}), ...(x.home !== undefined ? { home: x.home } : {}), ...(x.url ? { url: x.url } : {}), ...(Object.keys(x.profile).length ? { profile: profileOf(x) } : {}), ...(x.groups?.length ? { groups: [...x.groups] } : {}), ...(x.serves?.length ? { serves: [...x.serves] } : {}) }));
  // A workspace that names only its owner keeps the plain form; one that says more names each part.
  const slugs = [...new Set([...s.workspaces.keys(), ...s.programs.keys(), ...s.levels.keys(), ...s.work.keys()])].sort();
  doc['workspaces'] = Object.fromEntries(
    slugs.map((slug) => {
      const more = s.programs.has(slug) || s.levels.has(slug) || s.work.has(slug);
      if (!more) return [slug, s.workspaces.get(slug)];
      const at = (m: ReadonlyMap<string, string>, k: string): Record<string, string> => (m.has(slug) ? { [k]: m.get(slug)! } : {});
      return [slug, { ...at(s.workspaces, 'owner'), ...at(s.programs, 'program'), ...at(s.levels, 'level'), ...at(s.work, 'work') }];
    }),
  );
  return stringify(doc, { lineWidth: 0 });
}

export async function scopesVersion(text: string): Promise<string> {
  return (await sha256(text)).slice(0, 16);
}

const ScopeSchema = z
  .object({
    id: z.string().regex(/^\S+$/, 'a scope id has no spaces'),
    name: z.string().min(1),
    kind: z.string().min(1),
    parent: z.string().min(1).optional(),
    steward: z.string().min(1).optional(),
    facets: z.array(z.string().min(1).max(FACET_MAX, `a facet is at most ${FACET_MAX} characters, the most a line's reach.facets can name`)).default([]),
    url: z.string().optional(),
    profile: z.record(z.string(), z.string().nullish()).default({}).describe('The profile fields it states; one left out shows its nearest ancestor'),
    topics: TopicsSchema.describe('The topics it hands out (VAN-3075): topic to { owner: <scope> } or { workspace: <slug> }, with a steward and the sentence that says when it applies; the hub keeps them for any tree source (VAN-3091)'),
    home: z.string().min(1).optional().describe("The slug of its home workspace, for a kind under homes: (VAN-3093); an admin's, kept by the hub"),
    rules_from: z.string().min(1).optional().describe('The scope it takes house lines from, when not its parent (VAN-3092); the hub keeps it for any tree source'),
    groups: z.array(z.string().min(1)).default([]).describe('The identity groups its people sign in with, as the groups claim names them'),
    serves: z.array(z.string().min(1)).default([]).describe('The scopes it works for beside its parent'),
  })
  .strict();

const TextSchema = z
  .object({
    source: z.enum(['hub', 'catalog']),
    catalog: CatalogSettingSchema.optional(),
    profile: ProfileFieldsSchema.default([...DEFAULT_PROFILE]),
    access: AccessSettingSchema.optional(),
    homes: HomesSchema.optional(),
    scopes: z.array(ScopeSchema).nullish(),
    workspaces: z
      .record(
        z.string(),
        z.union([
          z.string().min(1),
          z
            .object({
              owner: z.string().min(1).optional(),
              program: z.string().min(1).optional(),
              level: LevelSchema.optional().describe('general, internal, or restricted (VAN-2015)'),
              work: z.string().min(1).optional().describe("The prefix of the kind in the workspace that holds its work"),
            })
            .strict(),
        ]),
      )
      .nullish(),
  })
  .strict();

export function parseScopesText(text: string): ScopesState {
  let raw: unknown;
  try {
    raw = parse(text);
  } catch (err) {
    throw badRequest(`the scope tree is not YAML: ${(err as Error).message}`);
  }
  const catalog = (raw as { catalog?: unknown } | null)?.catalog;
  if (typeof catalog === 'object' && catalog !== null && 'topics' in catalog) throw badRequest('catalog.topics is retired (VAN-3091): the topics a scope hands out are the hub\'s, for a catalog tree too. Take it out of catalog: and name each scope\'s topics: under scopes, or change them on the Governance screen');
  const r = TextSchema.safeParse(raw);
  if (!r.success) throw badRequest(`the scope tree does not read: ${r.error.issues.map((i) => `${i.path.join('.') || 'text'}: ${i.message}`).join('; ')}`);
  const t = r.data;
  if (t.source === 'catalog' && !t.catalog) throw badRequest('source: catalog needs catalog: { connector: workspace/connector }');
  if (t.source === 'hub' && t.catalog) throw badRequest('catalog: is for source: catalog; a tree kept in the hub names no connector');
  const access = { ...(t.access ? { access: t.access } : {}), ...(t.homes?.length ? { homes: t.homes } : {}) };
  const setting: ScopeSetting = t.source === 'catalog' ? { source: 'catalog', catalog: t.catalog!, profile: t.profile, ...access } : { source: 'hub', profile: t.profile, ...access };
  const scopes = (t.scopes ?? []).map((x): Scope => {
    const stated = Object.entries(x.profile).flatMap(([k, v]) => (typeof v === 'string' && v.trim() ? [[k, v.trim()] as const] : []));
    const stranger = stated.find(([k]) => !t.profile.includes(k));
    // A catalog's copy is read again when the fields change, so only a tree kept here must hold to them.
    if (stranger && t.source === 'hub') throw badRequest(`scope ${x.id} states profile field ${stranger[0]}, which the estate does not name; add it to profile: (${t.profile.join(', ') || 'none'})`);
    return { id: x.id, name: x.name, kind: x.kind, ...(x.parent ? { parent: x.parent } : {}), ...(x.steward ? { steward: x.steward } : {}), facets: x.facets, ...(x.url ? { url: x.url } : {}), profile: Object.fromEntries(stated.sort(([a], [b]) => a.localeCompare(b))), topics: sortedTopics(x.topics), ...(x.rules_from !== undefined ? { rulesFrom: x.rules_from } : {}), ...(x.home !== undefined ? { home: x.home } : {}), ...(x.groups.length ? { groups: [...new Set(x.groups)].sort() } : {}), ...(x.serves.length ? { serves: [...new Set(x.serves)].sort() } : {}) };
  });
  const named = Object.entries(t.workspaces ?? {});
  const part = (k: 'program' | 'level' | 'work'): Map<string, string> => new Map(named.flatMap(([slug, v]) => (typeof v !== 'string' && v[k] !== undefined ? [[slug, v[k]!] as const] : [])));
  return {
    setting,
    scopes,
    workspaces: new Map(named.flatMap(([slug, v]) => (typeof v === 'string' ? [[slug, v] as const] : v.owner ? [[slug, v.owner] as const] : []))),
    programs: part('program'),
    levels: part('level'),
    work: new Map([...part('work')].map(([slug, k]) => [slug, k.toUpperCase()])),
  };
}

/** Refuses governance that does not hold together on the tree: a topic handed to a scope that is not there, or rules_from that is not there, is the scope itself, or loops back. */
export function checkGovernance(s: Scope, byId: ReadonlyMap<string, Scope>): void {
  for (const [topic, g] of Object.entries(s.topics)) if (g.owner !== undefined && !byId.has(g.owner)) throw badRequest(`scope ${s.id} hands topic ${topic} to scope ${g.owner}, which is not in the tree; name a scope, or workspace: <slug>`);
  if (s.rulesFrom === undefined) return;
  if (!byId.has(s.rulesFrom)) throw badRequest(`scope ${s.id} takes house lines from ${s.rulesFrom}, which is not in the tree`);
  if (s.rulesFrom === s.id) throw badRequest(`scope ${s.id} takes house lines from itself; leave rules_from out to take them from its parent`);
  // A scope builds after its parent and the scope it takes house lines from, so neither may lead back to it.
  const seen = new Set<string>();
  const walk = (id: string): void => {
    if (id === s.id) throw badRequest(`scope ${s.id} takes house lines from ${s.rulesFrom}, which takes them, through its parents or its own rules_from, from ${s.id}; that loop cannot build`);
    if (seen.has(id)) return;
    seen.add(id);
    const at = byId.get(id);
    if (at?.parent !== undefined) walk(at.parent);
    if (at?.rulesFrom !== undefined) walk(at.rulesFrom);
  };
  walk(s.rulesFrom);
}

/** Refuses a tree an author keeps that does not hold together: an id twice, a parent that is not there, or a loop. */
export function checkTree(scopes: readonly Scope[]): void {
  const byId = new Map<string, Scope>();
  for (const s of scopes) {
    if (byId.has(s.id)) throw badRequest(`scope ${s.id} is in the tree twice`);
    if (s.id === ESTATE) throw badRequest(`the scope id ${ESTATE} names the whole estate (standard/${ESTATE}); give the scope another id`);
    byId.set(s.id, s);
  }
  for (const s of scopes) {
    if (s.parent !== undefined && !byId.has(s.parent)) throw badRequest(`scope ${s.id} names parent ${s.parent}, which is not in the tree`);
    checkGovernance(s, byId);
    const path = new Set<string>();
    for (let at: Scope | undefined = s; at; at = at.parent ? byId.get(at.parent) : undefined) {
      if (path.has(at.id)) throw badRequest(`scope ${s.id} is its own ancestor; a scope has one parent above it, never below`);
      path.add(at.id);
    }
  }
}
