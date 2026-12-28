/**
 * What Sprout changed in a person's files, and Undo (VAN-5028 points 11
 * and 12). Each change keeps the store's version from just before it and
 * the stamp it left, so Undo puts back exactly what was there, however
 * many cells the change set. A press of Undo is saved and answered; the
 * worker does it as the person, and tells their open pages. It is done
 * only while the file still holds what the change left, so nobody's later
 * work is lost.
 */
import { ulid } from '../decisions/ulid.ts';
import type { AppContext } from '../context.ts';
import { channelName, maybe, type Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError, conflict, notFound } from '../http.ts';
import { noteMade } from '../sprout/made.ts';
import { SPROUT_PAGE } from '../sprout/contract.ts';
import { WORK_CHANNEL } from '../db/tell.ts';
import { answerOf } from '../live/gate.ts';
import { PERSON_CHANNEL_PREFIX } from '../tracking/store.ts';
import { fileAddress, itemPath } from './address.ts';
import { keepFiles } from './facts.ts';
import type { FileChange, FileRow, UndoState } from './file-model.ts';
import { KEPT, keptFile, type KeptRow } from './kept.ts';
import { asked, refused, type Store } from './session.ts';
import { listFile } from './listed.ts';

/** Tells a person's open pages that something of their files moved. */
export const tellFiles = (db: Db, userId: string): Promise<void> => db.notify(channelName(PERSON_CHANNEL_PREFIX, userId), '{"files":true}');

/** What a change was: the file as it stands after it, what changed in a few words, the version before it, and the page or deck here it was made from. */
export interface Changed {
  readonly file: FileRow;
  readonly verb: 'made' | 'changed';
  readonly what: string;
  readonly before?: string;
  readonly from?: { readonly address: string; readonly id: string; readonly title: string };
}

/** Notes a change a person's file took: its facts and its place in their list always, and the change itself, with its card in the chat, when Sprout made it in a conversation. */
export async function noteChange(ctx: AppContext, p: Principal, c: Changed): Promise<void> {
  const { file } = c;
  await keepFiles(ctx.db, p, [file]);
  await listFile(ctx.db, p, file);
  await noteMade(ctx.db, p, { verb: c.verb === 'made' ? 'created' : 'saved', address: file.address, ...(c.verb === 'made' ? { title: file.name } : {}), link: `${ctx.config.PUBLIC_URL}/files/${encodeURIComponent(file.id)}`, ...(file.version ? { version: file.version } : {}) });
  if (p.conversation) {
    await ctx.db.query(
      `insert into file_changes (id, org_id, user_id, file_id, verb, what, version_before, stamp, stands, made_from, made_from_id, made_from_title, conversation_id)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $8, $9, $10, $11, (select id from sprout_conversation_rows where id = $12))`,
      [`fch_${ulid().toLowerCase()}`, p.orgId, p.userId, file.id, c.verb, c.what, c.before ?? null, file.version, c.from?.address ?? null, c.from?.id ?? null, c.from?.title ?? null, p.conversation],
    );
    ctx.db.tell(WORK_CHANNEL, 'drive');
  }
  await tellFiles(ctx.db, p.userId);
}

interface ChangeRow extends KeptRow {
  readonly id: string;
  readonly verb: 'made' | 'changed';
  readonly what: string;
  readonly at: Date;
  readonly version_before: string | null;
  readonly stamp: string | null;
  readonly stands: string | null;
  readonly undo: 'asked' | 'done' | 'refused' | null;
  readonly undo_why: string | null;
  readonly undo_at: Date | null;
  readonly made_from: string | null;
  readonly made_from_title: string | null;
  readonly chat_id: string | null;
  readonly chat_title: string | null;
}

const undoOf = (r: ChangeRow): UndoState | undefined =>
  r.undo === 'asked' ? { state: 'asked' } : r.undo === 'done' ? { state: 'done', at: new Date(r.undo_at ?? r.at).toISOString() } : r.undo === 'refused' ? { state: 'refused', why: r.undo_why ?? '' } : r.version_before && r.stands && r.stands === r.version ? { state: 'ready' } : undefined;

