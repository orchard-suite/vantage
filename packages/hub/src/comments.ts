/**
 * Comments on a document, a view, boxes in a view, or a decision record
 * (VAN-3022); a reply answers another comment on the same thing. A comment
 * may sit on a part of it, which it follows through edits (VAN-3048), and a
 * reply may carry an edit for the thing's owner to accept. Resolved by whom
 * and when, with a line on what came of it.
 */
import { z } from 'zod';
import type { Db } from './db/db.ts';
import { channelName, maybe } from './db/db.ts';
import { DOC_CHANNEL_PREFIX } from './worker/artifacts.ts';
import { randomId } from './crypto.ts';
import { audit, type Surface } from './audit.ts';
import type { Logger } from './log.ts';
import { badRequest, forbidden, notFound } from './http.ts';
import type { Principal } from './auth/principal.ts';
import { overrides } from './roles.ts';
import type { SharedAnchor } from './page-comments/locate.ts';
import type { Place, Placed } from './page-comments/places.ts';
import { wantDesks } from './models/desk.ts';

export interface CommentRow {
  readonly id: string;
  readonly org_id: string;
  /** The document the comment is on; null for a comment on a record. */
  readonly document_id: string | null;
  /** The record the comment is on; null for a comment on a document. */
  readonly decision_id: string | null;
  /** The comment this one answers, the first of its thread; null for a thread's first comment. */
  readonly reply_to: string | null;
  readonly view_id: string | null;
  /** The boxes (nodes and groups) of the view the comment points at; empty for the whole view or document. */
  readonly targets: readonly string[];
  readonly text: string;
  readonly author_user_id: string | null;
  /** The agent that wrote it beside its author, such as sprout; null when the person wrote it. */
  readonly agent: string | null;
  readonly resolved_by: string | null;
  readonly resolved_at: Date | null;
  /** What came of a settled thread, in a line; null when nobody said. */
  readonly settled: string | null;
  /** The part of the thing it is on: a passage, a line, boxes, or a place on a slide; null for the whole of it, and for a reply. */
  readonly anchor: SharedAnchor | null;
  /** Whether the thing still holds that part, as of its last save; null where the hub cannot read it. */
  readonly place: Place | null;
  /** The change to the thing's text it proposes, and where that stands. */
  readonly edit: ProposedEdit | null;
  readonly edit_state: 'open' | 'accepted' | 'declined' | null;
  readonly edit_by: string | null;
  readonly edit_at: Date | null;
  /** When its words were last changed; null when they never were. */
  readonly edited_at: Date | null;
  readonly created_at: Date;
}

/** A change a comment proposes to the thing it is on: `old`, as the text has it, for `new`; `page` is the file, when it is not the document's own text or the record's. */
export interface ProposedEdit {
  readonly page?: string | undefined;
  readonly old: string;
  readonly new: string;
}

/** What a comment is on: a document, or a decision record by its id. */
export type CommentSubject = { readonly kind: 'document'; readonly id: string } | { readonly kind: 'record'; readonly id: string };

export const onDocument = (id: string): CommentSubject => ({ kind: 'document', id });
export const onRecord = (id: string): CommentSubject => ({ kind: 'record', id });

/** The column that holds the subject, and the audit target that names it. */
const column = (s: CommentSubject): 'document_id' | 'decision_id' => (s.kind === 'document' ? 'document_id' : 'decision_id');
const target = (s: CommentSubject): string => `${s.kind === 'document' ? 'document' : 'decision'}:${s.id}`;

export interface Actor {
  readonly orgId: string;
  readonly userId: string;
  readonly who: string;
  readonly surface: Surface;
  /** The agent acting beside the person (VAN-2009), by its id. */
  readonly agent?: string | undefined;
}

/** SQL for whether a comment is open: neither it nor the thread it answers in is settled. `c` names its row. */
export const OPEN = (c: string): string => `(${c}.resolved_at is null and not exists (select 1 from comments root where root.id = ${c}.reply_to and root.resolved_at is not null))`;

export async function listComments(db: Db, subject: CommentSubject, opts: { view?: string | undefined; open?: boolean | undefined } = {}): Promise<CommentRow[]> {
  const params: unknown[] = [subject.id];
  let where = `${column(subject)} = $1`;
  if (opts.view) {
    params.push(opts.view);
    where += ` and view_id = $${params.length}`;
  }
  // A thread is settled whole: what its first comment says holds for each answer.
  if (opts.open) where += ` and ${OPEN('comments')}`;
  return db.query<CommentRow>(`select * from comments where ${where} order by created_at`, params);
}

