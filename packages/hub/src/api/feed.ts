/** A job run's feed over HTTP (VAN-3115): pull the next things it has not finished, and commit through the last one it has. */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal } from './common.ts';
import { commit, FEED_PAGE, feedReader, pull } from '../jobs/feed.ts';

const Commit = z.object({ through: z.string().min(1).max(400) });

export function feedRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'get', path: '/feed', summary: `A job run's feed: the next ${FEED_PAGE} things in its workspace it has not finished (journal days, documents, items), oldest first, each once at its latest save with a token. With after, the things after that token, to read ahead before committing. Only a run the hub fired reads its own feed (VAN-3115)`, tag: 'jobs', query: ['after'], responses: { '200': 'entries, how many are behind, and the call that reads more', '403': 'not a job run, or not this caller\'s' } });
  app.get('/feed', async (c) => {
    const r = await feedReader(ctx.db, principal(c));
    const after = c.req.query('after');
    const page = await pull(ctx.db, r, after);
    const last = page.entries.at(-1);
    ctx.log.info('jobs.feed.pull', { install: r.install, person: r.person || undefined, from: page.from, entries: page.entries.length, behind: page.behind });
    return c.json({
      workspace: r.workspace,
      from: page.from,
      behind: page.behind,
      entries: page.entries,
      ...(last && page.behind > page.entries.length ? { more: `GET /api/v1/feed?after=${encodeURIComponent(last.token)}` } : {}),
      commit: 'POST /api/v1/feed with {"through": "<token>"} once you have finished with that entry and every one before it',
    });
  });

  reg.add({ method: 'post', path: '/feed', summary: "Commit a job run's feed through a token: everything up to it is finished, and the next pull starts after it. The cursor never moves back (VAN-3115)", tag: 'jobs', body: { through: 'the token of the last entry finished' }, responses: { '200': 'whether the cursor moved', '400': 'not a feed token', '403': 'not a job run, or not this caller\'s' } });
  app.post('/feed', async (c) => {
    const r = await feedReader(ctx.db, principal(c));
    const { through } = await body(c, Commit);
    const moved = await commit(ctx.db, r, through);
    ctx.log.info('jobs.feed.commit', { install: r.install, person: r.person || undefined, moved });
    return c.json({ moved, through });
  });

  return app;
}
