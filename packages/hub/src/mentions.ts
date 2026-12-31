/**
 * Mentions in comments. A comment's text names a person as `<@id>`, their
 * stable user id; a writer may also name them `<@email>`, which is stored
 * as the id. Only people who may read the document or the record can be
 * mentioned; a mention of anyone else refuses the whole comment. Every
 * newly mentioned person gets a notification addressed to them, sent
 * through Dispatch when the hub is connected to it, with a deep link to the
 * view and the box, or to the record's page. Whoever follows the place
 * (note-followers.ts) hears of a new comment the same way, everyone in a
 * thread hears of an answer, and whoever began it hears that it is settled. A comment that calls
 * `@Sprout` opens a conversation for its author that answers it.
 */
import type { AppContext } from './context.ts';
import type { Db } from './db/db.ts';
import { accessibleWorkspaces } from './authz.ts';
import type { Principal, Role } from './auth/principal.ts';
import { wantDesks } from './models/desk.ts';
import { addComment, wantMentioned, MENTION_TOKEN, mentionTokens, onDocument, onRecord, resolveComment, updateComment, type Actor, type CommentRow, type CommentSubject, type NewComment } from './comments.ts';
import { recordUrl, requireDecision } from './decisions/read.ts';
import { refOf } from './decisions/repo.ts';
import { notifyPerson } from './notify/notify.ts';
import { badRequest } from './http.ts';
import { peopleByAddress } from './auth/people.ts';
import { normalAddress } from './auth/address.ts';
import { followersOf, threadPeople } from './note-followers.ts';
import { askSproutFromComment, type CommentPlace } from './sprout/comment-ask.ts';

export interface Person {
  readonly id: string;
  readonly label: string;
  readonly email: string | null;
}

/** A document a comment lives on, for the deep link and the notification's words. */
export interface DocumentMentionScope {
  readonly workspace: { readonly id: string; readonly slug: string };
  readonly document: { readonly id: string; readonly slug: string; readonly name: string };
}

/** A record a comment lives on, in the workspace that holds its registry. */
export interface RecordMentionScope {
  readonly workspace: { readonly id: string; readonly slug: string };
  readonly record: { readonly id: string; readonly ref: string; readonly title: string };
}

/** Where a comment lives. */
export type MentionScope = DocumentMentionScope | RecordMentionScope;

export const subjectOf = (scope: MentionScope): CommentSubject => ('record' in scope ? onRecord(scope.record.id) : onDocument(scope.document.id));

/** The record a citation names, as a place comments live, with the caller holding `role` in its registry's workspace. */
export async function recordMentionScope(ctx: AppContext, p: Principal, ref: string, role: Role): Promise<RecordMentionScope> {
  const { row, workspace } = await requireDecision(ctx, p, ref, role);
  return { workspace: { id: row.workspace_id, slug: workspace }, record: { id: row.id, ref: refOf(row), title: row.title } };
}

/** What the comment is on, in the words a notice uses. */
export const scopeName = (scope: MentionScope): string => ('record' in scope ? `${scope.record.ref} ${scope.record.title}` : scope.document.name);

/** A text with each `<@id>` written as `@Name`, for mail and for agents. */
export function renderMentions(text: string, labels: ReadonlyMap<string, string>): string {
  return text.replace(MENTION_TOKEN, (_, id: string) => `@${labels.get(id) ?? id}`);
}

/**
 * Everyone who may read documents in the workspace: its owner, people
 * granted it, members of teams granted it, everyone when the organization
 * is granted it, and Platform admins. Disabled people are left out.
 */
export async function documentReaders(db: Db, orgId: string, workspaceId: string): Promise<Person[]> {
  return db.query<Person>(
    `select u.id, coalesce(u.display_name, u.subject) as label, u.email
       from users u
      where u.org_id = $1 and u.disabled_at is null and (
        u.system_role = 'platform'
        or exists (select 1 from workspaces w where w.id = $2 and w.owner_user_id = u.id)
        or exists (select 1 from grants g where g.workspace_id = $2 and (
             (g.subject_kind = 'org' and g.subject_id = u.org_id)
          or (g.subject_kind = 'user' and g.subject_id = u.id)
          or (g.subject_kind = 'team' and exists (select 1 from team_members m where m.team_id = g.subject_id and m.user_id = u.id)))))
      order by label`,
    [orgId, workspaceId],
  );
}

/**
 * The text with every mention as `<@id>` and the ids it names; throws 400
 * naming each mention that is not someone who may read the document.
 */