export const COMMENT_MAX = 10_000;
/** A comment's words, as a route takes them. */
export const COMMENT_TEXT = z.string().min(1).max(COMMENT_MAX);

/** What a comment's first words are kept under, where the hub said them again (writing/words-door.ts). */
export const commentKey = (id: string): string => `comment:${id}`;

/** The boxes a new comment points at, as a request names them. */
export const COMMENT_TARGETS = z.array(z.string().min(1).max(200)).max(50).optional();

export interface NewComment {
  readonly text: string;
  readonly viewId?: string | undefined;
  readonly targets?: readonly string[] | undefined;
  /** The comment this one answers; a reply to a reply joins the same thread. */
  readonly replyTo?: string | undefined;
  /** The part it is on; a reply has its thread's. */
  readonly part?: Placed | undefined;
  readonly edit?: ProposedEdit | undefined;
}

/** The first comment of the thread comment $2 is in, as a statement names it. */
const ROOT = '(select coalesce(reply_to, id) from comments where id = $2)';

/** The first comment of the thread `id` is in, on the same subject; 400 when there is none. */
export async function threadOf(db: Db, subject: CommentSubject, id: string): Promise<CommentRow> {
  const parent = await maybe<CommentRow>(db, `select * from comments where id = $1 and ${column(subject)} = $2`, [id, subject.id]);
  if (!parent) throw badRequest(`no comment ${id} here to reply to`);
  return parent.reply_to ? ((await maybe<CommentRow>(db, 'select * from comments where id = $1', [parent.reply_to])) ?? parent) : parent;
}

export async function addComment(db: Db, log: Logger, actor: Actor, subject: CommentSubject, input: NewComment): Promise<CommentRow> {
  const id = randomId();
  const targets = [...new Set(input.targets ?? [])];
  if (subject.kind === 'record' && (input.viewId || targets.length)) throw badRequest('a comment on a record names no view or boxes');
  if (targets.length && !input.viewId) throw badRequest('a comment on boxes names the view they are in');
  const thread = input.replyTo ? await threadOf(db, subject, input.replyTo) : undefined;
  // A reply sits where its thread does.
  const viewId = thread ? thread.view_id : (input.viewId ?? null);
  const at = thread ? [...thread.targets] : targets;
  const part = thread ? undefined : input.part;
  await db.query(`insert into comments (id, org_id, ${column(subject)}, view_id, targets, text, author_user_id, reply_to, agent, anchor, place, edit, edit_state) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`, [
    id,
    actor.orgId,
    subject.id,
    viewId,
    at,
    input.text,
    actor.userId,
    thread?.id ?? null,
    actor.agent ?? null,
    part ? JSON.stringify(part.anchor) : null,
    part?.place ?? null,
    input.edit ? JSON.stringify(input.edit) : null,
    input.edit ? 'open' : null,
  ]);
  await announce(db, subject);
  await audit(db, log, { orgId: actor.orgId, who: actor.who, what: 'comment.create', surface: actor.surface, target: target(subject), details: { commentId: id, viewId, targets: at, ...(thread ? { replyTo: thread.id } : {}), ...(part ? { on: part.anchor.kind } : {}), ...(input.edit ? { proposes: true } : {}) } });
  return (await maybe<CommentRow>(db, 'select * from comments where id = $1', [id]))!;
}

/** One comment on the subject, or undefined. */
export async function commentOn(db: Db, subject: CommentSubject, id: string): Promise<CommentRow | undefined> {
  return maybe<CommentRow>(db, `select * from comments where ${column(subject)} = $1 and id = $2`, [subject.id, id]);
}

/** The Desks a comment shows on: whom it mentions, and the one who acts, whose next read waits for it (VAN-3123). */
export async function wantMentioned(db: Db, actor: Pick<Actor, 'orgId' | 'userId'>, commentId: string): Promise<void> {
  const mentioned = await db.query<{ user_id: string }>('select user_id from comment_mentions where comment_id = $1', [commentId]);
  await wantDesks(db, actor.orgId, mentioned.map((m) => m.user_id).filter((u) => u !== actor.userId));
  await wantDesks(db, actor.orgId, [actor.userId], true);
}

/** Tells every open page of the document that its comments changed. A record's page has no stream of its own. */
export const announce = async (db: Db, on: CommentSubject): Promise<void> => (on.kind === 'document' ? db.notify(channelName(DOC_CHANNEL_PREFIX, on.id), JSON.stringify({ comments: true })) : undefined);

