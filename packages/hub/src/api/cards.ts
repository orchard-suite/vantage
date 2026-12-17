/**
 * A card's way out that is not an answer (VAN-0014 points 6 and 7):
 * Explain, one press, in place. The other two ways are an answer, on the
 * item's own routes, and a conversation, which the page opens with Sprout;
 * leaving a card for one is counted here (point 9). The daily cold reader
 * reads the cards agents wrote through it too (point 5).
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { dayCards, keepRead } from '../desk/cold-cards.ts';
import { explain, explainedOn, leftForTalk } from '../desk/explain.ts';
import { dayTitles, keepTitleRead } from '../desk/cold-titles.ts';
import { backlogCounts } from '../desk/title-backlog.ts';
import { requirePlatform } from '../roles.ts';
import { barOf, jsonAsk, titleJudgeSetting, writeTitleJudge } from '../writing/title-judge.ts';
import type { HubEnv } from '../web/env.ts';
import { body, principal } from './common.ts';
import type { OpenApiRegistry } from './openapi.ts';

export function cardRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const CardBody = z.object({ card: z.string().min(1).max(600) }).strict();
  reg.add({
    method: 'post',
    path: '/cards/:item/explain',
    summary: "Explain a card on an item, in place (VAN-0014 point 7): what this is, what happened since the reader last acted, and what each answer does. The agent working the item writes it, on its next beat; with none, Sprout does, in a few seconds. The answer says who is writing, and GET reads what the card shows. It answers nothing, moves nothing, and the question stays open. A person's press only",
    tag: 'cards',
    params: ['item'],
    body: { card: 'the card, by its id: an open question, or an approval card' },
    auth: 'user',
    responses: { '200': 'who is writing it: writing is agent or sprout', '404': 'no agent works the item and this hub has no Sprout', '409': 'the item no longer shows this card' },
  });
  app.post('/cards/:item/explain', async (c) => c.json(await explain(ctx, principal(c), c.req.param('item'), (await body(c, CardBody)).card)));
  reg.add({ method: 'get', path: '/cards/:item/explain', summary: "What a card's Explain shows now: the words and who wrote them, who is writing them, or that Sprout could not. A card with none answers an empty object", tag: 'cards', params: ['item'], query: ['card'], auth: 'user', responses: { '200': 'text and by, or writing, or failed' } });
  app.get('/cards/:item/explain', async (c) => c.json(await explainedOn(ctx, principal(c), c.req.param('item'), c.req.query('card') ?? '')));
  reg.add({
    method: 'post',
    path: '/cards/:item/back',
    summary: "The reader left a card for a conversation (Something else, VAN-0014 point 6): a question back, or an instruction. It is counted as a miss against whoever wrote the card (point 9). It answers nothing, moves nothing, and the question stays open. A person's press only",
    tag: 'cards',
    params: ['item'],
    body: { card: 'the card, by its id' },
    auth: 'user',
    responses: { '204': 'counted', '409': 'the item no longer shows this card' },
  });
  app.post('/cards/:item/back', async (c) => {
    await leftForTalk(ctx, principal(c), c.req.param('item'), (await body(c, CardBody)).card);
    return c.body(null, 204);
  });
  reg.add({ method: 'get', path: '/cards/unread', summary: "The open cards agents wrote that the daily cold reader has not read (VAN-0014 point 5), oldest first, each as the plain facts its reader sees. For the eval run; a platform admin's call", tag: 'cards', auth: 'user', responses: { '200': 'cards: item, card, text' } });
  app.get('/cards/unread', async (c) => c.json({ cards: await dayCards(ctx, principal(c)) }));
  const ReadBody = z.object({ card: z.string().min(1).max(600), pass: z.boolean(), why: z.string().max(4_000) }).strict();
  reg.add({ method: 'post', path: '/cards/:item/read', summary: "Keeps the cold reader's verdict on a card. A card that fails is a miss against whoever wrote it (VAN-0014 points 5 and 9). A card is read once: a second verdict changes nothing. A platform admin's call", tag: 'cards', params: ['item'], body: { card: 'the card, by its id', pass: 'whether the reader could act on it', why: "the judge's reason" }, auth: 'user', responses: { '204': 'kept', '409': 'the item no longer shows this card' } });
  app.post('/cards/:item/read', async (c) => {
    await keepRead(ctx, principal(c), c.req.param('item'), await body(c, ReadBody));
    return c.body(null, 204);
  });
  reg.add({ method: 'get', path: '/titles/unread', summary: "The titles agents wrote this week, for open items and records, that the cold reader has not read in their present words (VAN-0023), oldest first, each with where the reader meets it and the lines under it to rewrite from. all=true reads every open item a person or an agent titled and every record that waits on a ruling, to rewrite a hub's backlog. For the eval run; a platform admin's call", tag: 'cards', query: ['all'], auth: 'user', responses: { '200': 'titles: what, ref, title, where, opening' } });
  app.get('/titles/unread', async (c) => c.json({ titles: await dayTitles(ctx, principal(c), c.req.query('all') === 'true') }));
  const TitleBody = z.object({ what: z.enum(['item', 'record']), ref: z.string().min(1).max(80), title: z.string().min(1).max(400), pass: z.boolean(), why: z.string().max(4_000), rewrite: z.string().max(400).optional() }).strict();
  reg.add({ method: 'post', path: '/titles/read', summary: "Keeps the cold reader's verdict on a title, once (VAN-0023). A title that fails is a miss against whoever wrote it, and its rewrite takes its place when it is one a newcomer reads, with a note on the item that keeps the old one. A platform admin's call", tag: 'cards', body: { what: 'item or record', ref: "the item's key or the record's citation", title: 'the title as it was read', pass: 'whether a newcomer could read it', why: "the judge's reason", rewrite: 'with a fail: the title that passes' }, auth: 'user', responses: { '200': 'done: kept, mended, or read before; refused: why a rewrite was not taken', '409': 'the title changed since it was read' } });
  app.post('/titles/read', async (c) => c.json(await keepTitleRead(ctx, principal(c), await body(c, TitleBody))));
  reg.add({ method: 'get', path: '/admin/title-judge', summary: "The title judge (VAN-0023): the one model that reads an agent's titles, the bar it passes at, whether the hub can reach a model, and how far the rewording of every title has gone. A platform admin's call", tag: 'admin', auth: 'admin', responses: { '200': 'setting, bar, reachable, reworded, left' } });
  app.get('/admin/title-judge', async (c) => {
    const p = principal(c);
    requirePlatform(p);
    const setting = await titleJudgeSetting(ctx, p.orgId);
    return c.json({ setting, bar: setting.model ? barOf(setting, setting.model) : null, reachable: Boolean(jsonAsk(ctx)), ...(await backlogCounts(ctx, p.orgId, setting.reach === 'open')) });
  });
  reg.add({ method: 'put', path: '/admin/title-judge', summary: "Set the title judge (VAN-0023): model names the one model that reads every title an agent writes, and bars a pass bar for a model over the measured ones. backlog: true rewords every title the hub holds, outside a mirror's spaces, as the admin who turned it on, and turns itself off when nothing is left. Audited", tag: 'admin', auth: 'admin', body: { model: 'claude-haiku-5-5', bars: '{"claude-haiku": 4}', backlog: 'true to reword every title', reach: 'open: open items alone; all: closed ones too' } });
  app.put('/admin/title-judge', async (c) => {
    const p = principal(c);
    requirePlatform(p);
    return c.json({ setting: await writeTitleJudge(ctx, p, await c.req.json().catch(() => null), p.surface) });
  });
  return app;
}
