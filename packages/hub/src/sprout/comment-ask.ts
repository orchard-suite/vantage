/**
 * `@Sprout` in a comment (VAN-5042 point 1, VAN-5021): the hub opens a
 * conversation for the comment's author, about the comment, and sends it
 * the comment's words. Sprout answers as a reply under it, with the hub's
 * own comment tool, so the answer is made as that person and reaches no
 * further than they do, and is kept on the thing as any reply is. A comment
 * an agent wrote never calls Sprout, so an answer cannot call it again.
 */
import type { AppContext } from '../context.ts';
import { pickModel } from './model-pick.ts';
import { maybe, type Db } from '../db/db.ts';
import type { CommentRow } from '../comments.ts';
import { anchorLabel } from '../page-comments/contract.ts';
import type { About } from './contract.ts';
import { advance } from './hosted.ts';
import { placeOfPerson } from './start.ts';
import { append, createConversation, enqueue } from './store.ts';

/** A comment calls Sprout when it names it as a word: `@Sprout`, in any case, never inside an address. */
export const CALLS_SPROUT = /(^|[^\w.<@])@sprout\b(?![@.\w])/i;

/** How the conversation a comment opened is kept: its one chat, by the comment. */
const askedBy = (comment: string): string => `comment:${comment}`;

/** How a comment that called Sprout stands: whether an answer is still on its way, and the chat it opened, for the person who asked. */
export interface Asked {
  readonly coming: boolean;
  readonly chat?: string;
}

/** Which of these comments called Sprout, and how each stands now. */
export async function askedOf(db: Db, reader: { readonly orgId: string; readonly userId: string }, rows: readonly Pick<CommentRow, 'id' | 'text' | 'agent'>[]): Promise<Map<string, Asked>> {
  const calls = rows.filter((c) => !c.agent && CALLS_SPROUT.test(c.text)).map((c) => askedBy(c.id));
  if (!calls.length) return new Map();
  const found = await db.query<{ id: string; user_id: string; about_key: string; coming: boolean }>(
    `select c.id, c.user_id, c.about_key, c.state = 'working' or exists (select 1 from sprout_queue q where q.conversation_id = c.id and q.state in ('queued', 'taken')) as coming
       from sprout_conversations c where c.org_id = $1 and c.about_key = any($2::text[])`,
    [reader.orgId, calls],
  );
  return new Map(found.map((f) => [f.about_key.slice(askedBy('').length), { coming: f.coming, ...(f.user_id === reader.userId ? { chat: `/sprout/${f.id}` } : {}) }]));
}

/** The comment as Sprout is told of it. */
export interface CommentPlace {
  /** What the comment is on, as a person says it: the Orders diagram, record SHOP-2001. */
  readonly title: string;
  /** The address of what the comment is on: a document, or a record's key. */
  readonly address: string;
  /** How the hub's comment tool names it: `workspace: shop, document: orders`, or `record: SHOP-2001`. */
  readonly names: string;
  readonly link: string;
  /** The space that holds what the comment is on, by id: the conversation is kept there. */
  readonly space: string;
}

/** The comment that called Sprout, as facts: where it is, and where a reply to it is kept. */
export function commentAbout(c: Pick<CommentRow, 'id' | 'text' | 'reply_to' | 'view_id' | 'targets'>, at: CommentPlace, thread: Pick<CommentRow, 'anchor' | 'place'>): About {
  const on = [c.view_id ? `view ${c.view_id}` : '', c.targets.length ? `boxes ${c.targets.join(', ')}` : ''].filter(Boolean).join(', ');
  const part = thread.anchor && thread.anchor.kind !== 'box' ? `${anchorLabel(thread.anchor)}${thread.anchor.kind === 'slide' && thread.anchor.words ? `: ${thread.anchor.words}` : ''}` : undefined;
  return {
    href: at.link,
    title: `a comment on ${at.title}`,
    text: [
      `The person wrote a comment on ${at.title} (${at.address}${on ? `, ${on}` : ''}) that calls you, comment ${c.id}${c.reply_to ? `, in the thread of comment ${c.reply_to}` : ''}. Its words are their message below.`,
      ...(part ? ['', `The thread is on ${thread.anchor!.kind === 'passage' ? 'this passage' : 'this part'}${thread.place === 'changed' ? ', which has changed since' : ''}: ${JSON.stringify(part)}.`] : []),
      '',
      `They read the comment's thread, not this conversation. A reply in the thread is vantage_comment with ${at.names}, reply_to: ${c.reply_to ?? c.id}; everyone who reads ${at.title} reads it. A change to the words goes in that reply as edit, { old, new }, with old as vantage_read gives it: whoever may write ${at.title} accepts it there in one act, and it is made as their change. A comment that asks for a change asks for that edit; making the change with a patch skips their yes.`,
    ].join('\n'),
  };
}

/**
 * Opens a conversation for the comment's author, where a conversation of
 * theirs that names no place runs (start.ts), and sends it the comment,
 * when the comment calls Sprout and a person wrote it. Answers the
 * conversation's id, or none: where Sprout has no place for them, the
 * comment stays as it is.
 */
export async function askSproutFromComment(ctx: AppContext, author: { readonly orgId: string; readonly userId: string; readonly agent?: string | undefined }, c: CommentRow, at: CommentPlace): Promise<string | undefined> {
  if (author.agent || !CALLS_SPROUT.test(c.text)) return undefined;
  const owner = { orgId: author.orgId, userId: author.userId };
  const found = await placeOfPerson(ctx, owner);
  if (!found) return undefined;
  const { p, place } = found;
  const row = await createConversation(ctx.db, owner, (await pickModel(ctx, p, { template: place.template?.name })).model, place.host, place.template?.name, undefined, undefined, askedBy(c.id), at.space);
  await append(ctx.db, row.id, [{ kind: 'about', about: commentAbout(c, at, c.reply_to ? ((await maybe<CommentRow>(ctx.db, 'select * from comments where id = $1', [c.reply_to])) ?? c) : c) }]);
  await enqueue(ctx.db, row.id, c.text);
  // Its host hears it now.
  await advance(ctx, row.id);
  ctx.log.info('sprout.comment.asked', { conversationId: row.id, commentId: c.id });
  return row.id;
}
