/**
 * Which of an edition's facts one reader is shown. An edition is one for
 * everyone its scope reports to (VAN-3031), wider than the spaces its
 * work sits in, but a restricted space keeps what it holds from everyone
 * outside it (VAN-2015): a fact about such a thing shows only to a reader
 * who may open the thing, and never leaves the hub. It is judged on every
 * read, so an edition published before a space was restricted keeps its
 * secret too.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { RESTRICTED } from '../authz.ts';
import { linksFor } from '../text/links.ts';
import type { Fact } from './facts.ts';

/** The item or the record a fact is about, from where its proof is read. */
const keyOf = (f: Fact): string => f.address.split('#')[0]!;

/** The keys among these that a restricted space holds. */
async function restricted(ctx: AppContext, orgId: string, keys: readonly string[]): Promise<Set<string>> {
  if (!keys.length) return new Set();
  const rows = await ctx.db.query<{ key: string }>(
    `select k.key from item_keys k join item_rows i on i.id = k.item_id join workspaces w on w.id = i.workspace_id
      where k.org_id = $1 and k.key = any($2::text[]) and w.level = $3
     union
     select g.prefix || '-' || lpad(d.number::text, 4, '0') from decisions d join decision_registries g on g.id = d.registry_id join workspaces w on w.id = g.workspace_id
      where d.org_id = $1 and g.prefix || '-' || lpad(d.number::text, 4, '0') = any($2::text[]) and w.level = $3`,
    [orgId, keys, RESTRICTED],
  );
  return new Set(rows.map((r) => r.key));
}

/** The facts this reader is shown. */
export async function factsFor(ctx: AppContext, p: Principal, facts: readonly Fact[]): Promise<Fact[]> {
  const kept = await restricted(ctx, p.orgId, facts.map(keyOf));
  if (!kept.size) return [...facts];
  const open = await linksFor(ctx, p, kept);
  return facts.filter((f) => !kept.has(keyOf(f)) || open.has(keyOf(f)));
}

/** The facts anyone may be told: what goes out with an edition, where the hub judges no reader. */
export async function factsForAll(ctx: AppContext, orgId: string, facts: readonly Fact[]): Promise<Fact[]> {
  const kept = await restricted(ctx, orgId, facts.map(keyOf));
  return facts.filter((f) => !kept.has(keyOf(f)));
}
