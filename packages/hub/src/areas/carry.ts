/**
 * The hub carries a thing into an area of its space for a one-time act: a
 * twin space folded in, or a narrowed thing retired (VAN-2033 points 9 and
 * 10). A document keeps its id, versions, links, and its folder's path; a
 * registry keeps its prefix, so every citation still resolves. The act that
 * calls these has already decided the move: they check no role, and the
 * area's steward rule does not apply on the way in.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Surface } from '../audit.ts';
import type { WorkspaceRow } from '../authz.ts';
import { audit } from '../audit.ts';
import { randomId } from '../crypto.ts';
import { documentById } from '../documents/repo.ts';
import { folderIn, folderPaths, foldersOf } from '../documents/folders.ts';
import { moveDocument } from '../documents/move.ts';
import { rebuildStandards } from '../standards/publish.ts';

/** Who the hub carries things for: the person whose act it is, kept in each audit line. */
export interface Carrier {
  readonly orgId: string;
  readonly userId: string;
  readonly who: string;
  readonly surface: Surface;
  /** What the act was, kept with each move: `folded from shop-vault`. */
  readonly why: string;
}

/** Moves a document into an area, filed under the same folder path it had. */
export async function carryDocument(ctx: AppContext, by: Carrier, documentId: string, area: WorkspaceRow): Promise<void> {
  const doc = (await documentById(ctx.db, documentId))!;
  const path = doc.folder_id ? (folderPaths(await foldersOf(ctx.db, doc.workspace_id)).get(doc.folder_id) ?? []) : [];
  await moveDocument(ctx, { ...by, inSession: true, carried: true }, doc, { workspace: area });
  if (!path.length) return;
  await ctx.db.transaction(async (tx) => {
    let at: string | null = null;
    for (const name of path) at = await folderIn(tx, ctx.log, by, area.id, at, name);
    await tx.query('update documents set folder_id = $2 where id = $1', [doc.id, at]);
  });
}

/** Moves a registry, with every record in it, into an area. */
export async function carryRegistry(ctx: AppContext, by: Carrier, registryId: string, area: WorkspaceRow): Promise<void> {
  await ctx.db.transaction(async (tx) => {
    const [row] = await tx.query<{ prefix: string; workspace_id: string }>('update decision_registries r set workspace_id = $2 from decision_registries o where r.id = $1 and o.id = r.id returning o.prefix, o.workspace_id', [registryId, area.id]);
    await audit(tx, ctx.log, { orgId: by.orgId, who: by.who, what: 'registry.move', surface: by.surface, target: `workspace:${area.id}`, details: { registryId, prefix: row!.prefix, from: row!.workspace_id, to: area.id, why: by.why } });
    await rebuildStandards(ctx, tx, by.orgId, by.who);
  });
}

/** Clears for an area everyone a workspace's grants name, at the role each holds there, never lowering one the area gives already. */
export async function clearLike(tx: Db, from: string, area: Pick<WorkspaceRow, 'id' | 'org_id'>): Promise<void> {
  const grants = await tx.query<{ role: string; subject_kind: string; subject_id: string }>('select role, subject_kind, subject_id from grants where workspace_id = $1', [from]);
  for (const g of grants) {
    await tx.query(
      "insert into grants (id, org_id, workspace_id, role, subject_kind, subject_id) values ($1, $2, $3, $4, $5, $6) on conflict (workspace_id, subject_kind, subject_id) do update set role = case when grants.role = 'author' then grants.role else excluded.role end, origin = 'hand', via = null",
      [randomId(), area.org_id, area.id, g.role, g.subject_kind, g.subject_id],
    );
  }
}
