/**
 * An edit proposed in a comment (VAN-3048): an agent, or a person, answers
 * a thread with the exact words to change and what to say instead, and
 * someone who may write the thing accepts it in one act. Accepting makes
 * the change as them, through the same patch every door uses, and settles
 * the thread. Nothing changes until then.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { peopleByAddress } from '../auth/people.ts';
import { normalAddress } from '../auth/address.ts';
import { audit } from '../audit.ts';
import { announce, commentOn, threadOf, wantMentioned, type Actor, type CommentRow, type ProposedEdit } from '../comments.ts';
import { headVersion, type DocumentRow } from '../documents/repo.ts';
import { loadStored } from '../documents/model.ts';
import { badRequest, forbidden, HttpError, notFound } from '../http.ts';
import { commentLink, documentReaders, scopeName, settleComment, subjectOf, userLabels, type MentionScope } from '../mentions.ts';
import { notifyPerson } from '../notify/notify.ts';
import { parseAddress } from '../text/address.ts';
import { patch } from '../text/change.ts';
import { markdownEdit } from '../text/edit-text.ts';
import { KEPT_RECORD } from '../text/record-text.ts';
import { readThing } from '../text/things.ts';
import { maybe } from '../db/db.ts';

/** The text the edit changes, by its address. */
function addressOf(scope: MentionScope, page: string | undefined): string {
  if ('record' in scope) return scope.record.ref;
  return `${scope.workspace.slug}/${scope.document.slug}${page === undefined ? '' : `/${page}`}`;
}

/** The file a view's words are in: a page's or a deck's own; none for a picture, whose words are the document's own text. */
async function fileOf(ctx: AppContext, documentId: string, view: string | null): Promise<string | undefined> {
  const doc = view === null ? undefined : await maybe<DocumentRow>(ctx.db, 'select * from documents where id = $1', [documentId]);
  const head = doc && (await headVersion(ctx.db, doc));
  const v = head ? loadStored(head.yaml, head.imports).model?.views.find((x) => x.id === view) : undefined;
  return v && (v.kind === 'doc' || v.kind === 'deck') ? v.file : undefined;
}

/** The edit as it is kept, checked against the text as it stands: its old words must be there, once. `on` is the thread it answers, or the view it is about. */
export async function readyEdit(ctx: AppContext, p: Principal, scope: MentionScope, on: { readonly replyTo?: string | undefined; readonly view?: string | undefined }, edit: ProposedEdit): Promise<ProposedEdit> {
  if (edit.old === edit.new) throw badRequest('the edit changes nothing: old and new are the same');
  if ('record' in scope && edit.page !== undefined) throw badRequest('a record has no pages; an edit to one takes old and new');
  const view = on.replyTo ? (await threadOf(ctx.db, subjectOf(scope), on.replyTo)).view_id : (on.view ?? null);
  const page = 'record' in scope ? undefined : (edit.page ?? (await fileOf(ctx, scope.document.id, view)));
  const address = addressOf(scope, page);
  const { text } = await readThing(ctx, p, parseAddress(address));
  markdownEdit(text, { address, old: edit.old, new: edit.new }, undefined, address, '', 'record' in scope ? KEPT_RECORD : undefined);
  return { ...(page === undefined ? {} : { page }), old: edit.old, new: edit.new };
}

/** Whoever answers for the thing, who is asked for a yes to an edit; none when they are the one who proposed it, or cannot read it. */
export async function ownerToAsk(ctx: AppContext, actor: Actor, scope: MentionScope): Promise<string | undefined> {
  const row = 'record' in scope ? await maybe<{ owner: string | null }>(ctx.db, 'select owner from decisions where id = $1', [scope.record.id]) : await maybe<{ owner: string | null }>(ctx.db, 'select created_by as owner from documents where id = $1', [scope.document.id]);
  const named = row?.owner;
  const owner = named && 'record' in scope ? (await peopleByAddress(ctx.db, actor.orgId, [named])).get(normalAddress(named) ?? '') : named;
  return owner && owner !== actor.userId && (await documentReaders(ctx.db, actor.orgId, scope.workspace.id)).some((r) => r.id === owner) ? owner : undefined;
}

/** Tells whoever answers for the thing that an edit waits for their yes. */
export async function tellOwner(ctx: AppContext, actor: Actor, scope: MentionScope, owner: string, c: CommentRow & { readonly edit: ProposedEdit }): Promise<void> {
  const by = (await userLabels(ctx.db, [actor.userId])).get(actor.userId) ?? 'Someone';
  await notifyPerson(ctx, { orgId: actor.orgId, workspaceId: scope.workspace.id, userId: owner, kind: 'question', title: `${by} proposed an edit to ${scopeName(scope)}`, body: `From: ${c.edit.old}\nTo: ${c.edit.new}`.slice(0, 2000), link: commentLink(ctx.config.PUBLIC_URL, scope, c) });
}

/** Accepts or declines the edit a comment proposes. An accepted one is saved as its accepter's change and settles the thread. */
export async function ruleEdit(ctx: AppContext, p: Principal, actor: Actor, scope: MentionScope, id: string, accept: boolean): Promise<CommentRow> {
  if (p.agent) throw forbidden('a person accepts or declines an edit proposed in a comment');
  const on = subjectOf(scope);
  const c = await commentOn(ctx.db, on, id);
  if (!c) throw notFound('comment');
  if (!c.edit) throw badRequest('this comment proposes no edit');
  // Taken first, so two people who press at once make one change.
  const [taken] = await ctx.db.query<{ id: string }>("update comments set edit_state = $2, edit_by = $3, edit_at = now() where id = $1 and edit_state = 'open' returning id", [id, accept ? 'accepted' : 'declined', p.userId]);
  if (!taken) throw new HttpError(409, `this edit was already ${(await commentOn(ctx.db, on, id))?.edit_state ?? 'ruled on'}`);
  let came = 'The edit was accepted';
  if (accept) {
    const reopen = () => ctx.db.query("update comments set edit_state = 'open', edit_by = null, edit_at = null where id = $1", [id]);
    try {
      const [r] = await patch(ctx, p, [{ address: addressOf(scope, c.edit.page), old: c.edit.old, new: c.edit.new }], { message: `Accepted an edit proposed in a comment: ${c.text.replace(/\s+/g, ' ').slice(0, 160)}`, surface: p.surface });
      if (r?.status !== 'saved' && r?.status !== 'unchanged') throw new HttpError(409, `the edit was not made: ${r?.message ?? 'nothing was saved'}`);
      // A record's words are changed by those who decide it; from anyone else the edit waits on them as a revision (VAN-3087).
      if (r.message.startsWith('proposed a revision')) came = 'The edit waits on those who decide the record';
    } catch (err) {
      await reopen();
      throw err;
    }
  }
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: actor.who, what: accept ? 'comment.edit.accept' : 'comment.edit.decline', surface: p.surface, target: `${on.kind === 'document' ? 'document' : 'decision'}:${on.id}`, details: { commentId: id } });
  if (accept) await settleComment(ctx, actor, scope, id, { resolved: true, note: came });
  else {
    await announce(ctx.db, on);
    await wantMentioned(ctx.db, actor, c.reply_to ?? id);
  }
  return (await commentOn(ctx.db, on, id))!;
}
