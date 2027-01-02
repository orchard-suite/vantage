/**
 * What a chat shows of the work around it, read apart from its own words
 * and for its person alone: the questions it put before them, what holds a
 * start, a chief of staff's news, and the builders it started. Each is
 * worked out as it is read.
 */
import { Hono, type Context } from 'hono';
import type { Principal } from '../auth/principal.ts';
import type { AppContext } from '../context.ts';
import { HttpError } from '../http.ts';
import type { HubEnv } from '../web/env.ts';
import { askedIn } from './asked.ts';
import type { AskedAnswer } from './asked-shape.ts';
import { buildersOf } from './builders.ts';
import { chiefNews } from './chief-news.ts';
import { SPROUT_API } from './contract.ts';
import { formNow } from './form.ts';
import { offerFacts } from './offer.ts';
import { shippedIn } from './shipped.ts';
import { ownConversation } from './store.ts';

/** The caller as a person, whose conversations are their own. */
export function person(c: Context<HubEnv>): Principal {
  const p = c.get('principal');
  if (!p) throw new HttpError(401, 'sign in to talk to Sprout');
  if (p.viewAs) throw new HttpError(403, "a person's conversations are their own; viewing as them does not open them");
  if (p.connector || p.module || p.mirror) throw new HttpError(403, 'conversations belong to people');
  return p;
}

export function sproutReadRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const own = async (c: Context<HubEnv>): Promise<{ readonly p: Principal; readonly id: string }> => {
    const p = person(c);
    return { p, id: (await ownConversation(ctx.db, p, c.req.param('id') ?? '')).id };
  };

  // Every question the conversation put before its person, as it stands now (VAN-3142 point 4): its card while it is open, and its answer after. Beside them, each item it says shipped, and whether that is live yet.
  app.get(`${SPROUT_API}/:id/questions`, async (c) => {
    const { p, id } = await own(c);
    const [questions, shipped] = await Promise.all([askedIn(ctx, p, id), shippedIn(ctx, p, id)]);
    return c.json({ questions, shipped } satisfies AskedAnswer);
  });

  // What a card that offers work says beside it, read now: the limits a start would wait on move while the card is open.
  app.get(`${SPROUT_API}/:id/offer`, async (c) => {
    const { p, id } = await own(c);
    return c.json(await offerFacts(ctx, p, id));
  });

  // A form in the chat as its person left it, for its card to open with (VAN-5109).
  app.get(`${SPROUT_API}/:id/forms/:form`, async (c) => {
    const { p, id } = await own(c);
    return c.json(await formNow(ctx, p, id, c.req.param('form')));
  });

  // What a chief of staff's conversation has for its person, for the dock's menu, which shows it unopened.
  app.get(`${SPROUT_API}/:id/news`, async (c) => {
    const { p, id } = await own(c);
    return c.json(await chiefNews(ctx, p, id));
  });

  // The builders its cards started, for its Lineage.
  app.get(`${SPROUT_API}/:id/builders`, async (c) => {
    const { p, id } = await own(c);
    return c.json({ builders: await buildersOf(ctx, p, id) });
  });

  return app;
}
