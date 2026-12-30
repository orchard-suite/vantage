/**
 * A limit an admin gives one person in place of the one everyone has, from
 * the Limits page of Sprout's own section, and taking it back. A person an
 * admin turned the model off for stays off either way.
 */
import type { AppContext } from '../../context.ts';
import type { Principal } from '../../auth/principal.ts';
import { audit } from '../../audit.ts';
import { maybe } from '../../db/db.ts';
import { badRequest, notFound } from '../../http.ts';
import { clearPersonLimits, personLimits, PersonLimitsSchema, setPersonLimits, type PersonLimits } from '../../revise/limits.ts';

const heldBy = async (ctx: AppContext, p: Principal, user: string): Promise<PersonLimits | null> => (await personLimits(ctx.db, p.orgId)).find((l) => l.userId === user) ?? null;

/** Gives a person, named by their address or their id, a limit of their own; a part left empty stays as everyone's. */
export async function giveOwnLimit(ctx: AppContext, p: Principal, o: { readonly who: string; readonly daily?: number | null | undefined; readonly monthly?: number | null | undefined }): Promise<void> {
  const user = await maybe<{ id: string }>(ctx.db, 'select id from users where org_id = $1 and (id = $2 or lower(email) = lower($2)) and disabled_at is null', [p.orgId, o.who]);
  if (!user) throw notFound('that person; pick a name from the list');
  if (o.daily == null && o.monthly == null) throw badRequest('Say how much, for a day or for a month.');
  const before = await heldBy(ctx, p, user.id);
  const parsed = PersonLimitsSchema.safeParse({ dailyUsd: o.daily ?? undefined, monthlyUsd: o.monthly ?? undefined, blocked: before?.blocked ?? false });
  if (!parsed.success) throw badRequest('A limit is a number of dollars above zero.');
  await setPersonLimits(ctx.db, p.orgId, user.id, p.userId, parsed.data);
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'ai.limits.user.set', surface: p.surface, target: `user:${user.id}`, details: { before, after: parsed.data } });
}

/** Puts a person back on the limit everyone has. */
export async function takeOwnLimit(ctx: AppContext, p: Principal, user: string): Promise<void> {
  const before = await heldBy(ctx, p, user);
  if (!before) throw notFound('a limit of their own; they have the one everyone has');
  if (before.blocked) await setPersonLimits(ctx.db, p.orgId, user, p.userId, { blocked: true });
  else await clearPersonLimits(ctx.db, p.orgId, user);
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'ai.limits.user.clear', surface: p.surface, target: `user:${user}`, details: { before } });
}
