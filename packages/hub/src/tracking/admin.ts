/**
 * What a pipeline and an admin do to tracking: load a kind's file, and
 * erase an item. A kinds file is a plain document a module keeps in its own
 * repository and hands to the hub from its pipeline (VAN-5001); a
 * hard delete is an event that blanks what the earlier events said and keeps
 * their place in the order (VAN-3006).
 */
import { parseDocumentText, slug as slugOf } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { requireWorkspace } from '../authz.ts';
import { requirePlatform } from '../roles.ts';
import { HttpError, badRequest, forbidden } from '../http.ts';
import { saveDocument } from '../documents/save.ts';
import { requireApp } from './apps.ts';
import { findItem } from './access.ts';
import { kindNamed } from './kinds.ts';
import { membersOf, namedBy } from './gate.ts';
import { answered, append, stateById } from './store.ts';
import type { EventData } from './state.ts';
import { blank } from './blank.ts';
import { actorOf, type WriteAnswer } from './write.ts';
import { itemTransaction } from './feed.ts';

/**
 * Saves a kind's file: the document that holds the kind, made or changed.
 * A module loads only its own kinds, into its own workspace. `name` is the
 * kind's slug there, or any name the kind answers to (VAN-3144).
 */
export async function loadKind(ctx: AppContext, p: Principal, name: string, yaml: string, workspace: string | undefined): Promise<{ status: string; line: string }> {
  const parsed = parseDocumentText(yaml, `${name}.vantage.yaml`);
  const kind = parsed.document?.kind;
  if (!kind) throw badRequest('a kinds file is a Vantage document with a kind block');
  let ws: { id: string; slug: string };
  if (p.module) {
    const app = await requireApp(ctx, p);
    if (!app.kinds.some((k) => k.toLowerCase() === name.toLowerCase())) throw forbidden(`app ${app.name} works ${app.kinds.join(', ') || 'no kinds'}, not ${name}`);
    const own = await maybe<{ id: string; slug: string }>(ctx.db, 'select id, slug from workspaces where id = $1', [app.workspace_id]);
    if (!own) throw badRequest(`app ${app.name}'s space is gone`);
    ws = own;
  } else {
    if (!workspace) throw badRequest('name the space the kind lives in');
    ws = await requireWorkspace(ctx.db, p, workspace, 'author');
  }
  const existing = await kindNamed(ctx.db, p.orgId, name, ws.slug);
  if (existing && existing.workspace_id !== ws.id) throw forbidden(`${name} lives in another space`);
  if (existing && !existing.document_id) throw badRequest(`${existing.address} is a list the hub ships; save your kind under another name`);
  const r = await saveDocument(ctx, {
    orgId: p.orgId,
    workspaceId: ws.id,
    documentId: existing?.document_id ?? undefined,
    ...(existing ? {} : { slug: slugOf(name) }),
    yaml,
    message: 'kinds file from a pipeline',
    authorUserId: p.module ? null : p.userId,
    writer: p,
    who: p.module ? `app:${p.module.clientId}` : p.userId,
    surface: 'api',
  });
  if (r.status === 'conflict') throw new HttpError(409, 'the kind changed while it was loaded; send it again');
  return { status: r.status, line: `${r.status === 'unchanged' ? 'unchanged' : existing ? 'changed' : 'made'} kind ${existing?.address ?? `${ws.slug}/${slugOf(name)}`}` };
}

/**
 * Erases what an item says, for good: its title, labels, body, notes, run
 * records, and files. The events keep their place, who made them, and the
 * states they moved through; the erasing is an event too. Platform admins only (VAN-2034).
 */
export async function erase(ctx: AppContext, p: Principal, ref: string, reason: string, key: string | undefined): Promise<WriteAnswer> {
  requirePlatform(p);
  if (!reason.trim()) throw badRequest('an erase says why');
  const f = await findItem(ctx, p, ref);
  const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
  const files = await ctx.db.query<{ blob_key: string }>('select blob_key from item_files where item_id = $1', [f.item.id]);
  const out = await itemTransaction(ctx.db, async (tx) => {
    const prior = await answered(tx, p.orgId, key, p.userId);
    if (prior) return { status: 'repeat' as const, line: prior.answer, key: prior.key };
    const before = (await stateById(tx, f.item.id, true))!;
    const events = await tx.query<{ position: string; data: EventData }>('select position, data from item_events where item_id = $1 order by position', [f.item.id]);
    for (const e of events) await tx.query('update item_events set data = $2 where position = $1', [e.position, JSON.stringify(blank(e.data))]);
    await tx.query('delete from words_first where org_id = $1 and key in (select idempotency_key from item_events where item_id = $2)', [p.orgId, f.item.id]);
    await tx.query("update item_bodies set text = '' where item_id = $1", [f.item.id]);
    await tx.query("update item_files set name = '(erased)', caption = null, shot = null where item_id = $1", [f.item.id]);
    await tx.query('delete from item_summaries where item_id = $1', [f.item.id]);
    await tx.query('delete from reply_drafts where item_id = $1', [f.item.id]);
    // An approval's words may tell this item's story.
    await tx.query("delete from approval_summaries where org_id = $1 and held -> 'items' ? $2", [p.orgId, f.item.id]);
    await tx.query('delete from item_contacts where item_id = $1', [f.item.id]);
    await append(tx, { orgId: p.orgId, itemId: f.item.id, before, data: { type: 'erased', reason: reason.trim().slice(0, 500) }, actor: actorOf(p), key, answer: `erased ${before.key}`, named: (x) => namedBy(f.kind.definition, x, members) });
    return { status: 'done' as const, line: `erased ${before.key}`, key: before.key };
  });
  // The files go once the events no longer name them, unless another item names the same stored file (a tracker's dropped file).
  const shared = new Set((await ctx.db.query<{ blob_key: string }>('select distinct blob_key from item_files where item_id <> $1 and blob_key = any($2::text[])', [f.item.id, files.map((x) => x.blob_key)])).map((r) => r.blob_key));
  for (const file of files) if (!shared.has(file.blob_key)) await ctx.blob.delete(file.blob_key).catch(() => undefined);
  return out;
}

export async function documentOfKind(ctx: AppContext, prefix: string, orgId: string): Promise<string | undefined> {
  return (await kindNamed(ctx.db, orgId, prefix))?.document_id ?? undefined;
}
