/** The reads the request page makes as a person types (VAN-3155): where a request belongs, what a space asks of one, and what answers it there already. None files anything. */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import { answersTo, doorAt, wouldNote } from '../tracking/request-answers.ts';
import { requestDoor } from '../tracking/request-door.ts';
import { routeItem, routeWithPlaces } from '../tracking/request-route.ts';
import { requestForm } from '../web/request-model.ts';
import { body, principal } from './common.ts';
import type { OpenApiRegistry } from './openapi.ts';

/** A post, so the words of a request never sit in an address a log keeps. */
const DraftBody = z.object({ title: z.string().max(1000), body: z.string().max(100_000).optional() }).strict();

const RouteBody = z.union([z.object({ item: z.string().min(1).max(200) }).strict(), DraftBody]);

export function requestAnswerRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  reg.add({ method: 'post', path: '/requests/route', summary: "Where a request belongs, from its words: the space that holds its topic, else the space of the team that owns the thing it names, else the own space of the person it names, with the lane the caller enters there and why. When the caller may file in none that fits, whom to ask. places lists every space that takes a request from the caller, to pick another. Files nothing (VAN-3155)", tag: 'items', body: { title: 'what they need, as far as it is written', body: 'optional: why, and the rest', item: 'instead of the words: the key of an open request its team would send on' }, auth: 'user', responses: { '200': '{ pick?: { space, name, kind, lane?, rule, why }, ask?: { who?, why }, places }' } });
  app.post('/requests/route', async (c) => {
    const said = await body(c, RouteBody);
    return c.json(await ('item' in said ? routeItem(ctx, principal(c), said.item) : routeWithPlaces(ctx, principal(c), said)));
  });

  reg.add({ method: 'get', path: '/requests/:space', summary: 'What a space asks of a request: the kind it is filed as, and its types, each with its fields and who approves it', tag: 'items', params: ['space'], auth: 'user', responses: { '403': 'the caller may not file in the space', '404': 'no such space, or it takes no requests' } });
  app.get('/requests/:space', async (c) => c.json(await requestForm(ctx, principal(c), await requestDoor(ctx, principal(c), c.req.param('space')))));

  reg.add({ method: 'post', path: '/requests/:space/answers', summary: "What already answers a request before it is filed in a space: its help pages that fit, the jobs that do it already (each with where it stands for the caller, and its install where the switch is theirs), the open requests like it (each with its state, and whether the caller may join it), the caller's own, and the writing notes a filing would get. Files nothing (VAN-3155)", tag: 'items', params: ['space'], body: { title: 'what they need, as far as it is written', body: 'optional: why, and the rest' }, auth: 'user', responses: { '403': 'the caller may not file in the space', '404': 'no such space, or it takes no requests' } });
  app.post('/requests/:space/answers', async (c) => {
    const p = principal(c);
    const draft = await body(c, DraftBody);
    const door = await doorAt(ctx, p, c.req.param('space'));
    const [a, notes] = await Promise.all([answersTo(ctx, p, door, draft), wouldNote(ctx, p, draft)]);
    return c.json({ ...a, notes });
  });
  return app;
}