export async function prepareMentions(db: Db, orgId: string, workspaceId: string, text: string): Promise<{ text: string; ids: string[] }> {
  const tokens = mentionTokens(text);
  if (!tokens.length) return { text, ids: [] };
  const readers = await documentReaders(db, orgId, workspaceId);
  const byId = new Map(readers.map((r) => [r.id, r]));
  const byAddress = await peopleByAddress(db, orgId, tokens);
  const resolved = new Map<string, string>();
  const refused: string[] = [];
  for (const t of tokens) {
    const person = byId.get(t) ?? byId.get(byAddress.get(normalAddress(t) ?? '') ?? '');
    if (person) resolved.set(t, person.id);
    else refused.push(t);
  }
  if (refused.length) {
    const ids = refused.map((t) => byAddress.get(normalAddress(t) ?? '') ?? t);
    const known = new Map((await db.query<{ id: string; label: string }>('select id, coalesce(display_name, subject) as label from users where org_id = $1 and id = any($2::text[])', [orgId, ids])).map((k) => [k.id, k.label]));
    const name = (t: string): string => known.get(byAddress.get(normalAddress(t) ?? '') ?? t) ?? t;
    throw badRequest(`cannot mention ${refused.map(name).join(', ')}: only people who can read what the comment is on can be mentioned`, { refused });
  }
  return { text: text.replace(MENTION_TOKEN, (_, t: string) => `<@${resolved.get(t)}>`), ids: [...new Set(resolved.values())] };
}

export interface Mentioned {
  readonly comment: CommentRow;
  /** People this write mentioned for the first time on the comment; each was notified. */
  readonly notified: readonly string[];
  /** Settles when every email has been sent or has failed; never rejects. */
  readonly delivery: Promise<void>;
}

/** What was sent: it settles when every email has gone or has failed, and never rejects. */
type Sent = Pick<Mentioned, 'delivery'>;

/** Adds a comment, records whom it mentions, and tells each of them; `heard` hears of it another way. */
export async function postComment(ctx: AppContext, actor: Actor, scope: MentionScope, input: NewComment, heard: readonly string[] = []): Promise<Mentioned> {
  const { text, ids } = await prepareMentions(ctx.db, actor.orgId, scope.workspace.id, input.text);
  const comment = await addComment(ctx.db, ctx.log, actor, subjectOf(scope), { ...input, text });
  const told = await syncMentions(ctx, actor, scope, comment, ids);
  const news = await tellFollowers(ctx, actor, scope, comment, [...ids, ...heard]);
  await askSproutFromComment(ctx, actor, comment, placeOf(ctx.config.PUBLIC_URL, scope, comment));
  return { ...told, delivery: Promise.all([told.delivery, news.delivery]).then(() => undefined) };
}

/** Settles a comment's thread, or opens it again, and tells whoever began it what came of it. */
export async function settleComment(ctx: AppContext, actor: Actor, scope: MentionScope, id: string, input: { readonly resolved: boolean; readonly note?: string | undefined }): Promise<Mentioned> {
  const comment = await resolveComment(ctx.db, ctx.log, actor, subjectOf(scope), id, input.resolved, input.note);
  if (!input.resolved || !comment.author_user_id) return { comment, notified: [], delivery: Promise.resolve() };
  return { comment, notified: [], ...(await tell(ctx, actor, scope, comment, [comment.author_user_id], (by) => `${by} settled your note on ${scopeName(scope)}`, comment.settled ?? 'It is settled.')) };
}

/** Tells the people a new comment reaches: everyone in its thread for an answer, else whoever follows the place. Those it names hear that instead. */
async function tellFollowers(ctx: AppContext, actor: Actor, scope: MentionScope, comment: CommentRow, named: readonly string[]): Promise<Sent> {
  const readers = new Set((await documentReaders(ctx.db, actor.orgId, scope.workspace.id)).map((r) => r.id));
  const people = comment.reply_to ? (await threadPeople(ctx.db, comment.reply_to)).filter((u) => readers.has(u)) : await followersOf(ctx.db, subjectOf(scope), readers);
  return tell(ctx, actor, scope, comment, people.filter((u) => !named.includes(u)), (by) => (comment.reply_to ? `${by} answered a note on ${scopeName(scope)}` : `${by} wrote a note on ${scopeName(scope)}`), comment.text);
}

