/**
 * Comments on a document, a view, boxes in a view, or a decision record
 * (VAN-3022); a reply answers another comment on the same thing. Resolved
 * by whom and when.
 */
import { z } from 'zod';
import type { Db } from './db/db.ts';
import { maybe } from './db/db.ts';
import { randomId } from './crypto.ts';
import { audit, type Surface } from './audit.ts';
import type { Logger } from './log.ts';
import { badRequest, notFound } from './http.ts';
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
  readonly created_at: Date;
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

export async function listComments(db: Db, subject: CommentSubject, opts: { view?: string | undefined; open?: boolean | undefined } = {}): Promise<CommentRow[]> {
  const params: unknown[] = [subject.id];
  let where = `${column(subject)} = $1`;
  if (opts.view) {
    params.push(opts.view);
    where += ` and view_id = $${params.length}`;
  }
  if (opts.open) where += ' and resolved_at is null';
  return db.query<CommentRow>(`select * from comments where ${where} order by created_at`, params);
}

/** The boxes a new comment points at, as a request names them. */
export const COMMENT_TARGETS = z.array(z.string().min(1).max(200)).max(50).optional();

export interface NewComment {
  readonly text: string;
  readonly viewId?: string | undefined;
  readonly targets?: readonly string[] | undefined;
  /** The comment this one answers; a reply to a reply joins the same thread. */
  readonly replyTo?: string | undefined;
}

/** The first comment of the thread `id` is in, on the same subject; 400 when there is none. */
async function threadOf(db: Db, subject: CommentSubject, id: string): Promise<CommentRow> {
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
  await db.query(`insert into comments (id, org_id, ${column(subject)}, view_id, targets, text, author_user_id, reply_to, agent) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`, [id, actor.orgId, subject.id, viewId, at, input.text, actor.userId, thread?.id ?? null, actor.agent ?? null]);
  await audit(db, log, { orgId: actor.orgId, who: actor.who, what: 'comment.create', surface: actor.surface, target: target(subject), details: { commentId: id, viewId, targets: at, ...(thread ? { replyTo: thread.id } : {}) } });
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

export async function updateComment(db: Db, log: Logger, actor: Actor, subject: CommentSubject, id: string, text: string): Promise<CommentRow> {
  const rows = await db.query(`update comments set text = $3 where ${column(subject)} = $1 and id = $2 returning id`, [subject.id, id, text]);
  if (!rows.length) throw notFound('comment');
  await audit(db, log, { orgId: actor.orgId, who: actor.who, what: 'comment.update', surface: actor.surface, target: target(subject), details: { commentId: id } });
  return (await maybe<CommentRow>(db, 'select * from comments where id = $1', [id]))!;
}

export async function resolveComment(db: Db, log: Logger, actor: Actor, subject: CommentSubject, id: string, resolved: boolean): Promise<CommentRow> {
  const rows = resolved
    ? await db.query(`update comments set resolved_by = $3, resolved_at = now() where ${column(subject)} = $1 and id = $2 returning id`, [subject.id, id, actor.userId])
    : await db.query(`update comments set resolved_by = null, resolved_at = null where ${column(subject)} = $1 and id = $2 returning id`, [subject.id, id]);
  if (!rows.length) throw notFound('comment');
  await wantMentioned(db, actor, id);
  await audit(db, log, { orgId: actor.orgId, who: actor.who, what: resolved ? 'comment.resolve' : 'comment.reopen', surface: actor.surface, target: target(subject), details: { commentId: id } });
  return (await maybe<CommentRow>(db, 'select * from comments where id = $1', [id]))!;
}

export async function deleteComment(db: Db, log: Logger, actor: Actor, subject: CommentSubject, id: string): Promise<void> {
  await wantMentioned(db, actor, id);
  const rows = await db.query(`delete from comments where ${column(subject)} = $1 and id = $2 returning id`, [subject.id, id]);
  if (!rows.length) throw notFound('comment');
  await audit(db, log, { orgId: actor.orgId, who: actor.who, what: 'comment.delete', surface: actor.surface, target: target(subject), details: { commentId: id } });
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
    createdAt: c.created_at,
  };
}
