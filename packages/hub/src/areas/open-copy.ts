/**
 * The open copy of a restricted document (VAN-2025): its person, in their
 * own session, makes a copy in their personal space that leaves out every
 * restricted block of its pages. The restricted document stays where it
 * is, whole. Only what its author left outside a block goes down a level,
 * and the act is audited.
 */
import { withoutRestricted } from '@vantage/render';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { audit } from '../audit.ts';
import { requireWorkspaceById, type AccessibleWorkspace } from '../authz.ts';
import { assetKey } from '../documents/assets.ts';
import { incomingFiles } from '../documents/pages.ts';
import { headVersion, type DocumentRow } from '../documents/repo.ts';
import { saveDocument } from '../documents/save.ts';
import { badRequest, forbidden } from '../http.ts';
import { inSession } from './area.ts';

const TEXT = /\.md$/i;

export interface OpenCopy {
  readonly document: DocumentRow;
  readonly workspace: AccessibleWorkspace;
  /** How many restricted blocks' pages were cut. */
  readonly cut: number;
}

export async function openCopy(ctx: AppContext, p: Principal, who: string, area: AccessibleWorkspace, doc: DocumentRow): Promise<OpenCopy> {
  if (area.kind !== 'area' || !area.area_of) throw badRequest(`an open copy is made of a document in a restricted area; ${area.slug} is not one`);
  if (area.owner_user_id !== p.userId || !inSession(p) || p.agent) throw forbidden('only its person makes an open copy of a restricted document, by their own hand, never an agent or a background run');
  const home = await requireWorkspaceById(ctx.db, p, area.area_of, 'author');
  const head = await headVersion(ctx.db, doc);
  if (!head) throw badRequest(`${doc.slug} has no version to copy`);
  const files: Record<string, Uint8Array> = {};
  let cut = 0;
  for (const a of head.attachments) {
    const bytes = await ctx.blob.get(assetKey(head.org_id, a.hash));
    if (!bytes) throw badRequest(`${doc.slug} lost its file ${a.path}; nothing was copied`);
    if (!TEXT.test(a.path)) {
      files[a.path] = bytes;
      continue;
    }
    const text = new TextDecoder().decode(bytes);
    const open = withoutRestricted(text);
    if (open !== text) cut++;
    files[a.path] = new TextEncoder().encode(open);
  }
  const yaml = withoutRestricted(head.yaml);
  if (yaml !== head.yaml) cut++;
  const r = await saveDocument(ctx, { orgId: p.orgId, workspaceId: home.id, name: doc.name, yaml, imports: head.imports, pins: head.pins, files: incomingFiles(ctx, p.orgId, files), message: 'an open copy, without its restricted blocks', authorUserId: p.userId, writer: p, who, surface: p.surface });
  if (r.status === 'conflict') throw badRequest(`${doc.slug} could not be copied`);
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who, what: 'document.open-copy', surface: p.surface, target: `workspace:${area.id}`, details: { document: doc.id, copy: r.document.id, to: home.id, cut } });
  ctx.log.info('area.open-copy', { from: doc.id, to: r.document.id, cut });
  return { document: r.document, workspace: home, cut };
}
