/**
 * A change to the scope tree's text. Where the tree comes from and the
 * tree an author keeps are an admin's to change; a workspace's scope is
 * its owner's. A tree read from the catalog is the catalog's: an edit to
 * it is refused, and the catalog connector fills it again on its next run
 * or when the setting first names it.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { audit, type Surface } from '../audit.ts';
import { whoOf } from '../decisions/write.ts';
import { isWorkspaceOwner, requireWorkspace } from '../authz.ts';
import { badRequest, forbidden } from '../http.ts';
import { workspaceAt } from '../text/workspace-at.ts';
import { fillFromCatalog } from './catalog.ts';
import { mayTake } from './level.ts';
import { adoptScopes, listScopes, replaceScopes, setWorkspaceLevel, setWorkspaceProgram, setWorkspaceScope, setWorkspaceWorkKind, type Scope } from './repo.ts';
import { syncAccess } from './access.ts';
import { answerText, changeGovernance, governanceChanges } from './governance-write.ts';
import { kindAmong, kindsIn } from '../tracking/kinds.ts';
import { setScopeSetting } from './setting.ts';
import { checkTree, parseScopesText, scopesState, scopesText, scopesVersion, SCOPES } from './text.ts';
import { rebuildNow } from '../standards/publish.ts';
import { builtText } from '../standards/write.ts';
import { unplaced } from '../areas/area.ts';
import { can } from '../roles.ts';

export interface ScopesWrite {
  readonly status: 'saved' | 'unchanged';
  readonly version: string;
  readonly message: string;
}

/** The chart alone: topics and rules_from are governance, compared on their own (VAN-3091). */
const sameTree = (a: readonly Scope[], b: readonly Scope[]): boolean => {
  const key = (xs: readonly Scope[]): string => JSON.stringify([...xs].sort((x, y) => x.id.localeCompare(y.id)).map((s) => [s.id, s.name, s.kind, s.parent ?? null, s.steward ?? null, [...s.facets], s.url ?? null, Object.entries(s.profile).sort(([a], [b]) => a.localeCompare(b)), [...(s.groups ?? [])].sort(), [...(s.serves ?? [])].sort()]));
  return key(a) === key(b);
};

function requireAdmin(p: Principal, what: string): void {
  if (!can(p, 'organization', 'act')) throw forbidden(`only whoever acts in the Organization room changes ${what}`);
}

