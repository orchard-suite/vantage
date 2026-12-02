/** The caller's preferences over HTTP: the settings that follow a person to every device (prefs/model.ts names them). */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal } from './common.ts';
import { badRequest, forbidden } from '../http.ts';
import { isPrefName, PREF_NAMES, PrefsPatchSchema } from '../prefs/model.ts';
import { clearPref, readPrefs, writePrefs } from '../prefs/repo.ts';

export function prefRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'get', path: '/me/prefs', summary: `The caller's preferences, each one they never set at its default: ${PREF_NAMES.join(', ')}`, tag: 'auth', responses: { '200': '{ prefs: { <name>: value } }' } });
  app.get('/me/prefs', async (c) => c.json({ prefs: await readPrefs(ctx.dbRead, principal(c).userId) }));

  reg.add({ method: 'put', path: '/me/prefs', summary: 'Set the preferences named; a name left out keeps its value, and an unknown name or a value of the wrong shape is refused. Only a person has preferences', tag: 'auth', body: { '<name>': `the value, by name: ${PREF_NAMES.join(', ')}` }, responses: { '200': '{ prefs }', '400': 'an unknown name or a value of the wrong shape', '403': 'not a person' } });
  app.put('/me/prefs', async (c) => {
    const p = principal(c);
    if (p.connector || p.token?.kind === 'automation' || p.module) throw forbidden('only a person has preferences');
    const patch = await body(c, PrefsPatchSchema);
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
    const prefs = await clearPref(ctx.db, p.userId, name);
    ctx.log.info('me.prefs.clear', { userId: p.userId, name });
    return c.json({ prefs });
  });

  return app;
}
