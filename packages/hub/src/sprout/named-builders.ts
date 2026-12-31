/**
 * Builders by name (ORC-0080): the estate's shed declares each in its
 * department's or its team's entry, with the agent template it runs on.
 * What it reads (stack.ts) and the tools it holds follow from that entry,
 * so neither is listed again here.
 *
 * The builder of an item is the one a person named, else the nearest
 * default: its area's, its space's, its department's, then the
 * organization's, which is the agent template the hub runs an item on
 * where no builder is declared for it. A space or an area names its
 * default, and the others a start there may pick, in its settings
 * (`builder` and `builders`), as its owner writes them in the header of
 * its instructions.
 */
import type { AppContext } from '../context.ts';
import type { WorkspaceRow } from '../authz.ts';
import type { Db } from '../db/db.ts';
import { scopeRows } from '../scopes/repo.ts';
import { handed, personHanded, shedEntries, type ShedEntry } from '../toolshed/handed.ts';
import { unitNames } from '../toolshed/words.ts';
import { workspaceById } from '../workspace-by-id.ts';
import { handedWho, type Who } from './stack-who.ts';

/** A builder's name: lowercase words joined by hyphens. */
export const BUILDER_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** A builder as the shed declares it, with the entry it is in. */
export interface Builder {
  readonly name: string;
  readonly template: string;
  readonly entry: string;
}

/** The builders of a space: the one a start takes with no pick, whose default that is, and each it may pick. */
export interface BuildersHere {
  readonly default?: Builder;
  /** Whose default it is, as a person reads it. */
  readonly from?: string;
  readonly allowed: readonly Builder[];
}

/** What a space or an area names in its settings. */
export interface NamedBuilders {
  readonly builder?: string;
  readonly builders: readonly string[];
}

export function namedBuilders(settings: Readonly<Record<string, unknown>>): NamedBuilders {
  const one = settings['builder'];
  const more = settings['builders'];
  return { ...(typeof one === 'string' && one ? { builder: one } : {}), builders: Array.isArray(more) ? more.filter((x): x is string => typeof x === 'string') : [] };
}

/** Every builder of an outline, by name. */
const byName = (entries: readonly ShedEntry[]): Map<string, Builder> => new Map(entries.flatMap((e) => e.builders.map((b) => [b.name, { name: b.name, template: b.template, entry: e.name }] as const)));

/** Every builder the estate's shed declares, by name. */
export const declaredBuilders = async (ctx: Pick<AppContext, 'config' | 'fetch' | 'log' | 'db'>, orgId: string): Promise<Builder[]> => [...byName(await shedEntries(ctx, orgId)).values()].sort((a, b) => a.name.localeCompare(b.name));

/**
 * The first builder of the department a space belongs to: the entry of the
 * nearest unit above the space that the shed has one for, or the nearest
 * entry over that one that declares a builder. The shed says what sits
 * under what, so once an entry is found the org chart is followed no
 * further.
 */
async function departments(db: Db, ws: WorkspaceRow, entries: readonly ShedEntry[]): Promise<Builder | undefined> {
  const scopes = await scopeRows(db, ws.org_id);
  const tree = new Map(scopes.map((s) => [s.id, s]));
  const units = unitNames(scopes);
  const seen = new Set<string>();
  for (let at = ws.scope ? tree.get(ws.scope) : undefined; at && !seen.has(at.id); at = at.parent ? tree.get(at.parent) : undefined) {
    seen.add(at.id);
    const entry = entries.find((e) => e.unit === units.get(at!.id));
    if (!entry) continue;
    for (const name of [entry.name, ...[...entry.above].reverse()]) {
      const has = entries.find((e) => e.name === name);
      const b = has?.builders[0];
      if (b) return { name: b.name, template: b.template, entry: name };
    }
    return undefined;
  }
  return undefined;
}

/** The builders a start in this space or area may take. A name its owner wrote that the shed no longer declares is passed over. */
export async function buildersHere(ctx: AppContext, orgId: string, workspaceId: string): Promise<BuildersHere> {
  return buildersIn(ctx.db, workspaceId, await shedEntries(ctx, orgId));
}

/** The same, from the entries of the shed its caller read. */
export async function buildersIn(db: Db, workspaceId: string, entries: readonly ShedEntry[]): Promise<BuildersHere> {
  const all = byName(entries);
  const ws = all.size ? await workspaceById(db, workspaceId) : undefined;
  if (!ws) return { allowed: [] };
  const space = ws.area_of ? await workspaceById(db, ws.area_of) : undefined;
  const near = [ws, ...(space ? [space] : [])].map((w) => ({ w, named: namedBuilders(w.settings) }));
  const own = near.flatMap(({ w, named }) => (named.builder && all.has(named.builder) ? [{ b: all.get(named.builder)!, from: w.slug }] : []));
  const theirs = await departments(db, space ?? ws, entries);
  const first = own[0] ?? (theirs ? { b: theirs, from: theirs.entry } : undefined);
  const allowed = [...(first ? [first.b] : []), ...own.map((x) => x.b), ...near.flatMap(({ named }) => named.builders.flatMap((n) => all.get(n) ?? [])), ...(theirs ? [theirs] : [])];
  return { ...(first ? { default: first.b, from: first.from } : {}), allowed: [...new Map(allowed.map((b) => [b.name, b])).values()] };
}

/** Who work in a person's own space reads as where no builder is named for it: the layers and the persona its person is handed, and none of their own words. Undefined for a team's space, whose owner's own layers are no part of its work. */
export async function ownWho(ctx: AppContext, orgId: string, workspaceId: string): Promise<Who | undefined> {
  const ws = await workspaceById(ctx.db, workspaceId);
  return ws?.owner_user_id && ws.kind !== 'team' ? handedWho(ctx, orgId, await personHanded(ctx, orgId, ws.owner_user_id)) : undefined;
}

/**
 * Who a job reads as: nobody, so none of a person's own words. In a team's
 * space it reads what the space's default builder reads; in a person's
 * own, the layers its person is handed.
 */
export async function jobWho(ctx: AppContext, orgId: string, workspaceId: string): Promise<Who> {
  const own = await ownWho(ctx, orgId, workspaceId);
  if (own) return own;
  const at = (await buildersHere(ctx, orgId, workspaceId)).default;
  return handedWho(ctx, orgId, (at && (await handed(ctx, orgId, { builder: at.name }))) ?? { entries: [], layers: [] });
}