const changeOf = (r: ChangeRow): FileChange => {
  const undo = undoOf(r);
  return {
    id: r.id,
    file: keptFile(r),
    verb: r.verb,
    what: r.what,
    at: new Date(r.at).toISOString(),
    ...(r.stamp ? { stamp: r.stamp } : {}),
    ...(r.chat_id ? { chat: { title: r.chat_title ?? 'A chat', href: `${SPROUT_PAGE}/${r.chat_id}` } } : {}),
    ...(r.made_from ? { from: { title: r.made_from_title ?? r.made_from, href: `/w/${r.made_from.split('/').map(encodeURIComponent).join('/')}` } } : {}),
    ...(undo ? { undo } : {}),
  };
};

/** The changes Sprout made to a person's files, newest first: each file's last one, or every one of the files named. */
export async function changesOf(db: Db, userId: string, of: { readonly newest: number } | { readonly files: readonly string[] }): Promise<FileChange[]> {
  const whole = 'files' in of;
  const rows = await db.query<ChangeRow>(
    `select * from (
       select ${whole ? '' : 'distinct on (c.file_id)'} c.id, c.verb, c.what, c.at, c.version_before, c.stamp, c.stands, c.undo, c.undo_why, c.undo_at, c.made_from, c.made_from_title,
              s.id as chat_id, s.title as chat_title, ${KEPT}
         from file_changes c join person_files f on f.user_id = c.user_id and f.file_id = c.file_id
         left join sprout_conversations s on s.id = c.conversation_id and s.user_id = c.user_id
        where c.user_id = $1 ${whole ? 'and c.file_id = any($2::text[])' : ''}
        order by ${whole ? '' : 'c.file_id, '}c.at desc) t
      order by at desc limit ${whole ? 100 : '$2'}`,
    [userId, whole ? [...of.files] : of.newest],
  );
  return rows.map(changeOf);
}

/**
 * The files each of a person's chat turns made or changed, as lines that
 * name and link them, for the job that writes the day. A save another tool
 * made is known only once the worker read it, so the lines are worked out
 * when the turns are read: a change is of the last turn that began before it.
 */
export async function filesOfTurns(ctx: AppContext, userId: string, turns: readonly { readonly id: string; readonly source: string }[]): Promise<Map<string, string>> {
  const ids = turns.filter((t) => t.source === 'sprout').map((t) => t.id);
  if (!ids.length) return new Map();
  const rows = await ctx.db.query<{ id: string; file_id: string; name: string; what: string }>(
    `select t.id, c.file_id, f.name, c.what from journal_turns t
       join file_changes c on c.user_id = t.user_id and c.conversation_id = t.conversation and c.at >= t.started_at
       join person_files f on f.user_id = c.user_id and f.file_id = c.file_id
      where t.user_id = $1 and t.id = any($2::text[])
        and not exists (select 1 from journal_turns n where n.org_id = t.org_id and n.user_id = t.user_id and n.source = t.source and n.conversation = t.conversation and n.started_at > t.started_at and n.started_at <= c.at)
      order by c.at`,
    [userId, ids],
  );
  const by = new Map<string, string[]>();
  for (const r of rows) by.set(r.id, [...(by.get(r.id) ?? []), `- [${r.name.replace(/[[\]]/g, '')}](${ctx.config.PUBLIC_URL}/files/${encodeURIComponent(r.file_id)}): ${r.what}`]);
  return new Map([...by].map(([id, lines]) => [id, `Files this turn made or changed:\n${[...new Set(lines)].join('\n')}`]));
}

