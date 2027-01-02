/** A comment everyone reads, as a request sends it, on its part of the thing, with the edit it proposes: the one way every route and tool writes one. */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { COMMENT_MAX, COMMENT_TARGETS, COMMENT_TEXT, commentKey, type Actor, type ProposedEdit } from '../comments.ts';
import { badRequest } from '../http.ts';
import { keepFirst, plainText } from '../writing/words-door.ts';
import { postComment, scopeName, subjectOf, type Mentioned, type MentionScope } from '../mentions.ts';
import { OUTCOME_MAX } from '../tracking/note-events.ts';
import { SPROUT_AGENT } from '../sprout/agent.ts';
import { conversationOfRun } from '../sprout/answer-back.ts';
import { Passage, Shared } from './anchor.ts';
import { ownerToAsk, readyEdit, tellOwner } from './edits.ts';
import type { SharedAnchor } from './locate.ts';
import { placeComment, placeQuote, type Placed } from './places.ts';

export const Edit = z.object({ old: z.string().min(1).max(8_000), new: z.string().max(8_000), page: z.string().min(1).max(300).optional() }).strict();
export const EDIT_BODY = 'optional: a change to the text it is on, { old, new, page }, that someone who may write it accepts in one act; old is the text as it stands, there once, and page the file, when it is not the one the thread is on';

export const DocumentComment = z.object({ text: COMMENT_TEXT, view: z.string().min(1).optional(), targets: COMMENT_TARGETS, replyTo: z.string().optional(), anchor: Shared.optional(), edit: Edit.optional() });
/** A record has no view or boxes: a body that names them is refused, not read past. */
export const RecordComment = z.object({ text: COMMENT_TEXT, replyTo: z.string().optional(), anchor: Passage.optional(), edit: Edit.optional() }).strict();
/** Settling a thread, or opening it again; `note` says what came of it. */
export const Settle = z.object({ resolved: z.boolean().default(true), note: z.string().max(OUTCOME_MAX).optional() });
export const SETTLE_BODY = { resolved: 'true or false', note: 'optional: what came of it, in a line, which stays in sight when the thread folds away; whoever began it is told' };

export interface SharedInput {
  readonly text: string;
  readonly view?: string | undefined;
  readonly targets?: readonly string[] | undefined;
  readonly replyTo?: string | undefined;
  readonly anchor?: SharedAnchor | undefined;
  /** The passage it is on, by its words alone, as an agent names one. */
  readonly quote?: string | undefined;
  readonly edit?: ProposedEdit | undefined;
}

/** What a posted comment answers: it, and what the hub said of an agent's words it put plainer. */
export interface Posted extends Mentioned {
  readonly said: string;
}

export async function postShared(ctx: AppContext, p: Principal, actor: Actor, scope: MentionScope, input: SharedInput): Promise<Posted> {
  const on = subjectOf(scope);
  if (input.replyTo && (input.anchor || input.quote !== undefined)) throw badRequest('a reply sits where its thread does; leave the part out');
  // A comment on boxes is on that part of its view, however it named them.
  const anchor: SharedAnchor | undefined = input.anchor ?? (on.kind === 'document' && input.targets?.length && input.view ? { kind: 'box', view: input.view, ids: [...new Set(input.targets)], names: [] } : undefined);
  const view = anchor && anchor.kind !== 'passage' ? anchor.view : input.view;
  if (input.view !== undefined && view !== input.view) throw badRequest(`the part is in view ${view}, and the comment names ${input.view}`);
  if (on.kind === 'document' && (anchor?.kind === 'passage' || input.quote !== undefined) && view === undefined) throw badRequest('a comment on a passage names its page in view');
  const part: Placed | undefined = input.replyTo ? undefined : input.quote !== undefined ? await placeQuote(ctx, on, view, input.quote) : anchor && (await placeComment(ctx, on, view, anchor));
  const edit = input.edit && (await readyEdit(ctx, p, scope, { replyTo: input.replyTo, view }, input.edit));
  // What one of the person's own chats with Sprout writes is Sprout's, whatever machine it runs on.
  const chat = actor.agent ? await conversationOfRun(ctx.db, p.orgId, p.run) : undefined;
  const by: Actor = chat && !chat.works ? { ...actor, agent: SPROUT_AGENT.id } : actor;
  const owner = edit && (await ownerToAsk(ctx, by, scope));
  // Whoever is asked for a yes to the edit hears that, and not that there is a note too.
  const plain = await plainText(ctx, p, `comment:${on.id}`, { is: 'A comment', text: input.text, max: COMMENT_MAX, lines: true }, scopeName(scope));
  const posted = await postComment(ctx, by, scope, { text: plain.text, viewId: view, targets: anchor?.kind === 'box' ? anchor.ids : input.targets, replyTo: input.replyTo, part, edit }, owner ? [owner] : []);
  await keepFirst(ctx, p.orgId, commentKey(posted.comment.id), plain.was);
  if (owner) await tellOwner(ctx, by, scope, owner, { ...posted.comment, edit });
  return { ...posted, said: plain.said };
}
