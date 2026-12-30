/**
 * A person at a limit who asks the admins for more (VAN-5021 point 19), and
 * the admin's answer: a limit of their own, or not now. The person hears
 * either way.
 */
import { randomId } from '../../crypto.ts';
import type { AppContext } from '../../context.ts';
import type { Principal } from '../../auth/principal.ts';
import { audit } from '../../audit.ts';
import { maybe } from '../../db/db.ts';
import { badRequest, conflict, notFound } from '../../http.ts';
import { usd } from '../../revise/prices.ts';
import { allowance, personLimits, PersonLimitsSchema, refusal, setPersonLimits } from '../../revise/limits.ts';
import { sproutSettings } from '../settings.ts';
import { tell } from './tell.ts';

/** Asks the admins for more, once while an ask is open. Only a person at a limit asks, where the organization lets them. */
export async function askForMore(ctx: AppContext, p: Principal): Promise<void> {
  if (!(await sproutSettings(ctx.db, p.orgId)).atLimit.may_ask) throw badRequest('Asking for more is off here.');
  // A person an admin turned the model off for is off on purpose, so they are at no limit.
  if (refusal(await allowance(ctx.db, ctx.config, p.orgId, p.userId))?.status !== 429) throw conflict('You are not at a limit, so Sprout works for you now.');
  await ctx.db.query("insert into sprout_limit_asks (id, org_id, user_id) values ($1, $2, $3) on conflict do nothing", [`ask_${randomId()}`, p.orgId, p.userId]);
  ctx.log.info('sprout.limit.asked', { orgId: p.orgId });
}

export async function answerAsk(ctx: AppContext, p: Principal, id: string, o: { readonly give: boolean; readonly daily?: number | null | undefined; readonly monthly?: number | null | undefined }): Promise<void> {
  const ask = await maybe<{ user_id: string }>(ctx.db, "select user_id from sprout_limit_asks where org_id = $1 and id = $2 and state = 'open'", [p.orgId, id]);
  if (!ask) throw notFound('that ask; someone answered it already');
  if (o.give) {
    if (o.daily == null && o.monthly == null) throw badRequest('Say how much, for a day or for a month.');
    const before = (await personLimits(ctx.db, p.orgId)).find((l) => l.userId === ask.user_id) ?? null;
    const parsed = PersonLimitsSchema.safeParse({ dailyUsd: o.daily ?? before?.dailyUsd ?? undefined, monthlyUsd: o.monthly ?? before?.monthlyUsd ?? undefined, blocked: false });
    if (!parsed.success) throw badRequest('A limit is a number of dollars above zero.');
    await setPersonLimits(ctx.db, p.orgId, ask.user_id, p.userId, parsed.data);
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'ai.limits.user.set', surface: p.surface, target: `user:${ask.user_id}`, details: { before, after: parsed.data, ask: id } });
  }
  await ctx.db.query('update sprout_limit_asks set state = $3, ended_by = $4, ended_at = now() where org_id = $1 and id = $2', [p.orgId, id, o.give ? 'given' : 'no', p.userId]);
  const more = [o.daily ? `${usd(o.daily)} a day` : '', o.monthly ? `${usd(o.monthly)} a month` : ''].filter(Boolean).join(' and ');
  await tell(ctx, p.orgId, ask.user_id, o.give ? 'You may use more of Sprout now' : 'Your Sprout limit stays as it is', { text: o.give ? `An admin raised your limit to ${more}. Ask away.` : 'An admin read your ask for more. Your limit stays as it is for now, and it starts over by itself.' });
}
