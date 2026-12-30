/** Badges and people's pages over HTTP (VAN-5102). */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { Principal } from '../auth/principal.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { adminBadges, setBadgeState } from '../badges/admin.ts';
import { badgeCard } from '../badges/card.ts';
import { DOOR_DEEDS, noteDeed, ownHand } from '../badges/did.ts';
import { closeFounders, foundersOf, giveFounders, saveFounder, withdrawFounder } from '../badges/founders.ts';
import { badgeNews, noteLooked, noteTold } from '../badges/news.ts';
import { chiefTry } from '../badges/progress.ts';
import { pickBadges, pressPrestige } from '../badges/press.ts';
import { PICKS } from '../badges/read.ts';
import { ownWorkspaces } from '../authz.ts';
import { cardOf, isMine, personNamed } from '../people/profile.ts';
import { forbidden, notFound } from '../http.ts';
import { can, requirePlatform } from '../roles.ts';
import { body, principal } from './common.ts';

/** The person themselves, signed in: never an agent, a token, or an admin viewing as them. */
function byHand(p: Principal, what: string): Principal {
  if (!ownHand(p)) throw forbidden(`${what}: signed in, by your own hand. An agent, a token, or an admin viewing as you may not`);
  return p;
}
const When = z.object({ upTo: z.iso.datetime() }).strict();
const BadgeId = z.string().min(1).max(120);

