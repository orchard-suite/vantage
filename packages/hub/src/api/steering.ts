/**
 * Steering over HTTP (VAN-3086): the text at `steering`, and one item's
 * place in a scope's lineup, which a drag on a lineup roadmap sends. Both
 * call the same `changeSteering` the text verbs do.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal } from './common.ts';
import { changeSteering, parseSteeringText, steeringDoc, steeringThing } from '../steering/text.ts';
import { placeInLineup } from '../steering/lineup.ts';

const TextBody = z.object({ text: z.string().max(200_000) }).strict();

const key = z.string().trim().min(1).max(64);
const PlaceBody = z
  .object({
    item: key,
    place: z.union([z.enum(['first', 'last', 'out']), z.object({ before: key }).strict(), z.object({ after: key }).strict()]),
  })
  .strict();

export function steeringRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'get', path: '/steering', summary: 'How each scope steers work across the programs under it: caps, floors, target shares, quiet days, and its lineup across kinds, as text and as fields (VAN-3086)', tag: 'scopes' });
  app.get('/steering', async (c) => {
    const p = principal(c);
    const thing = await steeringThing(ctx, p);
    return c.json({ ...thing, steering: await steeringDoc(ctx, p) });
  });

  reg.add({ method: 'put', path: '/steering', summary: "Replace the steering with this text; each scope it changes takes that scope's steward, a steward above it, or an admin", tag: 'scopes', body: { text: 'YAML' } });
  app.put('/steering', async (c) => {
    const b = await body(c, TextBody);
    return c.json(await changeSteering(ctx, principal(c), parseSteeringText(b.text), principal(c).surface));
  });

  reg.add({ method: 'post', path: '/steering/{scope}/lineup', summary: "Place one item in a scope's lineup: first, last, before or after another item (lining that one up too when it is not yet), or out of it", tag: 'scopes', body: { item: 'SW-12', place: "'first' | 'last' | 'out' | { before: key } | { after: key }" } });
  app.post('/steering/:scope/lineup', async (c) => {
    const b = await body(c, PlaceBody);
    return c.json(await placeInLineup(ctx, principal(c), c.req.param('scope'), b.item, b.place, principal(c).surface));
  });

  return app;
}