/** Puts the comment's news in each person's inbox, and never the actor's own. */
async function tell(ctx: AppContext, actor: Actor, scope: MentionScope, comment: CommentRow, people: readonly string[], title: (by: string) => string, text: string): Promise<Sent> {
  const to = [...new Set(people)].filter((u) => u !== actor.userId);
  if (!to.length) return { delivery: Promise.resolve() };
  const labels = await userLabels(ctx.db, [actor.userId, ...mentionTokens(text)]);
  const body = renderMentions(text, labels).slice(0, 2000);
  const link = commentLink(ctx.config.PUBLIC_URL, scope, comment);
  const sent = await Promise.all(to.map((userId) => notifyPerson(ctx, { orgId: actor.orgId, workspaceId: scope.workspace.id, userId, kind: 'note', title: title(labels.get(actor.userId) ?? 'Someone'), body, link })));
  return { delivery: Promise.all(sent.map((n) => n.delivery)).then(() => undefined) };
}

/** Where a comment is, as Sprout is told of it. */
function placeOf(publicUrl: string, scope: MentionScope, comment: CommentRow): CommentPlace {
  const link = commentLink(publicUrl, scope, comment);
  if ('record' in scope) return { title: `record ${scope.record.ref} (${scope.record.title})`, address: scope.record.ref, names: `record: ${scope.record.ref}`, link, space: scope.workspace.id };
  return { title: scope.document.name, address: `${scope.workspace.slug}/${scope.document.slug}`, names: `workspace: ${scope.workspace.slug}, document: ${scope.document.slug}`, link, space: scope.workspace.id };
}

/** Changes a comment's text; only people it did not mention before are told. */
export async function editComment(ctx: AppContext, actor: Actor, scope: MentionScope, id: string, input: string): Promise<Mentioned> {
  const { text, ids } = await prepareMentions(ctx.db, actor.orgId, scope.workspace.id, input);
  const comment = await updateComment(ctx.db, ctx.log, actor, subjectOf(scope), id, text);
  return syncMentions(ctx, actor, scope, comment, ids);
}

/** The page and hash that open a comment's view with its first box selected and its note open, or the record's page at its note. */
export function commentLink(publicUrl: string, scope: MentionScope, comment: Pick<CommentRow, 'id' | 'reply_to' | 'view_id' | 'targets'>): string {
  if ('record' in scope) return `${publicUrl}${recordUrl(scope.workspace.slug, scope.record.ref)}#note-${comment.reply_to ?? comment.id}`;
  const note = `?note=${encodeURIComponent(comment.reply_to ?? comment.id)}`;
  const page = `${publicUrl}/w/${encodeURIComponent(scope.workspace.slug)}/${encodeURIComponent(scope.document.slug)}`;
  if (!comment.view_id) return page;
  const box = comment.targets[0];
  return `${page}#${encodeURIComponent(comment.view_id)}${box ? `/${encodeURIComponent(box)}` : ''}${note}`;
}

async function syncMentions(ctx: AppContext, actor: Actor, scope: MentionScope, comment: CommentRow, ids: readonly string[]): Promise<Mentioned> {
  const before = new Set((await ctx.db.query<{ user_id: string }>('select user_id from comment_mentions where comment_id = $1', [comment.id])).map((r) => r.user_id));
  const fresh = ids.filter((id) => !before.has(id));
  await ctx.db.query('delete from comment_mentions where comment_id = $1 and not (user_id = any($2::text[]))', [comment.id, [...ids]]);
  for (const id of fresh) await ctx.db.query('insert into comment_mentions (comment_id, user_id, org_id, document_id, decision_id) values ($1, $2, $3, $4, $5) on conflict do nothing', [comment.id, id, actor.orgId, comment.document_id, comment.decision_id]);
  // A mention dropped leaves a Desk as a new one joins one.
  await wantDesks(ctx.db, actor.orgId, [...before].filter((u) => u !== actor.userId));
  await wantMentioned(ctx.db, actor, comment.id);
  const told = fresh.filter((id) => id !== actor.userId);
  if (!told.length) return { comment, notified: [], delivery: Promise.resolve() };
  const labels = await userLabels(ctx.db, [actor.userId, ...ids]);
  const author = labels.get(actor.userId) ?? 'Someone';
  const link = commentLink(ctx.config.PUBLIC_URL, scope, comment);
  const body = renderMentions(comment.text, labels).slice(0, 2000);
  const deliveries: Promise<void>[] = [];
  for (const userId of told) {
    const n = await notifyPerson(ctx, { orgId: actor.orgId, workspaceId: scope.workspace.id, userId, kind: 'mention', title: `${author} mentioned you in ${scopeName(scope)}`, body, link });
    deliveries.push(n.delivery);
  }
  ctx.log.info('mention.notified', { commentId: comment.id, documentId: comment.document_id, recordId: comment.decision_id, people: told.length });
  ctx.metrics.mentions.add(told.length, { surface: actor.surface });
  return { comment, notified: told, delivery: Promise.all(deliveries).then(() => undefined) };
}

