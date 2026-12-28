/**
 * A deck's PowerPoint copy, updated in place (VAN-5028): the deck as it
 * is now, saved over the same file as a new version of it, so the link
 * people hold keeps working. It saves only over the version the copy was
 * left at, so a change made in PowerPoint is never lost unless the person
 * says to replace it. A press is saved and answered; the worker does it.
 */
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import { WORK_CHANNEL } from '../db/tell.ts';
import type { Principal } from '../auth/principal.ts';
import { conflict, HttpError, notFound } from '../http.ts';
import { answerOf } from '../live/gate.ts';
import type { ChangeResult } from '../text/change.ts';
import type { Address } from '../text/address.ts';
import { itemPath, requireFileId } from './address.ts';
import { noteChange, passes, tellFiles, versionsOf } from './changes.ts';
import { COPIES, COPY, deckMoved, keepCopy, type CopyRow } from './copy-rows.ts';
import type { DriveItem } from './facts.ts';
import { officeKind, OFFICE_TYPES, type FileRow } from './file-model.ts';
import { fileFacts, fileLink, newestVersion } from './files.ts';
import { deckPptx, sourceOf, type Source } from './make.ts';
import { refused, withStore, type Store } from './session.ts';
import { makeFile } from './store.ts';
import { headVersion, documentById, versionsById } from '../documents/repo.ts';
import { workspaceById } from '../workspace-by-id.ts';

/** How long a deck is left alone before its copy is saved again by itself. */
const QUIET = "interval '3 minutes'";

async function ownCopy(ctx: AppContext, p: Principal, id: string): Promise<CopyRow> {
  const row = await maybe<CopyRow>(ctx.db, `select ${COPY} from ${COPIES} where c.id = $1 and c.user_id = $2 and c.org_id = $3`, [id, p.userId, p.orgId]);
  if (!row) throw notFound(`copy ${id}`);
  return row;
}

/** Asks for a copy to be saved again from its deck; `over` replaces a change made in PowerPoint, and one that is gone is made anew. The worker does it. */
export async function askCopy(ctx: AppContext, p: Principal, id: string, over: boolean): Promise<void> {
  await ownCopy(ctx, p, id);
  await ctx.db.query("update file_copies set asked_at = now(), asked_over = $2, why = null, tries = 0, taken_until = null where id = $1", [id, over]);
  ctx.db.tell(WORK_CHANNEL, 'drive');
}

/** Turns "Keep this copy up to date" on or off. */
export async function keepUp(ctx: AppContext, p: Principal, id: string, keep: boolean): Promise<void> {
  await ownCopy(ctx, p, id);
  await ctx.db.query('update file_copies set keep = $2, why = null, tries = 0, taken_until = null where id = $1', [id, keep]);
  if (keep) ctx.db.tell(WORK_CHANNEL, 'drive');
}

/** What saving over a copy came to: the file it is now, or why it was not saved. */
type Saved = { readonly file: FileRow; readonly before?: string } | { readonly changed: FileRow } | { readonly open: true };

/** Saves a deck over a PowerPoint file, at the version the file must hold. */
async function saveOver(store: Store, now: FileRow, stamp: string, bytes: Uint8Array): Promise<Saved> {
  if (now.version !== stamp) return { changed: now };
  const before = await newestVersion(store, now.id);
  const said = await store.send(`${itemPath(now.id)}/content`, OFFICE_TYPES.powerpoint.type, bytes, stamp);
  if (said.state !== 'succeeded') {
    const { status } = answerOf(said.text);
    if (status === 412) return { changed: now };
    if (status === 423) return { open: true };
    throw refused(said);
  }
  const a = answerOf(said.text);
  const d = JSON.parse(a.body || '{}') as DriveItem;
  return { file: { ...now, version: d.eTag ?? a.stamp ?? '', ...(d.size !== undefined ? { size: d.size } : {}), modified: d.lastModifiedDateTime ?? new Date().toISOString() }, ...(before ? { before } : {}) };
}

/** The mark a copy's file must hold to be saved over: the one it holds now, when its newest version is still the one the last save left. */
async function leftAt(store: Store, now: FileRow, copy: CopyRow): Promise<string> {
  if (now.version === copy.stamp || copy.version_id === null) return copy.stamp;
  return (await newestVersion(store, now.id)) === copy.version_id ? now.version : copy.stamp;
}