export async function updateComment(db: Db, log: Logger, actor: Actor, subject: CommentSubject, id: string, text: string): Promise<CommentRow> {
  const rows = await db.query(`update comments set text = $3, edited_at = now() where ${column(subject)} = $1 and id = $2 returning id`, [subject.id, id, text]);
  if (!rows.length) throw notFound('comment');
  await announce(db, subject);
  await audit(db, log, { orgId: actor.orgId, who: actor.who, what: 'comment.update', surface: actor.surface, target: target(subject), details: { commentId: id } });
  return (await maybe<CommentRow>(db, 'select * from comments where id = $1', [id]))!;
}

/** Settles the thread the comment is in, or opens it again; `settled` is what came of it. */
export async function resolveComment(db: Db, log: Logger, actor: Actor, subject: CommentSubject, id: string, resolved: boolean, settled?: string): Promise<CommentRow> {
  const rows = resolved
    ? await db.query(`update comments set resolved_by = $3, resolved_at = now(), settled = $4 where ${column(subject)} = $1 and id = ${ROOT} returning id`, [subject.id, id, actor.userId, settled?.trim() || null])
    : await db.query(`update comments set resolved_by = null, resolved_at = null, settled = null where ${column(subject)} = $1 and id = ${ROOT} returning id`, [subject.id, id]);
  const root = (rows[0] as { id: string } | undefined)?.id;
  if (!root) throw notFound('comment');
  await wantMentioned(db, actor, root);
  await announce(db, subject);
  await audit(db, log, { orgId: actor.orgId, who: actor.who, what: resolved ? 'comment.resolve' : 'comment.reopen', surface: actor.surface, target: target(subject), details: { commentId: root } });
  return (await maybe<CommentRow>(db, 'select * from comments where id = $1', [root]))!;
}

/** Whether the person wrote the comment and nobody else has answered it, so taking it back takes no one else's words. */
export async function wroteAlone(db: Db, subject: CommentSubject, id: string, userId: string): Promise<boolean> {
  const c = await commentOn(db, subject, id);
  return c?.author_user_id === userId && !(await maybe(db, 'select id from comments where reply_to = $1 and author_user_id is distinct from $2 limit 1', [id, userId]));
}

/** Refuses a change to a comment by anyone but its writer and those who rule the whole hub. */
export async function mayEditComment(db: Db, p: Principal, subject: CommentSubject, id: string): Promise<void> {
  const c = await commentOn(db, subject, id);
  if (c && c.author_user_id !== p.userId && !overrides(p)) throw forbidden('only the author may edit a comment');
}

export async function deleteComment(db: Db, log: Logger, actor: Actor, subject: CommentSubject, id: string, why?: string): Promise<void> {
  await wantMentioned(db, actor, id);
  const rows = await db.query(`delete from comments where ${column(subject)} = $1 and id = $2 returning id`, [subject.id, id]);
  if (!rows.length) throw notFound('comment');
  await db.query('delete from words_first where org_id = $1 and key = $2', [actor.orgId, commentKey(id)]);
  await announce(db, subject);
  await audit(db, log, { orgId: actor.orgId, who: actor.who, what: 'comment.delete', surface: actor.surface, target: target(subject), details: { commentId: id, ...(why ? { why } : {}) } });
}

/** A mention in a comment's text: `<@id>`, or `<@email>` as a writer may send it. */
export const MENTION_TOKEN = /<@([^<>\s]{1,200})>/g;

/** The ids and emails a text mentions, in order, once each. */
export function mentionTokens(text: string): string[] {
  return [...new Set([...text.matchAll(MENTION_TOKEN)].map((m) => m[1]!))];
}

/** The comment as the API answers it; `mentions` are the user ids its text names as `<@id>`. */
export function publicComment(c: CommentRow): Record<string, unknown> {
  return {
    id: c.id,
    documentId: c.document_id,
    ...(c.decision_id ? { recordId: c.decision_id } : {}),
    replyTo: c.reply_to,
    view: c.view_id,
    targets: c.targets,
    text: c.text,
    mentions: mentionTokens(c.text),
    author: c.author_user_id,
    ...(c.agent ? { agent: c.agent } : {}),
    resolvedBy: c.resolved_by,
    resolvedAt: c.resolved_at,
    ...(c.settled ? { settled: c.settled } : {}),
    ...(c.anchor ? { anchor: c.anchor, place: c.place } : {}),
    ...(c.edit ? { edit: { ...c.edit, state: c.edit_state, by: c.edit_by, at: c.edit_at } } : {}),
    ...(c.edited_at ? { editedAt: c.edited_at } : {}),
    createdAt: c.created_at,
  };
}
