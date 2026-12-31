/**
 * Which of the things a line names its reader may open (VAN-3221): by the
 * same rules as a read of each, so the graph never says what a reader
 * could not have read, and a quote is never a way to ask what a hidden
 * page says.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { accessibleWorkspaces } from '../authz.ts';
import { documentHidden, readerNarrowing } from '../access/narrowing.ts';
import { reachOf, visibleWhere } from '../tracking/access.ts';
import { thingsById, type Thing } from '../identity/things.ts';

/** The document a part sits in: a section's home is its page or its view, and theirs is the document. */
export function documentOf(t: Thing, things: ReadonlyMap<string, Thing>): string {
  if (t.kind === 'document') return t.id;
  return t.kind === 'section' ? (things.get(t.home_id)?.home_id ?? '') : t.home_id;
}

/** The things of these ids, and the pages and views the sections among them sit in. */
export async function thingsWithHomes(ctx: Pick<AppContext, 'db'>, orgId: string, ids: readonly string[]): Promise<Map<string, Thing>> {
  const out = new Map((await thingsById(ctx.db, orgId, ids)).map((t) => [t.id, t]));
  const homes = [...out.values()].filter((t) => t.kind === 'section' && !out.has(t.home_id)).map((t) => t.home_id);
  for (const t of await thingsById(ctx.db, orgId, homes)) out.set(t.id, t);
  return out;
}

/** The things among these the reader may open, whole. */
export async function openTo(ctx: AppContext, p: Principal, things: ReadonlyMap<string, Thing>): Promise<Set<string>> {
  const spaces = new Set((await accessibleWorkspaces(ctx.db, p)).map((w) => w.id));
  const out = new Set<string>();
  const items = [...things.values()].filter((t) => t.kind === 'item').map((t) => t.id);
  if (items.length) {
    const seen = visibleWhere(await reachOf(ctx, p), 2);
    for (const r of await ctx.db.query<{ id: string }>(`select i.id from items i where i.id = any($1::text[]) and ${seen.sql}`, [items, ...seen.params])) out.add(r.id);
  }
  const shut = new Map<string, Promise<(t: Thing) => boolean>>();
  for (const t of things.values()) {
    if (t.kind === 'item' || t.workspace_id === null || !spaces.has(t.workspace_id)) continue;
    if (t.kind === 'record') {
      out.add(t.id);
      continue;
    }
    const doc = documentOf(t, things);
    const kept = await (shut.get(doc) ?? shut.set(doc, keptFrom(ctx, p, doc, t.workspace_id, things)).get(doc)!);
    if (!kept(t)) out.add(t.id);
  }
  return out;
}

/** Whether a part of a document is kept from the reader. A page or a document with a piece kept from them is kept whole: its words would say the piece. */
async function keptFrom(ctx: AppContext, p: Principal, documentId: string, workspaceId: string, things: ReadonlyMap<string, Thing>): Promise<(t: Thing) => boolean> {
  if (await documentHidden(ctx.db, p, documentId)) return () => true;
  const n = await readerNarrowing(ctx.db, p, { id: documentId, workspace_id: workspaceId });
  if (!n) return () => false;
  const page = (path: string): boolean => n.pages.has(path) || (n.sections.get(path)?.size ?? 0) > 0 || (n.withheld.get(path)?.size ?? 0) > 0;
  return (t) => {
    if (t.kind === 'document') return true;
    if (t.kind === 'page') return page(t.name);
    if (t.kind === 'view') return t.path !== null && page(t.path);
    if (t.kind !== 'section') return false;
    const home = things.get(t.home_id);
    const path = home?.kind === 'page' ? home.name : (home?.path ?? undefined);
    return path !== undefined && (n.pages.has(path) || n.sections.get(path)?.has(t.name) === true || n.withheld.get(path)?.has(t.name) === true);
  };
}
