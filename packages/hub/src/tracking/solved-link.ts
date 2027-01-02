/**
 * The two links of a resolved request's mail: yes, it is solved, and no,
 * it is not. Most people who ask a desk never sign in to the hub, so each
 * link carries its own proof, as a stop link does (unfollow.ts): the hub's
 * signature over the request, the question, and the person it asks. It
 * answers that one question as that person, once, and reads nothing out.
 */
import type { Config } from '../config.ts';
import type { Principal } from '../auth/principal.ts';
import type { AppContext } from '../context.ts';
import { hmac, hmacVerify } from '../crypto.ts';
import { HttpError } from '../http.ts';
import { personPrincipal } from '../models/desk.ts';
import { findReadableById, type Found } from './access.ts';
import { isSolvedAsk, NOT_SOLVED, SOLVED } from './hub-questions.ts';
import { answerQuestion } from './questions.ts';
import { rateIt, ratingOwed } from './rating.ts';

const signed = (itemId: string, asked: string, userId: string): string => `solved:${itemId}.${asked}.${userId}`;

export type SaidSolved = 'yes' | 'no';

/** The links of a mail that asks whether a request is solved, the yes first. */
export async function solvedLinks(config: Pick<Config, 'PUBLIC_URL' | 'SESSION_SECRET'>, itemId: string, asked: string, userId: string): Promise<readonly { readonly title: string; readonly url: string }[]> {
  const token = `${itemId}.${asked}.${userId}.${await hmac(config.SESSION_SECRET, signed(itemId, asked, userId))}`;
  return [{ title: SOLVED, url: `${config.PUBLIC_URL}/solved/yes/${token}` }, { title: NOT_SOLVED, url: `${config.PUBLIC_URL}/solved/no/${token}` }];
}

/** What a link did: its answer is in, it was answered or closed before, or the hub did not sign it. */
export type Pressed = 'answered' | 'over' | 'unknown';

/** Who a link was sent to and the request it is about; none when the hub did not sign it. The request is missing when they may not read it any more. */
async function linked(ctx: AppContext, token: string): Promise<{ readonly person: Principal | undefined; readonly f: Found | undefined; readonly itemId: string; readonly asked: string; readonly userId: string } | undefined> {
  const [itemId, asked, userId, signature, ...rest] = token.split('.');
  if (!itemId || !asked || !userId || !signature || rest.length || !(await hmacVerify(ctx.config.SESSION_SECRET, signed(itemId, asked, userId), signature))) return undefined;
  const person = await personPrincipal(ctx.db, userId);
  const f = person && (await findReadableById(ctx, person, itemId).catch((err: unknown) => {
    if (err instanceof HttpError && (err.status === 403 || err.status === 404)) return undefined;
    throw err;
  }));
  return { person, f: f || undefined, itemId, asked, userId };
}

/** Answers the question a link names, as the person it was sent to. `rate` says its desk asks how it went next. */
export async function pressSolved(ctx: AppContext, token: string, said: SaidSolved, words: string | undefined): Promise<{ readonly did: Pressed; readonly rate: boolean }> {
  const to = await linked(ctx, token);
  if (!to) return { did: 'unknown', rate: false };
  const { person, f, itemId, asked, userId } = to;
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
  return { did, rate: said === 'yes' && !!f && (await ratingOwed(ctx.db, itemId, userId)) === asked };
}

/** Keeps how it went, from the page a yes leads to. */
export async function pressRating(ctx: AppContext, token: string, stars: number, words: string | undefined): Promise<Pressed> {
  const to = await linked(ctx, token);
  if (!to) return 'unknown';
  const { person, f, itemId, asked, userId } = to;
  if (!person || !f || (await ratingOwed(ctx.db, itemId, userId)) !== asked) return 'over';
  await rateIt(ctx, person, f.item.key, { stars, text: words }, `rated:${asked}`);
  ctx.log.info('item.rated.pressed', { itemId, userId, stars });
  return 'answered';
}
