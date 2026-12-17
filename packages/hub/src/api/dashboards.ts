/**
 * Dashboards over HTTP (VAN-5058, VAN-5059 points 5 and 11): the ones the
 * caller changes, for the pin menu; make, save, remove, pin to, and copy
 * one; and the things a widget that points at one thing may name. Every
 * route goes through the same write as the text address
 * `<workspace>/dashboards/<slug>` (dashboards/write.ts).
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal } from './common.ts';
import { memberWorkspaces } from '../authz.ts';
import { stringify } from 'yaml';
import { checkWidget, FiltersSchema, filtersOf, MOST_WIDGETS, widgetOfText, widgetText, WidgetInSchema } from '../dashboards/model.ts';
import { DEFAULT_RANGE, RANGES } from '../dashboards/range.ts';
import { dashboardsIn } from '../dashboards/repo.ts';
import { ownWorkspace } from '../dashboards/tabs.ts';
import { copyDashboard, dashboardHref, mayChangeDashboards, newDashboard, pinWidget, saveDashboard } from '../dashboards/write.ts';
import { dashboardShare, shareDashboard } from '../dashboards/share.ts';
import { orreryQueries } from '../widgets/pinned.ts';
import { orreryReports } from '../widgets/orrery-report.ts';
import { tileChoices } from '../widgets/tiles.ts';
import { orreryActions } from '../widgets/orrery-actions.ts';
import { listScopes } from '../scopes/repo.ts';
import { scopeSetting } from '../scopes/setting.ts';
import { badRequest } from '../http.ts';
import { spaceName } from '../web/library.ts';
import { widgetEnv } from '../web/dashboard.ts';
import { readPanel } from '../widgets/panel/read.ts';
import { MOST_PICKS } from '../widgets/panel/filters.ts';
import { CHOICE_LISTS, panelChoices } from '../widgets/panel/choices.ts';

const WidgetBody = WidgetInSchema;
const Preview = z.object({ widget: WidgetInSchema.optional(), text: z.string().max(20_000).optional(), workspace: z.string().optional(), range: z.enum(RANGES).optional(), picks: z.record(z.string(), z.array(z.string().max(200)).max(MOST_PICKS)).optional() }).strict();
const Name = z.string().trim().min(1).max(120);
const ShareBody = z.object({ add: z.array(z.string().trim().min(1).max(200)).max(50).optional(), remove: z.array(z.string().min(1).max(200)).max(200).optional() }).strict();

export function dashboardRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const widgets = (ws: readonly z.infer<typeof WidgetBody>[]) => ws.map((w, i) => checkWidget(w, `widget ${i + 1}`));

  reg.add({ method: 'get', path: '/dashboards', summary: "The dashboards the caller changes, their own first, for a pin menu: each with its space's slug, its name, slug, name, page, and what it already pins (`kind:ref`). A space's dashboards show here only for its owner", tag: 'dashboards', auth: 'user', responses: { '200': '{ dashboards: [{ ref, workspace, space, slug, name, href, own, pins }] }' } });
  app.get('/dashboards', async (c) => {
    const p = principal(c);
    const spaces = (await memberWorkspaces(ctx.db, p)).filter((w) => mayChangeDashboards(p, w));
    const own = ownWorkspace(p, spaces);
    const byId = new Map(spaces.map((w) => [w.id, w]));
    const rows = await dashboardsIn(ctx.dbRead, spaces.map((w) => w.id));
    const out = rows.map((r) => {
      const ws = byId.get(r.workspace_id)!;
      return { ref: `${ws.slug}/${r.slug}`, workspace: ws.slug, space: ws.name, slug: r.slug, name: r.name, href: dashboardHref(ws, r.slug), own: r.workspace_id === own?.id, pins: r.widgets.flatMap((w) => (w.ref ? [`${w.kind}:${w.ref}`] : [])) };
    });
    return c.json({ dashboards: [...out.filter((d) => d.own), ...out.filter((d) => !d.own)] });
  });

  reg.add({ method: 'post', path: '/dashboards', summary: "Make a dashboard, in the caller's own space as a tab beside Today, or in a space they own as a tab on its page that every member gets beside Today; its slug comes from its name", tag: 'dashboards', auth: 'user', body: { name: 'Launch', workspace: 'optional: a space the caller owns', widgets: 'optional: [{ kind, size, ref, title, subtitle, width, source, view }]', range: 'optional: 24h, 7d, 30d, 90d, or 1y', vars: 'optional: [{ id, title, blueprint }]' }, responses: { '200': '{ status, message, workspace, slug, href, version }', '403': 'a space the caller does not own' } });
  app.post('/dashboards', async (c) => {
    const p = principal(c);
    const input = await body(c, z.object({ name: Name, workspace: z.string().optional(), widgets: z.array(WidgetBody).max(MOST_WIDGETS).optional() }).merge(FiltersSchema).strict());
    return c.json(await newDashboard(ctx, p, { name: input.name, ...filtersOf(input), widgets: widgets(input.widgets ?? []) }, input.workspace));
  });

  reg.add({ method: 'put', path: '/dashboards/{workspace}/{slug}', summary: 'Save a dashboard whole: its name, its range and its choices, and its widgets in order, each with its size and what it points at, or the width, source, and view of a panel. Only its space\'s owner; a version that is not the one saved now is refused', tag: 'dashboards', auth: 'user', body: { name: 'Launch', widgets: '[{ kind, size, ref, title, subtitle, width, source, view }]', range: 'optional', vars: 'optional', version: 'the version read' }, responses: { '200': '{ status, message, version }', '403': "not the space's owner", '409': 'it changed since that version' } });
  app.put('/dashboards/:ws/:slug', async (c) => {
    const p = principal(c);
    const input = await body(c, z.object({ name: Name, widgets: z.array(WidgetBody).max(MOST_WIDGETS), version: z.string() }).merge(FiltersSchema).strict());
    return c.json(await saveDashboard(ctx, p, c.req.param('ws'), c.req.param('slug'), { name: input.name, ...filtersOf(input), widgets: widgets(input.widgets) }, input.version));
  });

  reg.add({ method: 'delete', path: '/dashboards/{workspace}/{slug}', summary: "Remove a dashboard; only its space's owner", tag: 'dashboards', auth: 'user', responses: { '200': '{ status, message }', '403': "not the space's owner" } });
  app.delete('/dashboards/:ws/:slug', async (c) => c.json(await saveDashboard(ctx, principal(c), c.req.param('ws'), c.req.param('slug'), undefined)));

  reg.add({ method: 'post', path: '/dashboards/{workspace}/{slug}/pin', summary: 'Add one widget at the end of a dashboard: an item, a program, an Orrery saved query, a part of a space, or one of Today\'s kinds. One it already shows stays where it is', tag: 'dashboards', auth: 'user', body: { kind: 'item', size: 'optional', ref: 'SHOP-12' }, responses: { '200': '{ status, message, version }', '403': "not the space's owner" } });
  app.post('/dashboards/:ws/:slug/pin', async (c) => {
    const p = principal(c);
    const w = checkWidget(await body(c, WidgetBody));
    return c.json(await pinWidget(ctx, p, c.req.param('ws'), c.req.param('slug'), w));
  });

  reg.add({ method: 'get', path: '/dashboards/{workspace}/{slug}/share', summary: "Who reads a space's dashboard from outside the space, through its own bundle (VAN-5079); only the space's owner", tag: 'dashboards', auth: 'user', responses: { '200': '{ bundle?: { slug, name, href }, readers: [{ key, name }] }', '403': "not the space's owner" } });
  app.get('/dashboards/:ws/:slug/share', async (c) => c.json(await dashboardShare(ctx, principal(c), c.req.param('ws'), c.req.param('slug'))));

  reg.add({ method: 'post', path: '/dashboards/{workspace}/{slug}/share', summary: "Share a space's dashboard with people outside the space, or stop: add names people by email, a team as team:<slug>, a scope as scope:<id>, or org for everyone; remove takes readers off by the key the answer gives. Each reader opens that dashboard beside their Today and nothing else of the space, and a person or a team named sees it as a tab at once; a scope or everyone, once they join its bundle. Only the space's owner", tag: 'dashboards', auth: 'user', body: { add: 'optional: [email | team:<slug> | scope:<id> | org]', remove: 'optional: [key]' }, responses: { '200': '{ bundle: { slug, name, href }, readers: [{ key, name }] }', '403': "not the space's owner", '404': 'a person who never signed in, or no such team or scope' } });
  app.post('/dashboards/:ws/:slug/share', async (c) => c.json(await shareDashboard(ctx, principal(c), c.req.param('ws'), c.req.param('slug'), await body(c, ShareBody))));

  reg.add({ method: 'post', path: '/dashboards/{workspace}/{slug}/copy', summary: "Copy a dashboard the caller may open into their own space, theirs to change: how a member makes a space's dashboard their own", tag: 'dashboards', auth: 'user', responses: { '200': '{ status, message, workspace, slug, href }' } });
  app.post('/dashboards/:ws/:slug/copy', async (c) => {
    return c.json(await copyDashboard(ctx, principal(c), c.req.param('ws'), c.req.param('slug')));
  });

  reg.add({ method: 'get', path: '/dashboards/choices/{ref}', summary: 'What a widget that points at one thing may name, as the caller sees it: the programs, the numbers Analytics counts, the Orrery saved queries they may open, the Orrery reports they may read, the Orrery actions they may run, or the spaces they belong to', tag: 'dashboards', auth: 'user', responses: { '200': '{ choices: [{ id, title }] }', '400': 'a ref other than program, orrery, report, action, space, or analytics' } });
  app.get('/dashboards/choices/:ref', async (c) => {
    const p = principal(c);
    const ref = c.req.param('ref');
    if (ref === 'orrery') return c.json({ choices: await orreryQueries(ctx, p) });
    if (ref === 'action') return c.json({ choices: await orreryActions(ctx, p) });
    if (ref === 'report') return c.json({ choices: await orreryReports(ctx, p) });
    if (ref === 'analytics') return c.json({ choices: tileChoices() });
    if (ref === 'space') return c.json({ choices: (await memberWorkspaces(ctx.db, p)).filter((w) => !w.disabled_at).map((w) => ({ id: w.slug, title: spaceName(w, p.userId) })) });
    if (ref !== 'program') throw badRequest('a choice list is for program, orrery, report, action, space, or analytics; an item is named by its key');
    const scopes = await listScopes(ctx.dbRead, p.orgId, (await scopeSetting(ctx.dbRead, p.orgId)).source);
    return c.json({ choices: scopes.filter((s) => s.kind === 'program').map((s) => ({ id: s.id, title: s.name })) });
  });

  reg.add({ method: 'post', path: '/dashboards/panel/preview', summary: 'Check a panel or a section before it is saved, given as fields or as its text, and read a panel as the caller over a range and the picks of its choices: what the builder shows as it changes (VAN-5072)', tag: 'dashboards', auth: 'user', body: { widget: '{ kind: panel, title, width, source, view }', text: 'or: the widget as YAML', workspace: 'optional: the space whose dashboard it is for', range: 'optional', picks: 'optional: { <choice>: [keys] }' }, responses: { '200': '{ widget, text, panel }: the widget as its text keeps it, as YAML, and a panel as the page draws it, or { missing }', '400': 'a widget its rules refuse' } });
  app.post('/dashboards/panel/preview', async (c) => {
    const p = principal(c);
    const input = await body(c, Preview);
    const w = checkWidget(input.text !== undefined ? widgetOfText(input.text) : (input.widget ?? { kind: 'panel' }));
    const text = stringify(widgetText(w));
    if (!w.panel) return c.json({ widget: widgetText(w), text });
    const env = widgetEnv(ctx, p, await memberWorkspaces(ctx.db, p), input.workspace);
    return c.json({ widget: widgetText(w), text, panel: await readPanel(env, w.panel, { range: input.range ?? DEFAULT_RANGE, picks: input.picks ?? {} }) });
  });

  reg.add({ method: 'get', path: '/dashboards/panel/choices/{list}', summary: "What a panel's builder offers, as the caller may read it: blueprints, a blueprint's fields (`?blueprint=`, `&type=trend` for its trends), resources (`?blueprint=&q=`), datasets, saved queries, or the hub's own metrics", tag: 'dashboards', auth: 'user', responses: { '200': '{ choices: [{ id, title, hint }] }', '400': 'a list it does not offer' } });
  app.get('/dashboards/panel/choices/:list', async (c) => {
    const list = c.req.param('list');
    if (!(CHOICE_LISTS as readonly string[]).includes(list)) throw badRequest(`a panel's builder offers ${CHOICE_LISTS.join(', ')}`);
    return c.json({ choices: await panelChoices(ctx, principal(c), list as (typeof CHOICE_LISTS)[number], c.req.query()) });
  });

  return app;
}