/** Keeps a copy as it was just saved. */
async function settled(ctx: AppContext, p: Principal, s: Source, copyId: string, r: Extract<Saved, { file: FileRow }>): Promise<void> {
  await ctx.db.query("update file_copies set made_of = $2, stamp = $3, version_id = null, name = $4, saved_at = now(), state = 'here', changed_at = null, asked_at = null, asked_over = false, why = null, tries = 0, taken_until = null where id = $1", [copyId, s.at.head.id, r.file.version, r.file.name]);
  await noteChange(ctx, p, { file: r.file, verb: 'changed', what: 'Updated from its deck', from: s.from, ...(r.before ? { before: r.before } : {}) });
}

/** A deck saved over a PowerPoint file, when `id` names one: the write an agent makes with the deck's address as the file's text. */
export async function saveDeckOver(ctx: AppContext, p: Principal, id: string, deck: Extract<Address, { kind: 'document' | 'page' }>): Promise<ChangeResult | undefined> {
  requireFileId(id);
  return withStore(ctx, p, async (store) => {
    const now = await fileFacts(ctx, p, store, id);
    if (officeKind(now.name) !== 'powerpoint') return undefined;
    const s = await sourceOf(ctx, p, deck, 'a PowerPoint copy');
    const copy = await maybe<CopyRow>(ctx.db, `select ${COPY} from ${COPIES} where c.user_id = $1 and c.file_id = $2 and c.document_id = $3 order by c.saved_at desc limit 1`, [p.userId, now.id, s.from.id]);
    // A copy of this deck saves over what the last save left; any other file, over what it holds now.
    const r = await saveOver(store, now, copy ? await leftAt(store, now, copy) : now.version, await deckPptx(ctx, p, s));
    if ('changed' in r) throw conflict(`${now.name} was changed in PowerPoint since it was made. Tell the person: on the deck's page, Update anyway replaces that change, and it stays in the file's history`);
    if ('open' in r) throw conflict(`${now.name} is open in PowerPoint, so it cannot be saved over now`);
    if (copy) await settled(ctx, p, s, copy.id, r);
    else {
      await keepCopy(ctx.db, p, { documentId: s.from.id, version: s.at.head.id, file: r.file });
      await noteChange(ctx, p, { file: r.file, verb: 'changed', what: 'Saved from a deck', from: s.from, ...(r.before ? { before: r.before } : {}) });
    }
    ctx.db.tell(WORK_CHANNEL, 'drive');
    return { address: r.file.address, status: 'saved', version: r.file.version, link: fileLink(ctx, r.file.id), message: `saved ${s.from.address} over ${r.file.name}; its version before stays in the store's history` };
  });
}

/** A deck saved as a new PowerPoint file, since its copy is not where it was: under the copy's name, or the next one free. */
async function makeAgain(ctx: AppContext, p: Principal, s: Source, name: string): Promise<FileRow> {
  const bytes = await deckPptx(ctx, p, s);
  const stem = name.replace(/\.pptx$/i, '');
  for (let n = 1; ; n++) {
    try {
      return await makeFile(ctx, p, n === 1 ? `${stem}.pptx` : `${stem} (${n}).pptx`, bytes, { share: true, what: 'Made from a deck', from: s.from });
    } catch (err) {
      if (n >= 9 || !(err instanceof HttpError) || err.status !== 409) throw err;
    }
  }
}

const FROM = 'file_copies c join documents d on d.id = c.document_id join versions v on v.id = d.head_version_id';
/** A copy the worker reads from its store, or a person asked for. */
const NOW = "(c.asked_at is not null or (c.version_id is null and c.state = 'here'))";
/** A copy kept up to date with a deck that moved since it was made. */
const KEPT_UP = "(c.keep and c.state = 'here' and v.id <> c.made_of)";
const DUE = `(c.taken_until is null or c.taken_until < now()) and (${NOW} or (${KEPT_UP} and v.created_at < now() - ${QUIET}))`;

/** People with a copy due, for the worker to act as. */
export const COPIES_DUE = `select distinct c.user_id, c.org_id from ${FROM} where ${DUE}`;
/** When the next copy comes due. */
export const COPIES_WAIT = `select min(greatest(coalesce(c.taken_until, now()), case when ${NOW} then now() else v.created_at + ${QUIET} end)) from ${FROM} where ${NOW} or ${KEPT_UP}`;

/** A person's copies the worker tends now: just made, asked for, or kept up to date with a deck that moved and went quiet. */
export const copiesDue = (ctx: AppContext, userId: string): Promise<{ readonly id: string }[]> => ctx.db.query(`select c.id from ${FROM} where c.user_id = $1 and ${DUE} order by c.asked_at nulls last limit 10`, [userId]);

