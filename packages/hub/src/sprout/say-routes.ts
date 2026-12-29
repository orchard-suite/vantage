/**
 * What a person tells the hub about Sprout from their own chat (VAN-5021
 * point 19): a thumb on an answer, and an ask for more at a limit; and what
 * the organization says to them on their first day.
 */
import { Hono, type Context } from 'hono';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { HubEnv } from '../web/env.ts';
import { body } from '../api/common.ts';
import { dayOf } from '../day.ts';
import { maybe } from '../db/db.ts';
import { HttpError } from '../http.ts';
import { askForMore } from './admin/asks.ts';
import type { FirstDay } from './paths.ts';
import { askMorePath, firstDayPath, SPROUT_API } from './paths.ts';
import { TRY_DEFAULT } from './rollout-settings.ts';
import { sproutSettings } from './settings.ts';
import { ownConversation } from './store.ts';
import { rate, ratingsOf, RatingSchema } from './watch/ratings.ts';

function person(c: Context<HubEnv>): Principal {
  const p = c.get('principal');
  if (!p) throw new HttpError(401, 'sign in to talk to Sprout');
  if (p.viewAs || p.connector || p.module || p.mirror) throw new HttpError(403, "a person's conversations are their own");
  return p;
}

export function sproutSayRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  app.get(`${SPROUT_API}/:id/ratings`, async (c) => {
    const p = person(c);
    const row = await ownConversation(ctx.db, p, c.req.param('id'));
    return c.json(await ratingsOf(ctx.db, row.id, p.userId));
  });
  app.post(`${SPROUT_API}/:id/ratings`, async (c) => {
    const p = person(c);
    const row = await ownConversation(ctx.db, p, c.req.param('id'));
    await rate(ctx, { orgId: p.orgId, userId: p.userId, conversationId: row.id }, await body(c, RatingSchema));
    return c.json(await ratingsOf(ctx.db, row.id, p.userId));
  });

  // The organization's note until the person's first answer, and the things to try until their first day is over.
  app.get(firstDayPath, async (c) => {
    const p = person(c);
    const used = (await maybe<{ first: string | null }>(ctx.db, "select to_char(min(day), 'YYYY-MM-DD') as first from sprout_person_days where org_id = $1 and user_id = $2", [p.orgId, p.userId]))?.first ?? null;
    if (used !== null && used < dayOf()) return c.json({ try: [] } satisfies FirstDay);
    const { rollout } = await sproutSettings(ctx.db, p.orgId);
    return c.json({ ...(used === null && rollout.welcome ? { welcome: rollout.welcome } : {}), try: rollout.try.length ? rollout.try : TRY_DEFAULT } satisfies FirstDay);
  });

  app.post(askMorePath, async (c) => {
    await askForMore(ctx, person(c));
    return c.json({ ok: true });
  });

  return app;
}
