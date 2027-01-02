/**
 * Your Sprout over HTTP (VAN-5096, VAN-5097): a person's cards one at a
 * time, the form an admin gives them, and writing voices: a person's own,
 * a team space's, and the organization's, with their versions, their
 * suggestions, and their studies. Every change here is a signed-in
 * person's; an agent goes through the text addresses, where a card needs
 * its person in the conversation and a voice takes only suggestions.
 */
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import type { Principal } from '../auth/principal.ts';
import { body, principal } from './common.ts';
import { ADDED_MAX, tellAdmins, TOOL_ID } from '../admin-desk/report.ts';
import { AnswersSchema, PersonSchema } from '../cards/schema.ts';
import { saveCard, signedInPerson, undoCard } from '../cards/cards.ts';
import { sproutForm, writeSproutForm } from '../cards/form.ts';
import { badRequest, forbidden } from '../http.ts';
import { requireRoom } from '../roles.ts';
import { BringSchema, bringIn } from '../voice/bring.ts';
import { placePerson, type PersonVoice } from '../voice/model.ts';
import { changeVoice, liveVoice, ownerAt, requireChange, saveVoice, voiceVersion, voiceVersions, type Owner } from '../voice/store.ts';
import { askStudy, studyOf } from '../voice/study.ts';
import { AnswerSchema, openSuggestions, settleSuggestion } from '../voice/suggestions.ts';

/** The cards and the voice are what a person's agents follow, so only the person, signed in as themselves, changes them. */
function mine(p: Principal): Principal {
  if (p.viewAs || !signedInPerson(p)) throw forbidden('only the person, signed in, changes their own Sprout here; an agent writes instructions/@me/cards/<card> or voice/@me when they ask it to');
  return p;
}

/** A report carries the person's name to the admins, so only the person sends one: never an agent, and never an admin who looks at the hub as them. */
function tells(p: Principal): Principal {
  if (p.viewAs || !signedInPerson(p)) throw forbidden('only the person, signed in, tells the admins of a problem');
  return p;
}
const ProblemSchema = z.object({ tool: z.string().regex(TOOL_ID).optional(), text: z.string().max(ADDED_MAX).optional() }).strict();

const wholeNumber = (raw: string): number => {
  const v = Number(raw);
  if (!Number.isInteger(v) || v < 1) throw badRequest('a version is a whole number from 1');
  return v;
};

const CardSchema = z.object({ answers: AnswersSchema }).strict();
const UndoSchema = z.object({ version: z.number().int().min(1) }).strict();
const VoiceBody = z.object({ voice: z.unknown(), base: z.number().int().min(0) }).strict();
const PlaceSchema = z.object({ person: PersonSchema, group: z.string().min(1).max(40) }).strict();

const studied = (whose: string): string => (whose === "The caller's" ? 'how the caller writes, from the mail and Teams messages they sent' : 'how the team publishes, from the pages in its space');

