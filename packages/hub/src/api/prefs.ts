/** The caller's preferences over HTTP: the settings that follow a person to every device (prefs/model.ts names them), and the organization's defaults an admin sets for everyone. */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal } from './common.ts';
import { badRequest, forbidden } from '../http.ts';
import { isPersonal, isPrefName, PREF_NAMES, PrefsPatchSchema, type PrefName } from '../prefs/model.ts';
import { clearOrgPref, clearPref, readOrgPrefs, readPrefs, writeOrgPrefs, writePrefs } from '../prefs/repo.ts';
import { requireRoom } from '../roles.ts';
import { overRoom, standingRoom } from '../sprout/stack.ts';

/** The personal preferences among some names: the ones only the person, signed in, sets, and no organization keeps a default for. */
const personal = (names: readonly string[]): PrefName[] => names.filter(isPrefName).filter(isPersonal);

export function prefRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  /** A personal preference is the person's own words to their agent: a token, which an agent may hold, never sets or clears one. */
  const own = (via: string | undefined, names: readonly string[]): void => {
    const mine = personal(names);
    // A card is saved by itself, so its answers are held to what it asks and its agent's reach (VAN-5096).
    if (mine.includes('sprout.cards')) throw badRequest('save a card at /me/sprout/cards/<card>, one at a time');
    if (mine.length && (via === 'token' || via === 'issuer')) throw forbidden(`only the person, signed in, sets ${mine.join(', ')}`);
  };

  reg.add({ method: 'get', path: '/me/prefs', summary: `The caller's preferences, each one they never set at the organization's default, else the hub's: ${PREF_NAMES.join(', ')}`, tag: 'auth', responses: { '200': '{ prefs: { <name>: value } }' } });
  app.get('/me/prefs', async (c) => c.json({ prefs: await readPrefs(ctx.dbRead, principal(c).userId) }));

  reg.add({ method: 'put', path: '/me/prefs', summary: 'Set the preferences named; a name left out keeps its value, and an unknown name or a value of the wrong shape is refused. Only a person has preferences, and only signed in, never with a token, sets one that is theirs alone (sprout.instructions)', tag: 'auth', body: { '<name>': `the value, by name: ${PREF_NAMES.join(', ')}` }, responses: { '200': '{ prefs }', '400': 'an unknown name or a value of the wrong shape', '403': 'not a person' } });
  app.put('/me/prefs', async (c) => {
    const p = principal(c);
    if (p.connector || p.token?.kind === 'automation' || p.module) throw forbidden('only a person has preferences');
    const patch = await body(c, PrefsPatchSchema);
    own(p.via, Object.keys(patch));
    // Only the first import holds more (VAN-5081 point 4): a save waits until the person trims it, under the room the rest of their stack leaves (VAN-0027).
    const standing = patch['sprout.instructions'];
    const over = standing ? overRoom(await standingRoom(ctx, p), standing.length, (await readPrefs(ctx.db, p.userId))['sprout.instructions'].length) : undefined;
    if (over) throw badRequest(over);
    const prefs = await writePrefs(ctx.db, p.userId, patch);
    ctx.log.info('me.prefs', { userId: p.userId, set: Object.keys(patch) });
    return c.json({ prefs });
  });

  reg.add({ method: 'delete', path: '/me/prefs/:name', summary: 'Put one preference back on its default. Only a person has preferences', tag: 'auth', responses: { '200': '{ prefs }', '400': 'a name the hub does not know', '403': 'not a person' } });
  app.delete('/me/prefs/:name', async (c) => {
    const p = principal(c);
    if (p.connector || p.token?.kind === 'automation' || p.module) throw forbidden('only a person has preferences');
    const name = c.req.param('name');
    if (!isPrefName(name)) throw badRequest(`${name} is not a preference; the hub knows ${PREF_NAMES.join(', ')}`);
    own(p.via, [name]);
    const prefs = await clearPref(ctx.db, p.userId, name);
    ctx.log.info('me.prefs.clear', { userId: p.userId, name });
    return c.json({ prefs });
  });

  reg.add({ method: 'get', path: '/admin/prefs', summary: "The organization's defaults for everyone's preferences: each name an admin set. A person's own value wins over these, and these over the hub's", tag: 'admin', auth: 'admin', responses: { '200': '{ prefs: { <name>: value } }' } });
  app.get('/admin/prefs', async (c) => {
    const p = requireRoom(principal(c), 'hub', 'read');
    return c.json({ prefs: await readOrgPrefs(ctx.dbRead, p.orgId) });
  });

  reg.add({ method: 'put', path: '/admin/prefs', summary: "Set the organization's defaults named, for everyone who never set their own; an unknown name, a value of the wrong shape, or a preference that is each person's own is refused. Admins only", tag: 'admin', auth: 'admin', body: { '<name>': `the value, by name: ${PREF_NAMES.join(', ')}` }, responses: { '200': '{ prefs }', '400': 'an unknown name or a value of the wrong shape', '403': 'not an admin' } });
  app.put('/admin/prefs', async (c) => {
    const p = requireRoom(principal(c), 'hub', 'act');
    if (p.connector || p.token?.kind === 'automation' || p.module || p.agent) throw forbidden("an organization's defaults are set by an admin in person");
    const patch = await body(c, PrefsPatchSchema);
    const mine = personal(Object.keys(patch));
    if (mine.length) throw badRequest(`${mine.join(', ')} is each person's own; an organization keeps no default for it`);
    const prefs = await writeOrgPrefs(ctx.db, p.orgId, p.userId, patch);
    ctx.log.info('org.prefs', { userId: p.userId, set: Object.keys(patch) });
    return c.json({ prefs });
  });

  reg.add({ method: 'delete', path: '/admin/prefs/:name', summary: "Take one organization default away; everyone who never set their own follows the hub's default again. Admins only", tag: 'admin', auth: 'admin', responses: { '200': '{ prefs }', '400': 'a name the hub does not know', '403': 'not an admin' } });
  app.delete('/admin/prefs/:name', async (c) => {
    const p = requireRoom(principal(c), 'hub', 'act');
    if (p.connector || p.token?.kind === 'automation' || p.module || p.agent) throw forbidden("an organization's defaults are set by an admin in person");
    const name = c.req.param('name');
    if (!isPrefName(name)) throw badRequest(`${name} is not a preference; the hub knows ${PREF_NAMES.join(', ')}`);
    if (isPersonal(name)) throw badRequest(`${name} is each person's own; an organization keeps no default for it`);
    const prefs = await clearOrgPref(ctx.db, p.orgId, name);
    ctx.log.info('org.prefs.clear', { userId: p.userId, name });
    return c.json({ prefs });
  });

  return app;
}
