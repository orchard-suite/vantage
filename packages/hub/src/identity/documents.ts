/**
 * A document by the address a reader named (VAN-3045): the one at that
 * slug now, or the one that left it, wherever it is now, at the role
 * asked there. A document that was deleted says so; a slug no document
 * ever had is not found, and so is one restricted away from the reader
 * (VAN-2012).
 */
import { asReadThrough, workspaceForDocument } from '../bundles/door.ts';
import type { Db } from '../db/db.ts';
import type { Principal, Role } from '../auth/principal.ts';
import { requireWorkspace, type AccessibleWorkspace } from '../authz.ts';
import { notFound } from '../http.ts';
import { documentBySlug, type DocumentRow } from '../documents/repo.ts';
import { goneAnswer } from './reach.ts';
import { thingAt, addressOf } from './things.ts';
import { documentHidden } from '../access/narrowing.ts';

export async function documentFollowing(db: Db, p: Principal, workspace: AccessibleWorkspace, slug: string, role: Role): Promise<{ readonly workspace: AccessibleWorkspace; readonly document: DocumentRow }> {
  // A document restricted away from the reader answers exactly as one that never was (VAN-2012).
  const here = await documentBySlug(db, workspace.id, slug);
  // What stayed in an archived mirror is a list that joined another, and its space says where that is (VAN-3209).
  if (here && workspace.disabled_at) await requireWorkspace(db, p, workspace.slug, role);
  if (here) {
    if (await documentHidden(db, p, here.id)) throw notFound(`document ${workspace.slug}/${slug}`);
    return { workspace, document: await asReadThrough(db, workspace, here) };
  }
  const at = await thingAt(db, p.orgId, ['document'], workspace.id, slug);
  if (!at) throw notFound(`document ${workspace.slug}/${slug}`);
  if (at.thing.deleted_at) throw await goneAnswer(db, at.thing, `${workspace.slug}/${slug}`);
  const [ws, doc] = ((await addressOf(db, p.orgId, at.thing)) ?? '').split('/');
  if (!ws || !doc) throw notFound(`document ${workspace.slug}/${slug}`);
  const there = ws === workspace.slug ? workspace : await workspaceForDocument(db, p, ws, role);
  const document = await documentBySlug(db, there.id, doc);
  if (!document || (await documentHidden(db, p, document.id))) throw notFound(`document ${workspace.slug}/${slug}`);
  return { workspace: there, document: await asReadThrough(db, there, document) };
}