/** Reads a copy just saved from its store, or saves it again from its deck, as its person. One open in PowerPoint is tried again until it closes. */
export async function tendCopy(ctx: AppContext, p: Principal, store: Store, id: string): Promise<void> {
  const taken = await ctx.db.query<{ id: string }>("update file_copies set taken_until = now() + interval '5 minutes', tries = tries + 1 where id = $1 and (taken_until is null or taken_until < now()) returning id", [id]);
  if (!taken.length) return;
  const row = await ownCopy(ctx, p, id);
  const stop = (set: string, ...values: unknown[]) => ctx.db.query(`update file_copies set asked_at = null, asked_over = false, tries = 0, taken_until = null, ${set} where id = $1`, [id, ...values]);
  try {
    if (row.asked_at === null && row.version_id === null) {
      const now = await fileFacts(ctx, p, store, row.file_id);
      const versions = await versionsOf(store, row.file_id, 3);
      const ours = now.version === row.stamp || versions.length === 1;
      if (ours) await stop('version_id = $2, stamp = $3', versions[0]?.id ?? '', now.version);
      else await stop("version_id = '', state = 'changed', changed_at = $2", now.modified ?? new Date().toISOString());
      return;
    }
    const doc = await documentById(ctx.db, row.document_id);
    const head = doc && (await headVersion(ctx.db, doc));
    const ws = doc && (await workspaceById(ctx.db, doc.workspace_id));
    if (!doc || !head || !ws) return void (await stop("keep = false, why = 'its deck is gone'"));
    if (!row.asked_at) {
      // The deck may have moved with no slide of it changed: the copy still matches.
      const m = await deckMoved(ctx, (await versionsById(ctx.db, [row.made_of])).get(row.made_of), head);
      if (!m.moved) return void (await stop('made_of = $2', head.id));
    }
    const s = await sourceOf(ctx, p, { kind: 'document', workspace: ws.slug, document: doc.slug }, 'a PowerPoint copy');
    if (row.state === 'gone') {
      const file = await makeAgain(ctx, p, s, row.name);
      return void (await stop("file_id = $2, name = $3, made_of = $4, stamp = $5, version_id = null, saved_at = now(), state = 'here', changed_at = null, why = null", file.id, file.name, s.at.head.id, file.version));
    }
    const [bytes, now] = await Promise.all([deckPptx(ctx, p, s), fileFacts(ctx, p, store, row.file_id)]);
    const r = await saveOver(store, now, row.asked_over ? now.version : await leftAt(store, now, row), bytes);
    if ('file' in r) await settled(ctx, p, s, id, r);
    else if ('changed' in r) await stop("state = 'changed', changed_at = $2, why = null", r.changed.modified ?? new Date().toISOString());
    else await ctx.db.query("update file_copies set why = 'It is open in PowerPoint. It is saved when it closes.' where id = $1", [id]);
  } catch (err) {
    if (err instanceof HttpError && err.status === 404) await stop("state = 'gone', why = null");
    else if (!passes(err)) await stop('keep = false, why = $2', (err as Error).message);
    else if (row.tries >= 5) await stop("version_id = coalesce(version_id, ''), why = 'OneDrive did not answer.'");
    else throw err;
  } finally {
    await tellFiles(ctx.db, p.userId);
  }
}

/** Reads again each copy whose file's mark moved: the store's own notes leave it as it was, and a change made in PowerPoint says so on the deck's page. */
export async function checkCopies(ctx: AppContext, p: Principal, store: Store): Promise<void> {
  const rows = await ctx.db.query<{ id: string; file_id: string; version: string; version_id: string; modified_at: Date | null }>(
    `select c.id, c.file_id, f.version, c.version_id, f.modified_at from file_copies c join person_files f on f.user_id = c.user_id and f.file_id = c.file_id
      where c.user_id = $1 and c.state = 'here' and c.version_id is not null and c.asked_at is null and f.version is not null and f.version <> c.stamp limit 20`,
    [p.userId],
  );
  for (const r of rows) {
    if ((await newestVersion(store, r.file_id)) === r.version_id) await ctx.db.query('update file_copies set stamp = $2 where id = $1', [r.id, r.version]);
    else await ctx.db.query("update file_copies set state = 'changed', changed_at = $2 where id = $1", [r.id, r.modified_at ?? new Date()]);
  }
}

/** Marks the copies whose file is not in the person's store any more. */
export const copiesGone = async (ctx: AppContext, userId: string, files: readonly string[]): Promise<void> => {
  if (files.length) await ctx.db.query("update file_copies set state = 'gone', asked_at = null, why = null where user_id = $1 and file_id = any($2::text[])", [userId, [...files]]);
};
