/**
 * The link that ends one person's watch of one request from its mail
 * (VAN-3155 point 9). A person the hub knows only by an address has no
 * sign-in to turn a notice down with, so the link carries its own proof:
 * the hub's signature over the item and the person. It does one thing. It
 * reads nothing out, signs nobody in, and pressed twice does no more.
 */
import type { Config } from '../config.ts';
import type { AppContext } from '../context.ts';
import { hmac, hmacVerify } from '../crypto.ts';
import { itemTransaction } from './feed.ts';
import { membersOf, namedBy } from './gate.ts';
import { kindById } from './kinds.ts';
import { append, stateById } from './store.ts';

const signed = (itemId: string, userId: string): string => `unfollow:${itemId}.${userId}`;

export async function unfollowLink(config: Pick<Config, 'PUBLIC_URL' | 'SESSION_SECRET'>, itemId: string, userId: string): Promise<string> {
  return `${config.PUBLIC_URL}/unfollow/${itemId}.${userId}.${await hmac(config.SESSION_SECRET, signed(itemId, userId))}`;
}

/** Ends the watch a stop link names. False when the hub did not sign it. */
export async function unfollow(ctx: AppContext, token: string): Promise<boolean> {
  const [itemId, userId, signature, ...rest] = token.split('.');
  if (!itemId || !userId || !signature || rest.length || !(await hmacVerify(ctx.config.SESSION_SECRET, signed(itemId, userId), signature))) return false;
  const stopped = await itemTransaction(ctx.db, async (tx) => {
    const s = await stateById(tx, itemId, true);
    const def = s ? (await kindById(tx, s.kindId))?.definition : undefined;
    if (!s || !def || !s.watchers.includes(userId)) return false;
    const members = await membersOf(tx, s.orgId, def);
    await append(tx, { orgId: s.orgId, itemId, before: s, data: { type: 'unwatched', userId }, actor: { userId, kind: 'token', agentId: null, surface: 'browser' }, key: undefined, answer: `you no longer watch ${s.key}`, named: (x) => namedBy(def, x, members) });
    return true;
  });
  ctx.log.info('item.unfollow', { itemId, userId, stopped });
  return true;
}