/** Saves a press of Undo; the worker does it. A change already undone, or asked for, answers as it stands. */
export async function askUndo(ctx: AppContext, p: Principal, id: string): Promise<FileChange> {
  const row = await maybe<{ file_id: string; undo: string | null; version_before: string | null }>(ctx.db, 'select file_id, undo, version_before from file_changes where id = $1 and user_id = $2 and org_id = $3', [id, p.userId, p.orgId]);
  if (!row) throw notFound(`change ${id}`);
  if (!row.version_before) throw conflict('this change has no version before it to put back');
  if (row.undo === null || row.undo === 'refused') {
    await ctx.db.query("update file_changes set undo = 'asked', undo_why = null, undo_at = now(), tries = 0, taken_until = null where id = $1 and (undo is null or undo = 'refused')", [id]);
    ctx.db.tell(WORK_CHANNEL, 'drive');
    await tellFiles(ctx.db, p.userId);
  }
  const now = (await changesOf(ctx.db, p.userId, { files: [row.file_id] })).find((c) => c.id === id);
  if (!now) throw notFound(`change ${id}`);
  return now;
}

/** An Undo a worker took. */
export interface UndoRow {
  readonly id: string;
  readonly file_id: string;
  readonly version_before: string;
  readonly version_after: string | null;
  readonly stands: string | null;
  readonly undo_from: string | null;
}

/** A version the store keeps, newest first in its answer. */
export interface Version {
  readonly id?: string;
  readonly size?: number;
}

/** The newest versions the store keeps of a file. */
export const versionsOf = async (store: Pick<Store, 'call'>, id: string, top = 50): Promise<readonly Version[]> => (await asked<{ value?: Version[] }>(store, { path: `${itemPath(id)}/versions`, query: { $top: String(top) } })).value ?? [];

/**
 * Whether the newest version is still the one a change left, though the
 * store moved the file's mark: it does that when it writes its own notes
 * into a file, which makes no version. Known by the version the change
 * left, or, before that was read, by the version before it being next.
 */
export const stillTheirs = (versions: readonly Version[], c: { readonly version_before: string | null; readonly version_after: string | null }): boolean =>
  versions[0]?.id !== undefined && (c.version_after !== null ? versions[0].id === c.version_after : c.version_before !== null ? versions[1]?.id === c.version_before : versions.length === 1);

/** What one try at an Undo came to: the file with its version before back, or why it was not done. */
export type Undone = { readonly done: true } | { readonly refused: string };

export const CHANGED_SINCE = 'someone changed it since';

/**
 * Puts the version before a change back. An Undo a worker left midway is
 * read from the versions the store keeps: one newer than where it began,
 * as large as the version put back, is the one it made, and it is never
 * made again over a newer change.
 */
export async function undoChange(ctx: AppContext, p: Principal, store: Store, row: UndoRow, facts: (id: string) => Promise<FileRow>): Promise<Undone> {
  const at = itemPath(row.file_id);
  const [now, versions] = await Promise.all([facts(row.file_id), versionsOf(store, row.file_id)]);
  const back = versions.find((v) => v.id === row.version_before);
  const settle = async (file: FileRow): Promise<Undone> => {
    await keepFiles(ctx.db, p, [file]);
    await listFile(ctx.db, p, file);
    return { done: true };
  };
  if (now.version !== row.stands && !stillTheirs(versions, row)) {
    const ours = row.undo_from !== null && versions[1]?.id === row.undo_from && back?.size !== undefined && versions[0]?.size === back.size;
    if (ours) return settle(now);
    await keepFiles(ctx.db, p, [now]);
    return { refused: CHANGED_SINCE };
  }
  if (!back) return { refused: 'its version before is no longer kept' };
  await ctx.db.query('update file_changes set undo_from = $2 where id = $1', [row.id, versions[0]?.id ?? null]);
  const said = await store.call('restore', { method: 'POST', path: `${at}/versions/${encodeURIComponent(row.version_before)}/restoreVersion` });
  if (said.state !== 'succeeded') {
    if (answerOf(said.text).status === 423) return { refused: 'it is open in its app' };
    throw refused(said);
  }
  return settle(await facts(row.file_id));
}

/** Whether a failure may pass if it is tried again: the store or the way to it did not answer. */
export const passes = (err: unknown): boolean => !(err instanceof HttpError) || err.status === 502 || err.status === 503;

