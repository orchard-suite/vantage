/**
 * Whom a record's position binds, in words, before it binds (VAN-3092):
 * "binds all of acme, by the platform domain" for a domain line, or
 * "binds payments and every scope below it" for a house line, with the
 * scopes that take house lines from it. The record page and its outline
 * say it while the record is proposed.
 */
import type { Db } from '../db/db.ts';
import type { Position } from '../decisions/types.ts';
import { listScopes, type Scope } from '../scopes/repo.ts';
import { scopeSetting } from '../scopes/setting.ts';
import { lineHomes, type Holder } from '../scopes/topics.ts';

const nameOf = (id: string, byId: ReadonlyMap<string, Scope>): string => (id === '' ? 'the whole estate' : (byId.get(id)?.name ?? id));

/** The reach of one position, written by a workspace that sits where `w` says. */
export function reachText(x: Pick<Position, 'topic' | 'reach'>, w: Holder, tree: readonly Scope[]): string {
  const byId = new Map(tree.map((s) => [s.id, s]));
  const own = w.scope !== null && byId.has(w.scope) ? w.scope : '';
  const { homes, own: stays } = lineHomes(x.topic, { slug: w.slug, scope: own === '' ? null : own }, tree);
  const parts = homes.map((h) => `binds all of ${nameOf(h.scope, byId)}, by the ${h.topic} domain`);
  if (stays) {
    const takers = tree.filter((s) => s.rulesFrom === own).map((s) => s.name);
    const below = own === '' ? 'the whole estate' : x.reach.below ? `${nameOf(own, byId)} and every scope below it` : `${nameOf(own, byId)} only`;
    parts.push(`binds ${below}${takers.length && x.reach.below ? `, and ${takers.join(', ')}, which take${takers.length === 1 ? 's' : ''} house lines from it` : ''}${own === '' ? '' : ', as a house line'}${x.topic !== undefined ? ` (it names topic ${x.topic}, which this workspace holds nowhere)` : ''}`);
  }
  if (x.reach.facets.length) parts.push(`and every scope with facet ${x.reach.facets.join(' or ')}`);
  return parts.join('; ');
}

/** The reach of each record's position, by record id, for records that sit in these workspaces. */
export async function reachesOf(db: Db, orgId: string, rows: readonly { readonly id: string; readonly workspace_id: string; readonly position: Position | null }[]): Promise<Map<string, string>> {
  const want = rows.filter((r) => r.position);
  if (!want.length) return new Map();
  const tree = await listScopes(db, orgId, (await scopeSetting(db, orgId)).source);
  const spaces = new Map((await db.query<{ id: string; slug: string; scope: string | null }>('select id, slug, scope from workspaces where id = any($1::text[])', [[...new Set(want.map((r) => r.workspace_id))]])).map((w) => [w.id, w]));
  return new Map(want.flatMap((r) => {
    const w = spaces.get(r.workspace_id);
    return w ? [[r.id, reachText(r.position!, { slug: w.slug, scope: w.scope }, tree)] as const] : [];
  }));
}