export async function writeScopes(ctx: AppContext, p: Principal, text: string, surface: Surface): Promise<ScopesWrite> {
  const next = parseScopesText(text);
  const now = await scopesState(ctx, p);
  const said: string[] = [];
  const { profile: wasFields, access: wasAccess, homes: wasHomes, ...wasSource } = now.setting;
  const { profile: fields, access, homes, ...source } = next.setting;
  const homesMoved = JSON.stringify(wasHomes ?? []) !== JSON.stringify(homes ?? []);
  const sourceMoved = JSON.stringify(wasSource) !== JSON.stringify(source);
  const profileMoved = JSON.stringify(wasFields) !== JSON.stringify(fields);
  const accessMoved = JSON.stringify(wasAccess ?? null) !== JSON.stringify(access ?? null);
  if (sourceMoved) requireAdmin(p, 'where the scope tree comes from');
  if (profileMoved) requireAdmin(p, 'the profile fields a scope carries');
  if (accessMoved) requireAdmin(p, 'who reads a space from the tree');
  if (homesMoved) requireAdmin(p, 'the kinds of scope that get a home');
  if (sourceMoved || profileMoved || accessMoved || homesMoved) await setScopeSetting(ctx.db, p.orgId, next.setting);
  if (homesMoved) said.push(`homes for: ${homes?.join(', ') || 'no kind'}`);
  if (profileMoved) said.push(`profile fields: ${fields.join(', ') || 'none'}`);
  if (accessMoved) said.push(access ? `access from the tree: viewers ${access.viewers.join(', ') || 'none'}` : 'access from the tree is off; only grants set by hand stay');
  if (next.setting.source === 'catalog') {
    // Moving to the catalog replaces the tree with the catalog's; staying there, the copy is not the author's to change.
    if (!sourceMoved && !sameTree(now.scopes, next.scopes)) throw forbidden(`the scope tree comes from the catalog (${next.setting.catalog.connector}); the hub refuses edits to its copy. Change it in the catalog, or set source: hub to keep it here`);
    if (sourceMoved || profileMoved) {
      // The copy is read again, so new profile fields come in with it.
      const filled = await fillFromCatalog(ctx, p.orgId);
      if (sourceMoved) said.push(filled ? `the tree now comes from ${next.setting.catalog.connector}: ${filled.scopes} scopes` : `the tree now comes from ${next.setting.catalog.connector}, which is not there yet; it fills when that connector is made and runs`);
      else if (filled) said.push(`read again from ${next.setting.catalog.connector}: ${filled.scopes} scopes`);
    }
  } else {
    if (sourceMoved) {
      await adoptScopes(ctx.db, p.orgId, 'hub');
      said.push('the tree is kept in the hub now, starting from the catalog copy');
    }
    const held = sourceMoved ? await listScopes(ctx.db, p.orgId, 'hub') : now.scopes;
    if (!sameTree(held, next.scopes)) {
      requireAdmin(p, 'the scope tree');
      checkTree(next.scopes);
      const c = await replaceScopes(ctx.db, p.orgId, 'hub', next.scopes, ctx.log);
      said.push(`scopes: ${c.added} added, ${c.changed} changed, ${c.removed} removed${c.pending ? `; ${c.pending} steward${c.pending === 1 ? '' : 's'} named before signing in, each a pending person who owns what names them` : ''}`);
    }
  }
  const ids = new Set((await listScopes(ctx.db, p.orgId, next.setting.source)).map((s) => s.id));
  for (const slug of new Set([...now.workspaces.keys(), ...next.workspaces.keys()])) {
    const want = next.workspaces.get(slug) ?? null;
    if ((now.workspaces.get(slug) ?? null) === want) continue;
    const ws = await workspaceAt(ctx, p, slug, 'author');
    if (!isWorkspaceOwner(p, ws)) throw forbidden(`only the owner of ${slug} or an admin sets its scope`);
    unplaced(ws, 'scope');
    if (want !== null && !ids.has(want)) throw badRequest(`space ${slug} names scope ${want}, which is not in the tree`);
    await setWorkspaceScope(ctx.db, p.orgId, ws.id, want);
    said.push(want === null ? `${slug} belongs to the whole estate` : `${slug} belongs to ${want}`);
  }
  for (const slug of new Set([...now.programs.keys(), ...next.programs.keys()])) {
    const want = next.programs.get(slug) ?? null;
    if ((now.programs.get(slug) ?? null) === want) continue;
    const ws = await workspaceAt(ctx, p, slug, 'author');
    if (!isWorkspaceOwner(p, ws)) throw forbidden(`only the owner of ${slug} or an admin sets the program it serves`);
    unplaced(ws, 'program');
    if (want !== null && !ids.has(want)) throw badRequest(`space ${slug} serves program ${want}, which is not in the tree`);
    if (want !== null && want === (next.workspaces.get(slug) ?? null)) throw badRequest(`space ${slug} names ${want} as its owner and its program; a space serves a program it does not belong to, or names it only as its owner`);
    await setWorkspaceProgram(ctx.db, p.orgId, ws.id, want);
    said.push(want === null ? `${slug} serves no program` : `${slug} serves ${want}`);
  }
  for (const slug of new Set([...now.levels.keys(), ...next.levels.keys()])) {
    const want = next.levels.get(slug) ?? null;
    if ((now.levels.get(slug) ?? null) === want) continue;
    const ws = await workspaceAt(ctx, p, slug, 'author');
    if (!isWorkspaceOwner(p, ws)) throw forbidden(`only the owner of ${slug} or an admin sets its level`);
    unplaced(ws, 'level of its own');
    mayTake(ws, want);
    await setWorkspaceLevel(ctx.db, p.orgId, ws.id, want);
    said.push(want === null ? `${slug} is internal, the level a space has when it states none` : `${slug} is ${want}`);
  }
  for (const slug of new Set([...now.work.keys(), ...next.work.keys()])) {
    const want = next.work.get(slug) ?? null;
    if ((now.work.get(slug) ?? null) === want) continue;
    const ws = await workspaceAt(ctx, p, slug, 'author');
    if (!isWorkspaceOwner(p, ws)) throw forbidden(`only the owner of ${slug} or an admin names its work kind`);
    if (want !== null) {
      const kinds = await kindsIn(ctx.db, p.orgId, [ws.id]);
      if (!(await kindAmong(ctx.db, p.orgId, kinds, want, slug))) throw badRequest(`space ${slug} names work kind ${want}, which is not a kind in it (${kinds.map((k) => k.address).join(', ') || 'it has none'}); a work kind is a kind the space defines`);
    }
    await setWorkspaceWorkKind(ctx.db, p.orgId, ws.id, want);
    said.push(want === null ? `${slug} names no work kind` : `${slug} keeps its work in ${want}`);
  }
  // Topics, rules_from, and homes are the hub's for any tree source: what the text says of them is a governance change (VAN-3091); after the workspaces, so a home names a workspace its scope already owns.
  const governed = governanceChanges(await listScopes(ctx.db, p.orgId, next.setting.source), next.scopes);
  if (governed.length) {
    const answer = await changeGovernance(ctx, p, governed, surface);
    if (answer.status !== 'unchanged') said.push(answerText(answer));
  }
  // Who reads each workspace follows the tree, its places, and its levels.
  if (said.length) {
    const synced = await syncAccess(ctx, p.orgId);
    if (synced.added || synced.changed || synced.removed) said.push(`access: ${synced.added} grants added, ${synced.changed} changed, ${synced.removed} taken back, in ${synced.workspaces} spaces`);
  }
  const version = await scopesVersion(scopesText(await scopesState(ctx, p)));
  if (!said.length) return { status: 'unchanged', version, message: `unchanged: ${SCOPES} is still version ${version}` };
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: whoOf(p), what: 'scopes.write', surface, target: SCOPES, details: { changes: said } });
  // The tree is what a line reaches down: every scope's standard follows it.
  const built = await rebuildNow(ctx, p.orgId, whoOf(p));
  if (built.length) said.push(`built ${builtText(built)}`);
  return { status: 'saved', version, message: `saved ${SCOPES} version ${version}: ${said.join('; ')}` };
}

