/**
 * The Goals place's picture over HTTP (VAN-5054): one cut of the caller's
 * goals as an SVG or a PNG, placed for the width asked, and a deck of one
 * slide that shows it. The picture is the caller's own read each time, so
 * it is never kept or shared between readers.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal } from './common.ts';
import { badRequest } from '../http.ts';
import { documentUrl } from '../decisions/backlinks.ts';
import { writeDeckFrom } from '../documents/deck-from.ts';
import { goalsFrom } from '../documents/deck-from-goals.ts';
import { dayOf } from '../day.ts';
import { drawGoalsFor, pictureName } from '../render/goals-picture.ts';
import { cutNamed, cutsFor } from '../tracking/goals-place.ts';
import { personalWorkspace } from '../text/workspace-at.ts';
import { QUERY_MAX } from '../tracking/query.ts';

const Cut = z.string().regex(/^[a-z0-9][a-z0-9:._-]*$/, 'mine, everyone, or a scope by its id').max(200);
const DeckBody = z.object({ cut: Cut.optional(), year: z.number().int().min(2000).max(2100).optional() }).strict();

/** A number an address names, or none; anything else is refused in words. */
function numberAt(asked: string | undefined, name: string, pattern: RegExp, words: string): number | undefined {
  if (asked === undefined || asked === '') return undefined;
  if (!pattern.test(asked)) throw badRequest(`${name} is ${words}`);
  return Number(asked);
}

export function goalRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'get', path: '/goals/picture', summary: "One cut of the Goals place as a picture, the caller's own read: the top goals at the head, each goal under the goals it is part of, a branch as wide as its share. cut is mine, everyone, or a scope by its id, by default the cut the place opens on for the caller; format is svg (the default) or png; width places it for a page that wide, in CSS pixels; theme is light or dark; ground=none draws it with no ground of its own", tag: 'goals', query: ['cut', 'year', 'query', 'format', 'width', 'theme', 'ground'], auth: 'user' });
  app.get('/goals/picture', async (c) => {
    const format = c.req.query('format') ?? 'svg';
    if (format !== 'svg' && format !== 'png') throw badRequest('format is svg or png');
    const theme = c.req.query('theme') ?? 'light';
    if (theme !== 'light' && theme !== 'dark') throw badRequest('theme is light or dark');
    const query = c.req.query('query')?.trim().slice(0, QUERY_MAX) || undefined;
    const drawn = await drawGoalsFor(ctx, principal(c), { cut: c.req.query('cut') || undefined, year: numberAt(c.req.query('year'), 'year', /^\d{4}$/, 'four digits, 2000 to 2100'), query, width: numberAt(c.req.query('width'), 'width', /^\d{1,5}$/, 'a whole number of CSS pixels'), theme, bare: c.req.query('ground') === 'none' });
    ctx.log.debug('goals.picture', { format, cut: drawn.cut.id, year: drawn.year, goals: drawn.goals, width: drawn.width });
    const head = (type: string): Record<string, string> => ({ 'content-type': type, 'content-disposition': `inline; filename="${drawn.name}.${format}"`, 'cache-control': 'private, no-store' });
    if (format === 'svg') return c.body(drawn.svg, 200, head('image/svg+xml'));
    const png = await ctx.render.run('png', { svg: drawn.svg });
    return c.body(png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength) as ArrayBuffer, 200, head('image/png'));
  });

  reg.add({ method: 'post', path: '/goals/deck', summary: "A deck of one slide that shows a cut's picture as the caller sees it now, written into the caller's own space as the document goals; made again, it takes the place of the last one for that cut and year. Answers the deck's address", tag: 'goals', body: { cut: 'mine, everyone, or a scope by its id; by default the cut the place opens on for the caller', year: 'by default this year' }, auth: 'user' });
  app.post('/goals/deck', async (c) => {
    const p = principal(c);
    const b = await body(c, DeckBody);
    const year = b.year ?? Number(dayOf().slice(0, 4));
    const cut = cutNamed(await cutsFor(ctx, p, year, b.cut), b.cut);
    const ws = await personalWorkspace(ctx, p, 'author');
    const from = goalsFrom(cut.id, year);
    const made = await writeDeckFrom(ctx, p, from, `${ws.slug}/goals`, pictureName(cut.id, year));
    if (made.isError) throw badRequest(made.text);
    ctx.log.info('goals.deck', { cut: cut.id, year });
    return c.json({ url: documentUrl(ws.slug, 'goals', made.view), from });
  });

  return app;
}
