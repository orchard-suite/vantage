/** Badges over HTTP (VAN-5101). */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { DOOR_DEEDS, noteDeed, ownHand } from '../badges/did.ts';
import { forbidden } from '../http.ts';
import { body, principal } from './common.ts';

export function badgeRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'post', path: '/badges/did', summary: 'Note a small thing the person did on a page, for their badges: presenting a deck, comparing two versions. Only their own hand, signed in, in a browser', tag: 'badges', auth: 'user', body: { deed: `one of ${DOOR_DEEDS.join(', ')}` }, responses: { '200': '{ ok }', '403': 'an agent, a token, or an admin viewing as someone' } });
  app.post('/badges/did', async (c) => {
    const p = principal(c);
    if (!ownHand(p)) throw forbidden('only what a person does by their own hand is noted');
    const { deed } = await body(c, z.object({ deed: z.enum(DOOR_DEEDS) }).strict());
    await noteDeed(ctx.db, p.userId, deed);
    return c.json({ ok: true });
  });

  return app;
}
