/**
 * The two links of a resolved request's mail: yes, it is solved, and no,
 * it is not. Most people who ask a desk never sign in to the hub, so each
 * link carries its own proof, as a stop link does (unfollow.ts): the hub's
 * signature over the request, the question, and the person it asks. It
 * answers that one question as that person, once, and reads nothing out.
 */
import type { Config } from '../config.ts';
import type { AppContext } from '../context.ts';
import { hmac, hmacVerify } from '../crypto.ts';
import { HttpError } from '../http.ts';
import { personPrincipal } from '../models/desk.ts';
import { findReadableById } from './access.ts';
import { isSolvedAsk, NOT_SOLVED, SOLVED } from './hub-questions.ts';
import { answerQuestion } from './questions.ts';

const signed = (itemId: string, asked: string, userId: string): string => `solved:${itemId}.${asked}.${userId}`;

export type SaidSolved = 'yes' | 'no';

/** The links of a mail that asks whether a request is solved, the yes first. */
export async function solvedLinks(config: Pick<Config, 'PUBLIC_URL' | 'SESSION_SECRET'>, itemId: string, asked: string, userId: string): Promise<readonly { readonly title: string; readonly url: string }[]> {
  const token = `${itemId}.${asked}.${userId}.${await hmac(config.SESSION_SECRET, signed(itemId, asked, userId))}`;
  return [{ title: SOLVED, url: `${config.PUBLIC_URL}/solved/yes/${token}` }, { title: NOT_SOLVED, url: `${config.PUBLIC_URL}/solved/no/${token}` }];
}

/** What a link did: its answer is in, it was answered or closed before, or the hub did not sign it. */
export type Pressed = 'answered' | 'over' | 'unknown';

/** Answers the question a link names, as the person it was sent to. */
export async function pressSolved(ctx: AppContext, token: string, said: SaidSolved, words: string | undefined): Promise<Pressed> {
  const [itemId, asked, userId, signature, ...rest] = token.split('.');
  if (!itemId || !asked || !userId || !signature || rest.length || !(await hmacVerify(ctx.config.SESSION_SECRET, signed(itemId, asked, userId), signature))) return 'unknown';
  const person = await personPrincipal(ctx.db, userId);
  const f = person && (await findReadableById(ctx, person, itemId).catch((err: unknown) => {
    if (err instanceof HttpError && (err.status === 403 || err.status === 404)) return undefined;
    throw err;
  }));
  const open = f?.item.questions.some((q) => q.id === asked && isSolvedAsk(q));
  let did: Pressed = 'over';
  if (person && f && open) {
    try {
      await answerQuestion(ctx, person, f.item.key, { option: said === 'yes' ? SOLVED : NOT_SOLVED, question: asked, ...(words?.trim() ? { text: words.trim() } : {}) }, `solved:${asked}`);
      did = 'answered';
    } catch (err) {
      // Somebody else who asked opened it again since this was read.
      if (!(err instanceof HttpError) || err.status !== 409) throw err;
    }
  }
  ctx.log.info('item.solved.pressed', { itemId, userId, said, did });
  return did;
}
