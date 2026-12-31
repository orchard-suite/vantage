/**
 * The Control room at /hub (VAN-5048): the one page where an admin sees who
 * has what, what it costs, what fails, and what runs, and changes it there.
 * Every system role opens it from their menu (VAN-2034); each acts as the
 * roles table says. Whoever looks after a team opens it as that team alone. The page that was Admin's Overview sends here.
 * Somebody's own page is under it, at /hub/people/<id>, for every system role.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import { notFound, unauthorized } from '../http.ts';
import { can } from '../roles.ts';
import { sendSettings } from './settings-send.ts';
import { openPane, requirePane } from './admin-pane/open.ts';
import { adminPersonHref, HUB, paneHref } from './admin-pane/paths.ts';

export function hubRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  app.get(HUB, async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    // A person's sheet is their own page now, where the reader may open it (VAN-5048).
    const sheet = c.req.query('sheet');
    if (sheet?.startsWith('person:') && can(p, 'people', 'read')) return c.redirect(adminPersonHref(sheet.slice('person:'.length), { month: c.req.query('month') }), 301);
    const model = await openPane(ctx, p, c.req.query('month'));
    ctx.log.debug('hub.render', { userId: p.userId, people: model.people.length, needs: model.needs.length });
    return sendSettings(ctx, c, p, { title: 'Control room', on: { admin: 'control' }, wide: true, view: { kind: 'hub', ...model } });
  });
  app.get(`${HUB}/people/:user`, async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const id = c.req.param('user');
    // Whoever looks after a team has that person's sheet, and no page.
    if (!can(p, 'people', 'read')) {
      await requirePane(ctx, p);
      return c.redirect(paneHref({ sheet: `person:${id}` }), 302);
    }
    const model = await openPane(ctx, p, c.req.query('month'));
    // A name only an issue tracker mentioned opens too: its page says so, and leads to where it is joined.
    const person = model.people.find((x) => x.id === id) ?? model.names?.find((x) => x.id === id);
    if (!person) throw notFound('that person');
    return sendSettings(ctx, c, p, { title: person.name, on: { admin: 'control' }, crumbs: [{ label: person.name }], wide: true, view: { kind: 'hub', ...model } });
  });
  return app;
}
