/**
 * Removing a file from an item: its bytes are deleted from storage, not
 * hidden, since a file is usually removed because it should never have
 * been kept. The history keeps one event: who removed which file name,
 * when, and why; the earlier event that attached it keeps its name.
 *
 * Who removes one: the person who attached it, the item's owner, the owner
 * of its kind's space, or a Platform admin, by their own hand or by their
 * agent in a session they started; never a background run, an app, or an
 * automation token.
 *
 * The books stay honest: a Done when tick whose evidence is the file opens
 * again, and a showcase whose page is the file is taken away, each an event
 * of the same write, so nothing claims proof that is gone.
 */
import { tooLong } from '@vantage/model/too-long';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { HttpError, badRequest, forbidden } from '../http.ts';
import { overrides } from '../roles.ts';
import { findItem, requireNotManaged, type Found } from './access.ts';
import { filesOf } from './read.ts';
import { membersOf, namedBy } from './gate.ts';
import { showcaseNow } from './showcase-rules.ts';
import { NOTE_MAX } from './state.ts';
import { commit, repeat, type Pending, type WriteAnswer } from './write.ts';

export interface DetachInput {
  /** The file, by its id or its name. */
  readonly file: string;
  /** Why it goes. */
  readonly note: string;
}

/** Who may remove files from an item: every file, only the files they attached, or none, with why. */
export type Remover = { readonly all: true } | { readonly all: false; readonly own: string; readonly why: string } | { readonly none: string };

/** What the caller may remove from the item, worked out once for a page or a write. */
export async function removerOf(ctx: AppContext, p: Principal, f: Found): Promise<Remover> {
  if (p.background || p.module || p.connector || p.mirror || p.importing || p.viewAs || p.token?.kind === 'automation') return { none: 'a background run, an app, or an automation token never removes a file; a person does, or their agent in a session they started' };
  if (f.managed || f.bundled || f.locked) return { none: f.locked ?? `you read ${f.item.key} and change nothing in it` };
  if (overrides(p)) return { all: true };
  const owner = f.item.owner;
  if (owner && (owner.kind === 'user' ? owner.id === p.userId : p.teamIds.includes(owner.id))) return { all: true };
  const ws = await maybe<{ owner: string | null }>(ctx.db, 'select owner_user_id as owner from workspaces where id = $1', [f.kind.workspace_id]);
  if (ws?.owner === p.userId) return { all: true };
  return { all: false, own: p.userId, why: `only the person who attached a file, ${f.item.key}'s owner, the owner of its kind's space, or a Platform admin removes it` };
}

/** Whether a remover may take the file a person attached; `by` is who attached it, null when no person did. */
export const mayRemove = (r: Remover, by: string | null): boolean => 'all' in r && (r.all || r.own === by);

/** Who attached each file of an item: the person on the event that attached it, null for a tracker's or a module's. */
export async function attachersOf(ctx: AppContext, itemId: string): Promise<Map<string, string | null>> {
  const rows = await ctx.db.query<{ file: string; actor: string | null; kind: string }>("select data->>'fileId' as file, actor_id as actor, actor_kind as kind from item_events where item_id = $1 and type = 'attached'", [itemId]);
  return new Map(rows.map((r) => [r.file, r.kind === 'app' ? null : r.actor]));
}

/** The item's files as its page lists them, each marked when the reader may remove it. */
export async function removableFiles(ctx: AppContext, p: Principal, f: Found): Promise<(Awaited<ReturnType<typeof filesOf>>[number] & { removable?: true })[]> {
  const files = await filesOf(ctx, f);
  const r = await removerOf(ctx, p, f);
  if ('none' in r || !files.length) return files;
  const by = r.all ? undefined : await attachersOf(ctx, f.item.id);
  return files.map((x) => (mayRemove(r, by?.get(x.id) ?? null) ? { ...x, removable: true as const } : x));
}

type FileRow = { id: string; name: string; blob_key: string };

/** The file a reference names on the item: its id, or a name only one of its files has. */
async function fileNamed(ctx: AppContext, f: Found, ref: string): Promise<FileRow> {
  const rows = await ctx.db.query<FileRow>('select id, name, blob_key from item_files where item_id = $1 and (id = $2 or name = $2) order by created_at', [f.item.id, ref]);
  const byId = rows.find((r) => r.id === ref);
  if (byId) return byId;
  if (!rows.length) throw new HttpError(404, `${f.item.key} has no file ${ref}; vantage_read ${f.item.key}#files lists them, each with its id`);
  if (rows.length > 1) throw badRequest(`${f.item.key} has ${rows.length} files named ${ref}; name the one to remove by its id: ${rows.map((r) => r.id).join(', ')}`);
  return rows[0]!;
}

/**
 * Removes a file from an item. Every refusal comes before the bytes go;
 * the bytes go before the event, so a failed write leaves the row to remove
 * again and never an event that says a file is gone while its bytes stay.
 */
export async function detach(ctx: AppContext, p: Principal, ref: string, input: DetachInput, key: string | undefined): Promise<WriteAnswer> {
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const f = await findItem(ctx, p, ref);
  requireNotManaged(f);
  const note = input.note?.trim() ?? '';
  if (!note) throw badRequest('a removed file says why: note');
  if (note.length > NOTE_MAX) throw badRequest(tooLong('note', note.length, `a note is at most ${NOTE_MAX} characters`));
  if (!input.file?.trim()) throw badRequest('name the file to remove: file, its id or its name');
  const file = await fileNamed(ctx, f, input.file.trim());
  const remover = await removerOf(ctx, p, f);
  if ('none' in remover) throw forbidden(remover.none);
  if (!remover.all && !mayRemove(remover, (await attachersOf(ctx, f.item.id)).get(file.id) ?? null)) throw forbidden(remover.why);
  // Another item may name the same stored file (a tracker's dropped file, a copy): its bytes stay for that item.
  const shared = await maybe(ctx.db, 'select 1 as x from item_files where id <> $1 and blob_key = $2 limit 1', [file.id, file.blob_key]);
  if (!shared) await ctx.blob.delete(file.blob_key);
  const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
  return commit({ ctx, p, key }, f.item.id, async (tx, before) => {
    const s = before!;
    const gone = await tx.query('delete from item_files where id = $1 and item_id = $2 returning id', [file.id, s.id]);
    if (!gone.length) throw new HttpError(404, `${s.key} has no file ${input.file} now; it was removed while you asked`);
    const why = `its evidence ${file.name} was removed: ${note}`;
    const events: Pending[] = [{ id: s.id, data: { type: 'detached', fileId: file.id, name: file.name, note } }];
    const opened = s.ticks.filter((t) => 'picture' in t.evidence && t.evidence.picture === file.id);
    for (const t of opened) events.push({ id: s.id, data: { type: 'unticked', text: t.text, note: why.slice(0, NOTE_MAX) } });
    const page = s.showcase?.verdict === 'made' && s.showcase.fileId === file.id;
    if (page) events.push({ id: s.id, data: { type: 'showcased', verdict: 'none', reason: `its page ${file.name} was removed`, by: 'person', version: (await showcaseNow(tx, s.id)).version, removed: true } });
    const also = [...(opened.length ? [`${opened.length === 1 ? 'a Done when line it proved is' : `${opened.length} Done when lines it proved are`} open again`] : []), ...(page ? ['its showcase is taken away'] : [])];
    return { events, line: `removed ${file.name} from ${s.key}; its bytes are deleted${also.length ? `, and ${also.join(', and ')}` : ''}`, key: s.key, named: (x) => namedBy(f.kind.definition, x, members) };
  });
}
