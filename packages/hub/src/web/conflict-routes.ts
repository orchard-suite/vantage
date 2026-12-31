/**
 * The compare view of one conflict between records (VAN-3072), at
 * /conflicts/:n. Anyone who may read its records reads it; a person who
 * rules every record settles it there, through POST /api/v1/conflicts/:n/rule.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import { notFound, unauthorized } from '../http.ts';
import { refOf } from '../decisions/repo.ts';
import { isChallenge } from '../conflicts/challenge.ts';
import { conflictPage } from './conflict-page.ts';
import { conflictView } from './conflict-view.ts';
import { movedPassages } from './rests.ts';
import { sendPage } from './app-page.ts';

export function conflictRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  app.get('/conflicts/:n', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const n = Number(c.req.param('n'));
    if (!Number.isInteger(n) || n <= 0) throw notFound('conflict');
    const view = await conflictView(ctx, p, n);
    const moved = view.c.state === 'open' ? await movedPassages(ctx, p, n) : [];
    return sendPage(ctx, c, { title: `${isChallenge(view.c) ? 'Challenge' : 'Conflict'} ${n}: ${view.records.map((r) => refOf(r.row)).join(' and ')}`, place: { kind: 'home' }, crumbs: [{ label: `${isChallenge(view.c) ? 'Challenge' : 'Conflict'} ${n}` }], view: { kind: 'conflict', ...conflictPage(view), ...(moved.length ? { moved } : {}) } });
  });

  return app;
}