/** Where one workspace sits: its owner scope, the program it serves, its level, and its work kind; null clears one, and a part left out stays. */
export interface Place {
  readonly scope?: string | null | undefined;
  readonly program?: string | null | undefined;
  readonly level?: string | null | undefined;
  readonly workKind?: string | null | undefined;
}

/** Sets where one workspace sits, for the REST route and its Settings: the same rules as its line under workspaces, recorded in its activity. */
export async function setPlaceOf(ctx: AppContext, p: Principal, slug: string, place: Place, surface: Surface): Promise<ScopesWrite> {
  const now = await scopesState(ctx, p);
  const ws = await requireWorkspace(ctx.db, p, slug, 'viewer');
  const put = (m: ReadonlyMap<string, string>, v: string | null | undefined): ReadonlyMap<string, string> => {
    if (v === undefined) return m;
    const next = new Map(m);
    if (v === null) next.delete(slug);
    else next.set(slug, v);
    return next;
  };
  const written = await writeScopes(ctx, p, scopesText({ ...now, workspaces: put(now.workspaces, place.scope), programs: put(now.programs, place.program), levels: put(now.levels, place.level), work: put(now.work, place.workKind) }), surface);
  if (written.status === 'saved') await audit(ctx.db, ctx.log, { orgId: p.orgId, who: whoOf(p), what: 'workspace.place', surface, target: `workspace:${ws.id}`, details: { ...place } });
  return written;
}
