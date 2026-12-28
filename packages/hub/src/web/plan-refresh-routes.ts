/** Refresh on a plan (VAN-3211): a person has it read again, or tells the read what to change; and a person ends any agent of the hub's that holds a lock on an item (tracking/lock.ts). */
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { body } from '../api/common.ts';
import type { SproutChats } from '../sprout/chats.ts';
import { MESSAGE_MAX_CHARS, trimMessageText } from '../sprout/contract.ts';
import { stopLock } from '../sprout/lock-stop.ts';
import { refreshPlan } from '../sprout/plan-refresh.ts';
import type { HubEnv } from './env.ts';

const Says = z.object({ says: z.string().transform(trimMessageText).pipe(z.string().min(1).max(MESSAGE_MAX_CHARS)).optional() }).strict();

/** The person whose conversation reads the plan: never an admin viewing as them, a module, or a connector. */
function person(c: Context<HubEnv>): Principal {
  const p = c.get('principal');
  if (!p) throw new HttpError(401, 'sign in to have a plan read again, or to stop an agent');
  if (p.viewAs || p.connector || p.module || p.mirror) throw new HttpError(403, 'only the person themselves has a plan read again, or stops an agent');
  return p;
}

export function planRefreshRoutes(ctx: AppContext, chats: SproutChats): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  app.post('/api/v1/plans/:key/refresh', async (c) => {
    const { says } = await body(c, Says);
    return c.json(await refreshPlan(ctx, chats, person(c), c.req.param('key'), says), 202);
  });
  app.delete('/api/v1/items/:key/lock', async (c) => {
    await stopLock(ctx, person(c), c.req.param('key'));
    return c.json({ ok: true });
  });
  return app;
}