export function badgeRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const tag = 'badges';
  const HAND = { '403': 'an agent, a token, or an admin viewing as someone' };

  reg.add({ method: 'post', path: '/badges/did', summary: 'Note a small thing the person did on a page, for their badges: presenting a deck, comparing two versions. Only their own hand, signed in, in a browser', tag, auth: 'user', body: { deed: `one of ${DOOR_DEEDS.join(', ')}` }, responses: { '200': '{ ok }', ...HAND } });
  app.post('/badges/did', async (c) => {
    const p = byHand(principal(c), 'only what a person does is noted');
    const { deed } = await body(c, z.object({ deed: z.enum(DOOR_DEEDS) }).strict());
    await noteDeed(ctx.db, p.userId, deed);
    return c.json({ ok: true });
  });

  reg.add({ method: 'get', path: '/badges/news', summary: 'What the person was not told yet about their badges: what they earned or were given, each with why, and good news about ones they hold. Empty while badges are off', tag, auth: 'user', responses: { '200': '{ news?: { show, count, away, lines, about, added, unseen, upTo } }', ...HAND } });
  app.get('/badges/news', async (c) => {
    const p = byHand(principal(c), "a person's badge news is theirs");
    const news = await badgeNews(ctx, p);
    return c.json(news ? { news } : {});
  });

  reg.add({ method: 'get', path: '/badges/try', summary: 'One first the person has not tried with their chief of staff, and the words that would do it, for the card to offer', tag, auth: 'user', responses: { '200': '{ try?: { art, ask } }', ...HAND } });
  app.get('/badges/try', async (c) => {
    const next = await chiefTry(ctx.db, byHand(principal(c), "what a person tried is theirs"));
    return c.json(next ? { try: next } : {});
  });

  reg.add({ method: 'post', path: '/badges/told', summary: 'Note that a page showed the person their badge news, so no other device tells it again', tag, auth: 'user', body: { upTo: 'the upTo the news came with' }, responses: { '200': '{ ok }', ...HAND } });
  app.post('/badges/told', async (c) => {
    const p = byHand(principal(c), 'only the person reads their news');
    await noteTold(ctx.db, p.userId, new Date((await body(c, When)).upTo));
    return c.json({ ok: true });
  });

  reg.add({ method: 'post', path: '/badges/looked', summary: 'Note that the person looked at their own badges. From their first look, others see them too', tag, auth: 'user', body: { upTo: 'when the page they looked at was read' }, responses: { '200': '{ ok }', ...HAND } });
  app.post('/badges/looked', async (c) => {
    const p = byHand(principal(c), 'only the person looks at their badges first');
    await noteLooked(ctx.db, p.userId, new Date((await body(c, When)).upTo));
    return c.json({ ok: true });
  });

  reg.add({ method: 'put', path: '/badges/picks', summary: `Choose the badges that stand first on the person's page, in order, up to ${PICKS}; an empty list goes back to the ones that stand out`, tag, auth: 'user', body: { badges: 'badge ids, each one they hold' }, responses: { '200': '{ ok }', ...HAND } });
  app.put('/badges/picks', async (c) => {
    const p = byHand(principal(c), 'a person picks their own badges');
    await pickBadges(ctx, p, (await body(c, z.object({ badges: z.array(BadgeId).max(PICKS) }).strict())).badges, PICKS);
    return c.json({ ok: true });
  });

  reg.add({ method: 'post', path: '/badges/:id/prestige', summary: "Press prestige on a badge at gold: a star, and the next round from bronze. The count stays, and the gold stays in the badge's history. Only the person presses it", tag, auth: 'user', params: ['id'], body: { round: 'the round it opens: 1 the first time' }, responses: { '200': '{ ok }', ...HAND, '409': 'the badge is not at gold' } });
  app.post('/badges/:id/prestige', async (c) => {
    const p = byHand(principal(c), 'only the person presses prestige');
    const { round } = await body(c, z.object({ round: z.number().int().min(1).max(1000) }).strict());
    await pressPrestige(ctx, p, c.req.param('id'), round);
    return c.json({ ok: true });
  });

  reg.add({ method: 'get', path: '/people/:who/card', summary: 'The card over a face: who a person is, what they run, and their first three badges, as the reader may see them', tag: 'people', auth: 'user', params: ['who'], responses: { '200': '{ id, name, role?, team?, runs, badges }', '404': 'no such person' } });
  app.get('/people/:who/card', async (c) => {
    const p = principal(c);
    return c.json(await cardOf(ctx, p, await personNamed(ctx, p, c.req.param('who'))));
  });

  reg.add({ method: 'get', path: '/badges/:id/card', summary: 'The card over a badge: what it is for, how it is earned, what each level asks for, and how many people here have it. How far to the next level is on the reader\'s own alone. `of` names whose it is, the reader without it; `as=others` shows the reader their own as everyone else sees it; `list=1` is the badge itself and nobody\'s, for whoever reads the admins\' list', tag, auth: 'user', params: ['id'], query: ['of', 'as', 'list'], responses: { '200': '{ card }', '404': 'no such badge, or the reader is not shown it' } });
  app.get('/badges/:id/card', async (c) => {
    const p = principal(c);
    const list = c.req.query('list') === '1';
    if (list && !can(p, 'people', 'read')) throw notFound('badge');
    const user = list ? p.userId : (await personNamed(ctx, p, c.req.query('of') ?? p.userId)).id;
    const opens = new Set((await ownWorkspaces(ctx.db, p)).map((w) => w.id));
    const card = await badgeCard(ctx.db, p, c.req.param('id'), list ? 'list' : { user, mine: isMine(p, user) && c.req.query('as') !== 'others' }, opens);
    if (!card) throw notFound('badge');
    return c.json({ card });
  });

  const PLATFORM = { '403': 'not a Platform admin, or not by hand' };
  reg.add({ method: 'get', path: '/admin/badges', summary: "Whether badges are on, how many people hold each, never who, and the founding members given and saved. A Platform admin's call", tag: 'admin', auth: 'admin', responses: { '200': '{ badges, founders }', ...PLATFORM } });
  app.get('/admin/badges', async (c) => {
    const p = requirePlatform(principal(c));
    return c.json({ badges: await adminBadges(ctx.db, p.orgId), founders: await foundersOf(ctx.db, p.orgId) });
  });

  reg.add({ method: 'put', path: '/admin/badges', summary: "Turn badges on, off, or to practice, where only admins see how many people would hold each. Turning them off keeps everything. A Platform admin's call, audited", tag: 'admin', auth: 'admin', body: { state: 'on, off, or practice' }, responses: { '200': '{ badges }', ...PLATFORM } });
  app.put('/admin/badges', async (c) => {
    const p = requirePlatform(principal(c));
    await setBadgeState(ctx, p, (await body(c, z.object({ state: z.enum(['on', 'off', 'practice']) }).strict())).state);
    return c.json({ badges: await adminBadges(ctx.db, p.orgId) });
  });

  /** Founding Member is a person's to give: no agent of an admin's gives it for them. */
  const giver = (p: Principal): Principal => byHand(requirePlatform(p), 'Founding Member is given by a Platform admin');
  const Words = z.object({ person: z.string().min(1).max(320), words: z.string().trim().min(1).max(200), waits: z.string().trim().max(120).default('') }).strict();
  reg.add({ method: 'post', path: '/admin/badges/founders', summary: 'Write what a founding member did, to give now or later. Until it is given, only the admins who may give it see it. Audited', tag: 'admin', auth: 'admin', body: { person: 'their address or account id', words: 'what they did, in a line', waits: 'what it waits for, or nothing when it is ready to give' }, responses: { '200': '{ founders }', ...PLATFORM, '409': 'the list is closed' } });
  app.post('/admin/badges/founders', async (c) => {
    const p = giver(principal(c));
    const a = await body(c, Words);
    await saveFounder(ctx, p, (await personNamed(ctx, p, a.person)).id, a.words, a.waits);
    return c.json({ founders: await foundersOf(ctx.db, p.orgId) });
  });

  reg.add({ method: 'post', path: '/admin/badges/founders/give', summary: 'Give Founding Member to people whose words are written. Audited', tag: 'admin', auth: 'admin', body: { people: 'account ids' }, responses: { '200': '{ founders }', ...PLATFORM, '409': 'the list is closed' } });
  app.post('/admin/badges/founders/give', async (c) => {
    const p = giver(principal(c));
    await giveFounders(ctx, p, (await body(c, z.object({ people: z.array(z.string().min(1).max(200)).min(1).max(100) }).strict())).people);
    return c.json({ founders: await foundersOf(ctx.db, p.orgId) });
  });

  reg.add({ method: 'post', path: '/admin/badges/founders/close', summary: 'Close the list of founding members for good. Audited', tag: 'admin', auth: 'admin', responses: { '200': '{ founders }', ...PLATFORM, '409': 'already closed' } });
  app.post('/admin/badges/founders/close', async (c) => {
    const p = giver(principal(c));
    await closeFounders(ctx, p);
    return c.json({ founders: await foundersOf(ctx.db, p.orgId) });
  });

  reg.add({ method: 'delete', path: '/admin/badges/founders/:id', summary: 'Take Founding Member back, or take a saved one off the list. Audited', tag: 'admin', auth: 'admin', params: ['id'], responses: { '200': '{ founders }', ...PLATFORM, '404': 'not on the list' } });
  app.delete('/admin/badges/founders/:id', async (c) => {
    const p = giver(principal(c));
    await withdrawFounder(ctx, p, c.req.param('id'));
    return c.json({ founders: await foundersOf(ctx.db, p.orgId) });
  });

  return app;
}
