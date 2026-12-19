/**
 * A scope's profile as it reads (VAN-3017): each field the estate names,
 * from the scope itself or, when it leaves one empty, from its nearest
 * ancestor that states it, marked with that scope. A description is the
 * scope's own and never inherited: it says what this scope is. One scope's own text
 * at `scopes/<id>` opens with its place in the tree, then a section per
 * field. It is read-only: a field changes in the tree or in the catalog.
 */
import { stringify } from 'yaml';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError, badRequest } from '../http.ts';
import { sha256 } from '../crypto.ts';
import { lineage, sortedTopics, type Scope } from './repo.ts';
import { topicsLine } from './topics.ts';
import { scopesState } from './text.ts';
import { scopeNow } from './now.ts';

export interface ProfileField {
  readonly field: string;
  readonly value: string;
  /** The ancestor it is inherited from; absent when the scope states it. */
  readonly from?: string;
}

/** The field that says what one scope is; it describes no scope below it. */
export const OWN_ONLY = 'description';

/** Each field that has a value at the scope or above, nearest first; the description only at the scope itself. */
export function resolveProfile(up: readonly Scope[], fields: readonly string[]): ProfileField[] {
  const me = up[0]?.id;
  return fields.flatMap((field) => {
    const at = (field === OWN_ONLY ? up.slice(0, 1) : up).find((s) => s.profile[field] !== undefined);
    return at ? [{ field, value: at.profile[field]!, ...(at.id !== me ? { from: at.id } : {}) }] : [];
  });
}

/** A field's name as a heading: north_star reads North star. */
export const fieldTitle = (f: string): string => `${f.charAt(0).toUpperCase()}${f.slice(1).replace(/_/g, ' ')}`;

export interface ScopeView {
  readonly scope: Scope;
  /** The scopes above it, nearest first. */
  readonly above: readonly Scope[];
  readonly profile: readonly ProfileField[];
  /** The fields the estate names. */
  readonly fields: readonly string[];
  /** The workspaces the reader may see that name it. */
  readonly workspaces: readonly string[];
  /** The workspaces the reader may see that serve it as their program. */
  readonly serving: readonly string[];
  /** Workspace slug to its work kind, for those it names and those that serve it (VAN-2015). */
  readonly work: ReadonlyMap<string, string>;
}

export async function scopeView(ctx: AppContext, p: Principal, asked: string): Promise<ScopeView> {
  const id = await scopeNow(ctx.db, p.orgId, asked);
  const state = await scopesState(ctx, p);
  if (!state.scopes.some((s) => s.id === id)) throw new HttpError(404, `no scope ${id}; vantage_outline scopes lists them`);
  const up = await lineage(ctx.db, p.orgId, id);
  return { scope: up[0]!, above: up.slice(1), profile: resolveProfile(up, state.setting.profile), fields: state.setting.profile, workspaces: [...state.workspaces].filter(([, s]) => s === id).map(([slug]) => slug), serving: [...state.programs].filter(([, s]) => s === id).map(([slug]) => slug), work: state.work };
}

/** The work kind of each workspace that names the scope or serves it, so a program answers where its work goes. */
const workOf = (v: ScopeView): [string, string][] => [...new Set([...v.workspaces, ...v.serving])].flatMap((slug) => (v.work.has(slug) ? [[slug, v.work.get(slug)!] as [string, string]] : []));

export function scopeText(v: ScopeView): string {
  const s = v.scope;
  const header = {
    scope: s.id,
    name: s.name,
    kind: s.kind,
    ...(v.above.length ? { above: v.above.map((x) => x.id) } : {}),
    ...(s.steward ? { steward: s.steward } : {}),
    ...(s.facets.length ? { facets: [...s.facets] } : {}),
    ...(Object.keys(s.topics).length ? { topics: sortedTopics(s.topics) } : {}),
    ...(v.workspaces.length ? { workspaces: [...v.workspaces] } : {}),
    ...(v.serving.length ? { served_by: [...v.serving] } : {}),
    ...(workOf(v).length ? { work: Object.fromEntries(workOf(v)) } : {}),
    ...(s.groups?.length ? { groups: [...s.groups] } : {}),
    ...(s.url ? { url: s.url } : {}),
    ...(s.home !== undefined ? { home: s.home, front: `/scopes/${s.id}` } : {}),
    standard: `standard/${s.id}`,
  };
  const body = v.profile.flatMap((f) => ['', `## ${fieldTitle(f.field)}`, '', f.value, ...(f.from ? ['', `Inherited from ${f.from}.`] : [])]);
  if (!body.length) body.push('', `No profile field (${v.fields.join(', ') || 'none named'}) is stated here or above.`);
  return `---\n${stringify(header, { lineWidth: 0 })}---\n${body.join('\n')}\n`;
}

export async function scopeThing(ctx: AppContext, p: Principal, id: string): Promise<{ address: string; version: string; text: string }> {
  const text = scopeText(await scopeView(ctx, p, id));
  return { address: `scopes/${id}`, version: (await sha256(text)).slice(0, 16), text };
}

export async function scopeOutline(ctx: AppContext, p: Principal, id: string): Promise<string[]> {
  const v = await scopeView(ctx, p, id);
  const text = scopeText(v);
  const out = [`scopes/${id}: ${v.scope.name} (${v.scope.kind})${v.above.length ? ` < ${v.above.map((x) => x.id).join(' < ')}` : ''}  ${text.length.toLocaleString('en-US')} chars`];
  out.push(`  profile: ${profileLine(v.profile) || 'nothing stated here or above'}`);
  if (Object.keys(v.scope.topics).length) out.push(`  hands out topics: ${topicsLine(v.scope)}`);
  if (v.workspaces.length) out.push(`  workspaces: ${v.workspaces.join(', ')}`);
  if (v.serving.length) out.push(`  served by: ${v.serving.map((slug) => (v.work.has(slug) ? `${slug} (work ${v.work.get(slug)})` : slug)).join(', ')}`);
  out.push(`parts: ${v.profile.map((f) => `scopes/${id}#${f.field.replace(/_/g, '-')}`).join(', ') || 'none'}; the standard that binds it: standard/${id}`);
  return out;
}

/** The profile as names and sizes, with where each inherited field comes from. */
export function profileLine(profile: readonly ProfileField[]): string {
  return profile.map((f) => `${f.field} (${f.from ? `from ${f.from}` : 'own'}, ${f.value.length} chars)`).join(', ');
}

export function refuseScopeWrite(address: string): never {
  throw badRequest(`${address} is read-only: change the scope in the tree at scopes, or in the catalog when the tree comes from there (guide#scopes-and-owners)`);
}