export function yourSproutRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'post', path: '/me/sprout/problems', summary: "Tell the admins that a tool of the caller's, or something else about Vantage, may have a problem (VAN-3225): it becomes the caller's own request in the space the admins picked. A second report of a tool answers the request that still waits. Only the person, signed in", tag: 'auth', body: { tool: "the tool's id", text: 'what is wrong, in their own words' }, responses: { '200': '{ key, href, to, already? }', '400': 'nothing said, or no space here takes reports', '403': 'not the person, signed in' } });
  app.post('/me/sprout/problems', async (c) => c.json(await tellAdmins(ctx, tells(principal(c)), await body(c, ProblemSchema))));

  reg.add({ method: 'put', path: '/me/sprout/cards/:card', summary: "Save one of the caller's Sprout cards (about, talk, mail, work, week). A blank answer writes nothing. Only the person, signed in", tag: 'auth', body: { answers: 'each field of the card by its id' }, responses: { '200': '{ cards, version? }', '400': 'an answer the card does not ask, or one past the room their agents read', '403': 'not the person, signed in', '404': 'no such card' } });
  app.put('/me/sprout/cards/:card', async (c) => c.json(await saveCard(ctx, mine(principal(c)), c.req.param('card'), (await body(c, CardSchema)).answers)));

  reg.add({ method: 'post', path: '/me/sprout/cards/:card/undo', summary: 'Put one card back to what it said before a version changed it, as a new version; every other card stays as it is now', tag: 'auth', body: { version: 'the version to undo' }, responses: { '200': '{ cards, version? }', '404': 'no such version' } });
  app.post('/me/sprout/cards/:card/undo', async (c) => c.json(await undoCard(ctx, mine(principal(c)), c.req.param('card'), (await body(c, UndoSchema)).version)));

  reg.add({ method: 'get', path: '/admin/sprout-form', summary: "The organization's Sprout form: the cards turned off, the questions it added, and the ways of talking it sets for everyone", tag: 'admin', auth: 'admin', responses: { '200': '{ form: { off, questions, everyone } }' } });
  app.get('/admin/sprout-form', async (c) => c.json({ form: await sproutForm(ctx.dbRead, requireRoom(principal(c), 'sprout', 'read').orgId) }));

  reg.add({ method: 'put', path: '/admin/sprout-form', summary: 'Set the whole of it. It never changes what a person answered: a card or a question turned off is kept, and is there again when it is turned on. Admins only', tag: 'admin', auth: 'admin', body: { off: 'cards turned off', questions: '[{ id, card, kind: switch | text, label, writes, off? }]', everyone: 'ways of talking everyone gets' }, responses: { '200': '{ form }', '400': 'a form that does not read', '403': 'not an admin' } });
  app.put('/admin/sprout-form', async (c) => {
    const p = principal(c);
    if (!signedInPerson(p)) throw forbidden("the organization's Sprout form is set by an admin in person");
    return c.json({ form: await writeSproutForm(ctx, p, await body(c, z.unknown())) });
  });

  /** One set of routes for each owner a voice may have. */
  const voices = (base: string, whose: string, tag: string, owner: (c: Context<HubEnv>, p: Principal) => Promise<Owner>): void => {
    const at = async (c: Context<HubEnv>): Promise<{ p: Principal; o: Owner }> => { const p = principal(c); return { p, o: await owner(c, p) }; };

    reg.add({ method: 'get', path: base, summary: `${whose} writing voice: the one in force, its versions, what waits to be settled, and its newest study`, tag, responses: { '200': '{ version, voice, versions, suggestions, study? }' } });
    app.get(base, async (c) => {
      const { p, o } = await at(c);
      requireChange(p, o);
      const live = await liveVoice(ctx.dbRead, p.orgId, o);
      const [versions, suggestions, study] = await Promise.all([voiceVersions(ctx.dbRead, p.orgId, o), openSuggestions(ctx.dbRead, p.orgId, o, live.voice), studyOf(ctx.dbRead, p.orgId, o)]);
      return c.json({ ...live, versions, suggestions, ...(study ? { study } : {}) });
    });

    reg.add({ method: 'put', path: base, summary: `Save the whole of ${whose.toLowerCase()} writing voice, from the version it was opened at`, tag, body: { voice: 'the whole voice', base: 'the version it was opened at, 0 for none' }, responses: { '200': '{ version, voice }', '403': 'not its owner', '409': 'it moved on since' } });
    app.put(base, async (c) => {
      const { p, o } = await at(c);
      const b = await body(c, VoiceBody);
      return c.json(await saveVoice(ctx, p, o, b.voice, b.base));
    });

    reg.add({ method: 'get', path: `${base}/versions/:version`, summary: 'One version of it, whole', tag, responses: { '200': '{ version, voice }', '404': 'no such version' } });
    app.get(`${base}/versions/:version`, async (c) => {
      const { p, o } = await at(c);
      requireChange(p, o);
      const version = wholeNumber(c.req.param('version') ?? '');
      return c.json({ version, voice: await voiceVersion(ctx.dbRead, p.orgId, o, version) });
    });

    reg.add({ method: 'post', path: `${base}/versions/:version/restore`, summary: 'Make an earlier version live again, as a new one', tag, responses: { '200': '{ version, voice }', '404': 'no such version' } });
    app.post(`${base}/versions/:version/restore`, async (c) => {
      const { p, o } = await at(c);
      requireChange(p, o);
      const old = await voiceVersion(ctx.db, p.orgId, o, wholeNumber(c.req.param('version') ?? ''));
      return c.json(await changeVoice(ctx, p, o, () => old, 'restore'));
    });

    reg.add({ method: 'post', path: `${base}/bring`, summary: 'Bring in what somebody already wrote, from a page or a file. A profile goes in whole while the voice says nothing yet; after that, and for writing they only like, what it would change waits as suggestions', tag, body: { page: "a page's link", text: "or a file's words", as: 'profile | like' }, responses: { '200': '{ version? , asks? }', '400': 'nothing to read there', '429': 'over a model limit' } });
    app.post(`${base}/bring`, async (c) => {
      const { p, o } = await at(c);
      return c.json(await bringIn(ctx, p, o, await body(c, BringSchema)));
    });

    reg.add({ method: 'post', path: `${base}/study`, summary: `Study ${studied(whose)}, in the background; what it finds waits as suggestions. One that runs already is answered as it stands`, tag, responses: { '200': '{ study }', '400': 'Sprout is not set up here' } });
    app.post(`${base}/study`, async (c) => {
      const { p, o } = await at(c);
      return c.json({ study: await askStudy(ctx, p, o) });
    });

    reg.add({ method: 'post', path: `${base}/suggestions/:id`, summary: 'Settle one suggestion: take it, with your own words in place of its when you like, or say no and why. A no is kept, and it is not suggested again', tag, body: { take: 'true or false', after: 'your words in place of its', pick: 'which sample, for a pick', before: 'true to go on writing as you did before, for a change over time', said: 'why not' }, responses: { '200': '{ version, voice }', '404': 'no such suggestion', '409': 'settled already, or the words it changes moved on' } });
    app.post(`${base}/suggestions/:id`, async (c) => {
      const { p, o } = await at(c);
      return c.json(await settleSuggestion(ctx, p, o, c.req.param('id') ?? '', await body(c, AnswerSchema)));
    });
  };
  voices('/me/sprout/voice', "The caller's", 'auth', async (_c, p) => ({ kind: 'person', userId: p.userId }));
  voices('/workspaces/:workspace/voice', "A team space's", 'workspaces', (c, p) => ownerAt(ctx, p, c.req.param('workspace')));
  voices('/admin/voice', "The organization's", 'admin', async () => ({ kind: 'org' }));

  reg.add({ method: 'post', path: '/me/sprout/voice/place', summary: "Put a person in one group of the caller's voice by name, and take them out of every other", tag: 'auth', body: { person: '{ name, email? }', group: "the group's id" }, responses: { '200': '{ version, voice }', '400': 'no such group' } });
  app.post('/me/sprout/voice/place', async (c) => {
    const p = mine(principal(c));
    const b = await body(c, PlaceSchema);
    return c.json(await changeVoice(ctx, p, { kind: 'person', userId: p.userId }, (v) => {
      if (!(v as PersonVoice).groups.some((g) => g.id === b.group)) throw badRequest(`there is no group ${b.group}`);
      return placePerson(v as PersonVoice, b.person, b.group);
    }));
  });

  return app;
}
