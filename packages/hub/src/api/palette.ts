/** What the palette finds as a person types (palette/search.ts): a few of each kind, through the reader's own access. */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal } from './common.ts';
import { keepSearch } from '../searches/keep.ts';
import { PALETTE_EACH, paletteSearch } from '../palette/search.ts';

export function paletteRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'get', path: '/palette', summary: `What the palette finds for what a person has typed so far: up to ${PALETTE_EACH} each of spaces, items, records, documents, and people the caller may see. A key matches as it begins, a word anywhere in a name or title; the full search is /search?q=`, tag: 'search', query: ['q'], responses: { '200': '{ q, spaces, items, records, docs, people: [{ key?, title, href, where?, mark }] }' } });
  app.get('/palette', async (c) => {
    const started = performance.now();
    const answer = await paletteSearch(ctx, principal(c), c.req.query('q') ?? '');
    ctx.log.debug('palette.search', { chars: answer.q.length, ms: Math.round(performance.now() - started), hits: answer.spaces.length + answer.items.length + answer.records.length + answer.docs.length + answer.people.length });
    return c.json(answer);
  });

  reg.add({ method: 'post', path: '/searches', summary: "Count one search a person finished in the hub's own pages, and whether it found anything (VAN-3127). It keeps the words, the day, and that it came from the web, never who asked", tag: 'search', auth: 'user', body: { words: 'what they searched for', found: 'whether anything they can open matched' }, responses: { '200': '{ ok }' } });
  app.post('/searches', async (c) => {
    const { words, found } = await body(c, z.object({ words: z.string().min(1).max(2000), found: z.boolean() }).strict());
    await keepSearch(ctx, principal(c), { door: 'web', query: words, found, at: { kind: 'root' } });
    return c.json({ ok: true });
  });

  return app;
}
