/** What answers a request before it is filed (VAN-3155): the read the request page makes as a person types. It files nothing. */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import { answersTo, doorAt, wouldNote } from '../tracking/request-answers.ts';
import { body, principal } from './common.ts';
import type { OpenApiRegistry } from './openapi.ts';

/** A post, so the words of a request never sit in an address a log keeps. */
const DraftBody = z.object({ title: z.string().max(1000), body: z.string().max(100_000).optional() }).strict();

export function requestAnswerRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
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
