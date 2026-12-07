/**
 * What jobs did for a person, over HTTP (VAN-5022): undo or dismiss one
 * act, and say the runs were seen. The Desk's buttons call these.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { principal, who } from './common.ts';
import { dismissAct, look, undoAct } from '../desk/acts.ts';

export function deskActRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'post', path: '/desk/acts/:act/undo', summary: 'Undo a move or the ticks a job made for you, as your own act: the thing goes back where it came from, or the lines open again (VAN-5022, VAN-3129)', tag: 'jobs', params: ['act'], auth: 'viewer', responses: { '200': 'undone; the answer names where the thing is now', '404': 'not your act', '409': 'already undone or dismissed' } });
  app.post('/desk/acts/:act/undo', async (c) => {
    const p = principal(c);
    return c.json({ state: 'undone', ...(await undoAct(ctx, p, c.req.param('act'), who(p))) });
  });

  reg.add({ method: 'post', path: '/desk/acts/:act/dismiss', summary: 'Dismiss a move a job made for you: it stays as the job left it and leaves your Desk (VAN-5022)', tag: 'jobs', params: ['act'], auth: 'viewer', responses: { '200': 'dismissed', '404': 'not your act', '409': 'already undone or dismissed' } });
  app.post('/desk/acts/:act/dismiss', async (c) => {
    await dismissAct(ctx, principal(c), c.req.param('act'));
    return c.json({ state: 'dismissed' });
  });

  reg.add({ method: 'post', path: '/desk/look', summary: 'Say you have seen your job runs: your Desk lists only later ones (VAN-5022)', tag: 'jobs', auth: 'viewer', responses: { '200': 'kept' } });
  app.post('/desk/look', async (c) => {
    await look(ctx.db, principal(c));
    return c.json({ state: 'seen' });
  });

  return app;
}
