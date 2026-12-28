/** A finished sprint's review (VAN-3211), ended by the person who answers for it: finished, which sends their comments, or skipped. */
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { body } from '../api/common.ts';
import type { HubEnv } from '../web/env.ts';
import { finishReview, skipReview } from './send.ts';

const Ends = z.object({ act: z.enum(['finish', 'skip']), note: z.string().trim().min(1).max(4000).optional() }).strict();

/** The person themselves: a review is a person's own look, never an agent's, an admin's viewing as them, or a connector's. */
function person(c: Context<HubEnv>): Principal {
  const p = c.get('principal');
  if (!p) throw new HttpError(401, 'sign in to review a sprint');
  if (p.viewAs || p.connector || p.module || p.mirror || p.agent) throw new HttpError(403, 'only the person who answers for a sprint finishes or skips its review');
  return p;
}

export function reviewRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  app.post('/api/v1/plans/:key/review', async (c) => {
    const { act, note } = await body(c, Ends);
    const p = person(c);
    return c.json(await (act === 'finish' ? finishReview(ctx, p, c.req.param('key'), note) : skipReview(ctx, p, c.req.param('key'), note)));
  });
  return app;
}
