/**
 * What a page asks Orrery for its reader. An Orrery self-service action run
 * from a dashboard (VAN-5058 point 8): the form a person runs it with, and
 * the run, asked in their name. Only a person runs one here, as only a
 * person decides an approval (VAN-5013); an agent asks Orrery through its
 * own tools. And the things of one kind a blank in a prompt offers
 * (VAN-5099).
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal } from './common.ts';
import { HttpError, badRequest } from '../http.ts';
import { actionForm, runAction } from '../widgets/orrery-actions.ts';
import { orreryThings } from '../widgets/orrery-things.ts';

const RunBody = z.object({ target: z.string().min(3).max(500).optional(), inputs: z.record(z.string(), z.union([z.string().max(2_000), z.boolean()])).default({}) }).strict();

const ThingsQuery = z.object({ kind: z.string().regex(/^[\w-]{1,100}$/), q: z.string().max(500).default(''), in: z.string().regex(/^[\w-]{1,100}:./).max(600).optional() });

export function orreryActionRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const person = (c: Parameters<typeof principal>[0]) => {
    const p = principal(c);
    if (p.via !== 'session' && p.via !== 'proxy') throw new HttpError(403, "only your person runs an Orrery action from a dashboard; ask Orrery through its own tools");
    return p;
  };

  reg.add({ method: 'get', path: '/orrery/actions/{id}', summary: 'The form you run an Orrery self-service action with, as Orrery shows it to you: its fields when the hub draws every one, the things you may run it on, whether a run waits for approval, and its page in Orrery, where any other form opens', tag: 'dashboards', auth: 'user', responses: { '200': '{ id, title, description?, fields?, targets?, approval, confirm, href? }', '403': 'asked by an agent, or Orrery refused', '404': 'not an action you may run, or no catalog' } });
  app.get('/orrery/actions/:id', async (c) => c.json(await actionForm(ctx, person(c), c.req.param('id'))));

  reg.add({ method: 'post', path: '/orrery/actions/{id}/run', summary: 'Run an Orrery self-service action in your name: Orrery judges it as if you asked there, and the run names you as who asked', tag: 'dashboards', body: { target: 'the thing it runs on, as blueprint:key, for an action that runs on one', inputs: 'the inputs its form asks' }, auth: 'user', responses: { '200': '{ state, message, link?, run }: failed carries Orrery\'s reason', '403': 'asked by an agent, or Orrery refused', '404': 'not an action you may run, or no catalog' } });
  app.post('/orrery/actions/:id/run', async (c) => {
    const p = person(c);
    return c.json(await runAction(ctx, p, c.req.param('id'), await body(c, RunBody)));
  });

  reg.add({ method: 'get', path: '/orrery/things', summary: "The things of one kind in Orrery that you may see, by name, as a blank in a prompt offers them: ?kind= is the kind, by its blueprint's id; ?q= keeps the names that have every word of it; ?in=blueprint:key keeps what is linked to that thing", tag: 'dashboards', auth: 'user', responses: { '200': '{ things: [{ id, title, link? }], total, exact? }: the first few, how many match in all, and how many have exactly the name asked, those first', '400': 'not a kind of thing', '404': 'no catalog', '502': 'Orrery did not answer' } });
  app.get('/orrery/things', async (c) => {
    const p = principal(c);
    const q = ThingsQuery.safeParse(c.req.query());
    if (!q.success) throw badRequest("name a kind of thing by its blueprint's id, and a thing to look in as blueprint:key");
    return c.json(await orreryThings(ctx, p, q.data.kind, q.data.q, q.data.in));
  });
  return app;
}
