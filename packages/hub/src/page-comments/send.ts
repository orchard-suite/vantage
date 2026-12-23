/**
 * Send (VAN-5068 point 6): every comment a person holds on a page goes to a
 * Sprout conversation as one message. Each comment's pictures are copied
 * into the conversation as the message's files, named for their comment;
 * the drafts are sealed into a numbered batch, which keeps what came of
 * each comment. Their own copies stay in the person's store while any
 * comment names them.
 */
import type { AppContext } from '../context.ts';
import { HttpError } from '../http.ts';
import { cannot } from '../sprout/abilities.ts';
import { keepAttachment } from '../sprout/attachments.ts';
import type { SproutAttachment } from '../sprout/contract.ts';
import { PICTURES_PER_BATCH, type SentBatch } from './contract.ts';
import { draftsOn, pictureKey, sealBatch, type Who } from './store.ts';
import { batchMessage, pictureName } from './text.ts';

export interface SentComments {
  readonly batch: SentBatch;
  readonly text: string;
  readonly attachments: readonly SproutAttachment[];
}

/** Seals a page's drafts for a conversation and answers the message that carries them; refused when the page holds none, more pictures than one message takes, or pictures where the conversation's place takes no `files`. */
export async function sendComments(ctx: AppContext, who: Who, conversation: { readonly id: string; readonly host: string }, files: boolean, page: string, note: string | undefined): Promise<SentComments> {
  const drafts = await draftsOn(ctx.db, who.userId, page);
  if (!drafts.length) throw new HttpError(409, 'this page holds no comments to send');
  const pictures = drafts.reduce((n, d) => n + d.pictures.length, 0);
  if (pictures > PICTURES_PER_BATCH) throw new HttpError(409, `one send carries up to ${PICTURES_PER_BATCH} pictures, and these comments hold ${pictures}; remove some first`);
  if (pictures && !files) throw new HttpError(409, cannot(conversation.host, 'files'));
  // The pictures go into the conversation before the batch is sealed, so a picture gone from the store leaves every comment a draft.
  const bytesOf = new Map<string, Uint8Array>();
  for (const d of drafts)
    for (const p of d.pictures) {
      const bytes = await ctx.blob.get(pictureKey(who.userId, p.id));
      if (!bytes) throw new HttpError(409, `${p.name} is no longer in your store; add it to its comment again`);
      bytesOf.set(p.id, bytes);
    }
  const batch = await sealBatch(ctx.db, who, page, conversation.id, note?.trim() || undefined);
  if (!batch) throw new HttpError(409, 'this page holds no comments to send');
  const attachments: SproutAttachment[] = [];
  for (const c of batch.comments)
    for (const [i, p] of c.pictures.entries()) attachments.push(await keepAttachment(ctx.blob, conversation.id, pictureName(c.n, i + 1, p.id), p.mimeType, bytesOf.get(p.id)!));
  return { batch, text: batchMessage(batch), attachments };
}
