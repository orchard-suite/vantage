/** The two answer links of a resolved request's mail, for a person who may never have signed in. */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import { pressSolved, type SaidSolved } from '../tracking/solved-link.ts';
import { NOTE_MAX } from '../tracking/state.ts';
import type { HubEnv } from './env.ts';
import { messageHtml, solvedHtml } from './html.ts';

const saidOf = (v: string): SaidSolved => (v === 'no' ? 'no' : 'yes');

export function solvedRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  app.get('/solved/:said{yes|no}/:token', (c) => c.html(solvedHtml(saidOf(c.req.param('said')), c.get('nonce'))));
  app.post('/solved/:said{yes|no}/:token', async (c) => {
    const said = saidOf(c.req.param('said'));
    const { words } = await c.req.parseBody();
    const did = await pressSolved(ctx, c.req.param('token'), said, typeof words === 'string' ? words.slice(0, NOTE_MAX) : undefined);
    if (did === 'answered') return c.html(said === 'yes' ? messageHtml('Good, thank you', 'It stays solved. If it comes back, answer the email and it opens again.', c.get('nonce')) : messageHtml('It is open again', 'The team reads what you wrote and goes on with it. You hear each step by email.', c.get('nonce')));
    if (did === 'over') return c.html(messageHtml('This was answered already', 'Nothing was changed. To say more, answer the email.', c.get('nonce')));
    c.set('refusal', { reason: 'solved_link', tried: c.req.param('token') });
    return c.html(messageHtml('This link does not work', 'It may be cut short. Open it from the email again, or answer the email instead.', c.get('nonce')), 404);
  });
  return app;
}
