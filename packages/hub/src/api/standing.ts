/**
 * A person's own layer over HTTP (VAN-5081): their standing instructions
 * with the layers above them, every version of it and of their facts, the
 * first import of their own instruction file, and suggestions on a draft.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import type { Principal } from '../auth/principal.ts';
import { body, principal } from './common.ts';
import { audit } from '../audit.ts';
import { badRequest, forbidden, notFound } from '../http.ts';
import { importStanding, isVersioned, originalOf, restorable, textOf, versionOf, versions, VERSIONED, type VersionedName } from '../prefs/history.ts';
import { IMPORT_MAX, STANDING_MAX } from '../prefs/model.ts';
import { readPrefs, writePrefs } from '../prefs/repo.ts';
import { suggestStanding, type Above } from '../prefs/suggest.ts';
import { sessionLayers } from '../sprout/layers-text.ts';
import { overRoom, standingRoom } from '../sprout/stack.ts';

/** Only a person has a layer of their own. */
function person(p: Principal): Principal {
  if (p.connector || p.token?.kind === 'automation' || p.module) throw forbidden('only a person has their own instructions');
  return p;
}

/** A change to what the person's agents follow is theirs alone, signed in: a token, which an agent may hold, never makes one. */
function signedIn(p: Principal): Principal {
  if (p.via === 'token' || p.via === 'issuer') throw forbidden('only the person, signed in, changes their own instructions');
  return person(p);
}

function nameOf(raw: string): VersionedName {
  if (!isVersioned(raw)) throw badRequest(`${raw} keeps no versions; ${VERSIONED.join(' and ')} do`);
  return raw;
}

function versionNumber(raw: string): number {
  const v = Number(raw);
  if (!Number.isInteger(v) || v < 1) throw badRequest('a version is a whole number from 1');
  return v;
}

/** Each layer above the person's own that reaches them, highest first (VAN-5081 point 5). */
async function above(ctx: AppContext, p: Principal): Promise<Above[]> {
  const l = await sessionLayers(ctx, p);
  return [
    ...(l.estate.trim() ? [{ layer: 'estate' as const, name: 'estate', text: l.estate.trim() }] : []),
    ...(l.domains ?? []).flatMap((d) => (d.text.trim() ? [{ layer: 'domain' as const, name: d.name, text: d.text.trim() }] : [])),
    ...(l.persona?.text.trim() ? [{ layer: 'persona' as const, name: l.persona.name, text: l.persona.text.trim() }] : []),
    ...l.workspaces.flatMap((w) => (w.text.trim() ? [{ layer: 'workspace' as const, name: w.slug, text: w.text.trim() }] : [])),
  ];
}

/** Brings a person's own instruction file in, once, and keeps the act on their record: the route and the session-start hook both call it. */
export async function importOwn(ctx: AppContext, p: Principal, text: string): Promise<Awaited<ReturnType<typeof importStanding>>> {
  const done = await importStanding(ctx.db, p.userId, text);
  if (done.kept !== 'already') await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'me.standing.import', surface: p.surface, target: `user:${p.userId}`, details: { kept: done.kept, version: done.version, size: done.size } });
  ctx.log.info('me.standing.import', { userId: p.userId, kept: done.kept });
  return done;
}

const ImportSchema = z.object({ text: z.string().min(1).max(IMPORT_MAX) }).strict();
const DraftSchema = z.object({ draft: z.string().max(IMPORT_MAX) }).strict();

