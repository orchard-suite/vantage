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
import type { CommentRow } from '../comments.ts';
import type { About } from './contract.ts';
import { sproutConfigured } from './credential.ts';
import { advance } from './hosted.ts';
import { placeOfPerson } from './start.ts';
import { append, createConversation, enqueue } from './store.ts';

/** A comment calls Sprout when it names it as a word: `@Sprout`, in any case, never inside an address. */
export const CALLS_SPROUT = /(^|[^\w.<@])@sprout\b(?![@.\w])/i;

/** The comment as Sprout is told of it. */
export interface CommentPlace {
  /** What the comment is on, as a person says it: the Orders diagram, record SHOP-2001. */
  readonly title: string;
  /** The address of what the comment is on: a document, or a record's key. */
  readonly address: string;
  /** How the hub's comment tool names it: `workspace: shop, document: orders`, or `record: SHOP-2001`. */
  readonly names: string;
  readonly link: string;
}

/** The comment that called Sprout, as facts: where it is, and where a reply to it is kept. */
export function commentAbout(c: Pick<CommentRow, 'id' | 'text' | 'reply_to' | 'view_id' | 'targets'>, at: CommentPlace): About {
  const on = [c.view_id ? `view ${c.view_id}` : '', c.targets.length ? `boxes ${c.targets.join(', ')}` : ''].filter(Boolean).join(', ');
  return {
    href: at.link,
    title: `a comment on ${at.title}`,
    text: [
      `The person wrote a comment on ${at.title} (${at.address}${on ? `, ${on}` : ''}) that calls you, comment ${c.id}${c.reply_to ? `, in the thread of comment ${c.reply_to}` : ''}. Its words are their message below.`,
      '',
      `They read the comment's thread, not this conversation. A reply in the thread is vantage_comment with ${at.names}, reply_to: ${c.reply_to ?? c.id}; everyone who reads ${at.title} reads it.`,
    ].join('\n'),
  };
}

/**
 * Opens a conversation for the comment's author, where a conversation of
 * theirs that names no place runs (start.ts), and sends it the comment,
 * when the comment calls Sprout and a person wrote it. Answers the
 * conversation's id, or none: where Sprout runs nowhere for them, as in a
 * hub with no model and no sandbox for them, the comment stays as it is.
 */
export async function askSproutFromComment(ctx: AppContext, author: { readonly orgId: string; readonly userId: string; readonly agent?: string | undefined }, c: CommentRow, at: CommentPlace): Promise<string | undefined> {
  if (author.agent || !CALLS_SPROUT.test(c.text)) return undefined;
  const owner = { orgId: author.orgId, userId: author.userId };
  const found = await placeOfPerson(ctx, owner);
  if (!found || (found.place.host === undefined && !sproutConfigured(ctx.config))) return undefined;
  const { p, place } = found;
  const row = await createConversation(ctx.db, owner, (await pickModel(ctx, p, { template: place.template?.name })).model, place.host, place.template?.name);
  await append(ctx.db, row.id, [{ kind: 'about', about: commentAbout(c, at) }]);
  await enqueue(ctx.db, row.id, c.text);
  // A host hears it now; the hub's own engine wakes on the message.
  await advance(ctx, row.id);
  ctx.log.info('sprout.comment.asked', { conversationId: row.id, commentId: c.id });
  return row.id;
}