/** Display name or subject per user id. */
export async function userLabels(db: Db, ids: readonly (string | null)[]): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((id): id is string => id !== null))];
  if (!wanted.length) return new Map();
  const rows = await db.query<{ id: string; label: string }>('select id, coalesce(display_name, subject) as label from users where id = any($1::text[])', [wanted]);
  return new Map(rows.map((r) => [r.id, r.label]));
}

export interface MentionItem {
  readonly commentId: string;
  readonly text: string;
  readonly author: string | null;
  readonly authorLabel: string | null;
  readonly workspace: string;
  /** The document's slug; null for a comment on a record. */
  readonly document: string | null;
  /** The name of what the comment is on: the document's name, or the record's citation and title. */
  readonly documentName: string;
  /** The record's citation; null for a comment on a document. */
  readonly record: string | null;
  readonly view: string | null;
  readonly targets: readonly string[];
  readonly resolved: boolean;
  readonly link: string;
  readonly createdAt: Date;
}

interface MentionRow {
  readonly comment_id: string;
  readonly reply_to: string | null;
  readonly created_at: Date;
  readonly text: string;
  readonly view_id: string | null;
  readonly targets: readonly string[];
  readonly resolved_at: Date | null;
  readonly author_user_id: string | null;
  readonly workspace_id: string;
  readonly workspace_slug: string;
  readonly document_id: string | null;
  readonly document_slug: string | null;
  readonly document_name: string | null;
  readonly decision_id: string | null;
  readonly prefix: string | null;
  readonly number: number | null;
  readonly decision_title: string | null;
}

/** Where the person was mentioned, newest first, in documents and records they may still read; the text names people, not ids. */
export async function listMentions(ctx: AppContext, p: Principal, limit = 50, range: { readonly after: Date | null; readonly before: Date | null } = { after: null, before: null }, skip = 0): Promise<MentionItem[]> {
  const readable = new Set((await accessibleWorkspaces(ctx.db, p)).map((w) => w.id));
  const rows = await ctx.db.query<MentionRow>(
    `select m.comment_id, m.created_at, c.text, c.view_id, c.targets, (select r.resolved_at from comments r where r.id = coalesce(c.reply_to, c.id)) as resolved_at, c.author_user_id, c.reply_to,
            w.id as workspace_id, w.slug as workspace_slug, d.id as document_id, d.slug as document_slug, d.name as document_name,
            r.id as decision_id, g.prefix, r.number, r.title as decision_title
       from comment_mentions m
       join comments c on c.id = m.comment_id
       left join documents d on d.id = m.document_id
       left join decisions r on r.id = m.decision_id
       left join decision_registries g on g.id = r.registry_id
       join workspaces w on w.id = coalesce(d.workspace_id, g.workspace_id)
      where m.user_id = $1 and ($3::timestamptz is null or m.created_at >= $3) and ($4::timestamptz is null or m.created_at < $4)
      order by m.created_at desc
      limit $2 offset $5`,
    [p.userId, Math.min(Math.max(limit, 1), 201), range.after, range.before, skip],
  );
  const kept = rows.filter((r) => readable.has(r.workspace_id));
  const labels = await userLabels(ctx.db, kept.flatMap((r) => [r.author_user_id, ...mentionTokens(r.text)]));
  return kept.map((r) => {
    const workspace = { id: r.workspace_id, slug: r.workspace_slug };
    const ref = r.decision_id && r.prefix !== null && r.number !== null ? refOf({ prefix: r.prefix, number: r.number }) : null;
    const scope: MentionScope = ref ? { workspace, record: { id: r.decision_id!, ref, title: r.decision_title ?? '' } } : { workspace, document: { id: r.document_id ?? '', slug: r.document_slug ?? '', name: r.document_name ?? '' } };
    return {
      commentId: r.comment_id,
      text: renderMentions(r.text, labels),
      author: r.author_user_id,
      authorLabel: r.author_user_id ? labels.get(r.author_user_id) ?? null : null,
      workspace: r.workspace_slug,
      document: ref ? null : r.document_slug,
      documentName: scopeName(scope),
      record: ref,
      view: r.view_id,
      targets: r.targets,
      resolved: r.resolved_at !== null,
      link: commentLink(ctx.config.PUBLIC_URL, scope, { ...r, id: r.comment_id }),
      createdAt: r.created_at,
    };
  });
}