export function standingRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'get', path: '/me/standing', summary: "The caller's standing instructions as their settings page shows them: the text, its size against the cap, every version, the original their own file held, and each layer above theirs that reaches them", tag: 'auth', responses: { '200': '{ text, size, max (the room the stack leaves, VAN-0027), over, stack: { size, budget }, versions, original?, above }' } });
  app.get('/me/standing', async (c) => {
    const p = person(principal(c));
    const text = (await readPrefs(ctx.dbRead, p.userId))['sprout.instructions'];
    const [list, original, layers, room] = await Promise.all([versions(ctx.dbRead, p.userId, 'sprout.instructions'), originalOf(ctx.dbRead, p.userId), above(ctx, p), standingRoom(ctx, p)]);
    return c.json({ text, size: text.length, max: room.room, over: text.length > room.room, stack: { size: room.above + text.length, budget: room.budget }, versions: list, ...(original ? { original } : {}), above: layers.map((a) => ({ ...a, size: a.text.length })) });
  });

  reg.add({ method: 'get', path: '/me/prefs/:name/versions', summary: `Every version of one of the caller's own layers, newest first: ${VERSIONED.join(', ')}`, tag: 'auth', responses: { '200': '{ versions }', '400': 'a preference that keeps no versions' } });
  app.get('/me/prefs/:name/versions', async (c) => {
    const p = person(principal(c));
    return c.json({ versions: await versions(ctx.dbRead, p.userId, nameOf(c.req.param('name'))) });
  });

  reg.add({ method: 'get', path: '/me/prefs/:name/versions/:version', summary: 'One version of one of the caller\'s own layers, its value and its text, and whether it may be restored', tag: 'auth', responses: { '200': '{ version, value, text, restorable }', '404': 'no such version' } });
  app.get('/me/prefs/:name/versions/:version', async (c) => {
    const p = person(principal(c));
    const name = nameOf(c.req.param('name'));
    const v = await versionOf(ctx.dbRead, p.userId, name, versionNumber(c.req.param('version')));
    if (!v) throw notFound(`version ${c.req.param('version')} of ${name}`);
    return c.json({ ...v, text: textOf(v.value), restorable: restorable(name, v.value) });
  });

  reg.add({ method: 'post', path: '/me/prefs/:name/versions/:version/restore', summary: `Makes one earlier version of the caller's own layer live again, as a new version. A version of standing instructions over ${STANDING_MAX} characters is view only. Only the person, signed in`, tag: 'auth', responses: { '200': '{ prefs }', '400': 'a version over the cap', '403': 'not the person, signed in', '404': 'no such version' } });
  app.post('/me/prefs/:name/versions/:version/restore', async (c) => {
    const p = signedIn(principal(c));
    const name = nameOf(c.req.param('name'));
    if (name === 'sprout.cards') throw badRequest('put a card back at /me/sprout/cards/<card>/undo, one at a time');
    const version = versionNumber(c.req.param('version'));
    const v = await versionOf(ctx.db, p.userId, name, version);
    if (!v) throw notFound(`version ${version} of ${name}`);
    if (!restorable(name, v.value)) throw badRequest(`version ${version} holds ${v.size} characters, over the ${STANDING_MAX} a save may hold; view it and copy from it instead`);
    const over = name === 'sprout.instructions' ? overRoom(await standingRoom(ctx, p), v.size) : undefined;
    if (over) throw badRequest(`version ${version} cannot come back as it is: ${over}; view it and copy from it instead`);
    const prefs = await writePrefs(ctx.db, p.userId, { [name]: v.value }, 'restore');
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'me.prefs.restore', surface: p.surface, target: `user:${p.userId}`, details: { name, version } });
    return c.json({ prefs });
  });

  reg.add({ method: 'post', path: '/me/standing/import', summary: `Brings the caller's own instruction file in, once (VAN-5081). With no standing instructions of theirs it becomes them, whole even over ${STANDING_MAX} characters; with their own saved it is kept aside as their original. A second import changes nothing. The Vantage plugin sends it as the person`, tag: 'auth', body: { text: 'what their instruction file held, without the stack the plugin wrote' }, responses: { '200': "{ kept: 'live' | 'aside' | 'already', version?, size? }", '403': 'not a person' } });
  app.post('/me/standing/import', async (c) => {
    const p = person(principal(c));
    const { text } = await body(c, ImportSchema);
    return c.json(await importOwn(ctx, p, text));
  });

  reg.add({ method: 'post', path: '/me/standing/suggest', summary: "Suggestions on a draft of the caller's standing instructions: the lines that repeat or clash with a layer above theirs, and a trimmed draft. It saves nothing, and is charged to the caller as one small ask of the model", tag: 'auth', body: { draft: 'the text to look at' }, responses: { '200': '{ repeats, clashes, trimmed }', '429': 'over a model limit' } });
  app.post('/me/standing/suggest', async (c) => {
    const p = person(principal(c));
    const { draft } = await body(c, DraftSchema);
    return c.json(await suggestStanding(ctx, p, draft, await above(ctx, p)));
  });

  return app;
}
