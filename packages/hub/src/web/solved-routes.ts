/** The two answer links of a resolved request's mail, for a person who may never have signed in. */
import { Hono, type Context } from 'hono';
import type { AppContext } from '../context.ts';
import { pressRating, pressSolved, type SaidSolved } from '../tracking/solved-link.ts';
import { STARS } from '../tracking/rating-shape.ts';
import { NOTE_MAX } from '../tracking/state.ts';
import type { HubEnv } from './env.ts';
import { messageHtml, rateHtml, solvedHtml } from './html.ts';

const saidOf = (v: string): SaidSolved => (v === 'no' ? 'no' : 'yes');

/** A link the hub did not sign, or one cut short. */
function broken(c: Context<HubEnv>): Response {
  c.set('refusal', { reason: 'solved_link', tried: c.req.param('token') ?? '' });
  return c.html(messageHtml('This link does not work', 'It may be cut short. Open it from the email again, or answer the email instead.', c.get('nonce')), 404) as Response;
}

export function solvedRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  app.get('/solved/:said{yes|no}/:token', (c) => c.html(solvedHtml(saidOf(c.req.param('said')), c.get('nonce'))));
  app.post('/solved/:said{yes|no}/:token', async (c) => {
    const said = saidOf(c.req.param('said'));
    const { words } = await c.req.parseBody();
    const { did, rate } = await pressSolved(ctx, c.req.param('token'), said, typeof words === 'string' ? words.slice(0, NOTE_MAX) : undefined);
    if (rate) return c.html(rateHtml(c.req.param('token'), c.get('nonce')));
    if (did === 'answered') return c.html(said === 'yes' ? messageHtml('Good, thank you', 'It stays solved. If it comes back, answer the email and it opens again.', c.get('nonce')) : messageHtml('It is open again', 'The team reads what you wrote and goes on with it. You hear each step by email.', c.get('nonce')));
    if (did === 'over') return c.html(messageHtml('This was answered already', 'Nothing was changed. To say more, answer the email.', c.get('nonce')));
    return broken(c);
  });
  app.post('/solved/rate/:token', async (c) => {
    const { stars, words } = await c.req.parseBody();
    const n = Number(stars);
    if (!Number.isInteger(n) || n < 1 || n > STARS.length) return c.html(rateHtml(c.req.param('token'), c.get('nonce'), 'Pick a number first.'), 400);
    const did = await pressRating(ctx, c.req.param('token'), n, typeof words === 'string' ? words : undefined);
    if (did === 'answered') return c.html(messageHtml('Thank you', 'The team that helped you has it.', c.get('nonce')));
    if (did === 'over') return c.html(messageHtml('You rated this already', 'Nothing was changed. To say more, answer the email.', c.get('nonce')));
    return broken(c);
  });
  return app;
}
