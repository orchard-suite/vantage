/**
 * A person's chief of staff as the hub finds it: their conversation of the
 * day, which hears the news of started work no other conversation started
 * (tracking/go-wake.ts) and what their other chats send it (chat-send.ts).
 */
import type { AppContext } from '../context.ts';
import { dayOfPerson, today } from './day.ts';
import { pickModel } from './model-pick.ts';
import { placeOfPerson } from './start.ts';
import { maybe } from '../db/db.ts';
import type { ConversationRow, Owner } from './store.ts';

/** The person's conversation of the day, found or made where a conversation of theirs that names no place runs; none where Sprout runs nowhere for them. */
export async function chiefChat(ctx: AppContext, owner: Owner, model?: string): Promise<ConversationRow | undefined> {
  const found = await placeOfPerson(ctx, owner);
  if (!found) return undefined;
  const template = found.place.template?.name;
  return (await today(ctx, owner, model ?? (await pickModel(ctx, found.p, { template })).model, undefined, { host: found.place.host, ...(template ? { template } : {}) })).row;
}

/** The person's conversation of the day where it began already; none is made. */
export async function chiefToday(ctx: AppContext, owner: Owner): Promise<ConversationRow | undefined> {
  return maybe<ConversationRow>(ctx.db, 'select * from sprout_conversations where org_id = $1 and user_id = $2 and day = $3', [owner.orgId, owner.userId, await dayOfPerson(ctx, owner.userId, undefined)]);
}
