/** The stop link of a request's mail (VAN-3155 point 9), for a person who may never have signed in. */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import { unfollow } from '../tracking/unfollow.ts';
import type { HubEnv } from './env.ts';
import { messageHtml, unfollowHtml } from './html.ts';

export function unfollowRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  app.get('/unfollow/:token', (c) => c.html(unfollowHtml(c.get('nonce'))));
  app.post('/unfollow/:token', async (c) => {
    if (await unfollow(ctx, c.req.param('token'))) return c.html(messageHtml('You will hear no more of it', 'This request sends you no more notices. To follow it again, open it in Vantage and press Watch.', c.get('nonce')));
    c.set('refusal', { reason: 'stop_link', tried: c.req.param('token') });
    return c.html(messageHtml('This link does not work', 'It may be cut short. Open it from the email again, or change what you hear about in your notification settings.', c.get('nonce'), { label: 'Open notification settings', href: '/settings/notifications' }), 404);
  });
  return app;
}
