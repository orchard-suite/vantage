/**
 * A space's own pages (VAN-5017): its records at
 * /w/:workspace/records, the standard that binds it at
 * /w/:workspace/standard, and one exception to it at
 * /w/:workspace/standard/exceptions/:n, its people at
 * /w/:workspace/people, its jobs at /w/:workspace/jobs, and its activity at
 * /w/:workspace/activity. Each is a row of the space in the
 * Spaces panel, and each reads through the same checks as the API.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import type { Principal } from '../auth/principal.ts';
import { memberWorkspaces, requireWorkspace, type AccessibleWorkspace } from '../authz.ts';
import { unauthorized, notFound } from '../http.ts';
import { spaceName } from './library.ts';
import { listDecisions, listRegistries } from '../decisions/read.ts';
import { STATUSES } from '../decisions/types.ts';
import { ruleableIds } from '../decisions/rule.ts';
import { listConflicts } from '../standards/repo.ts';
import { workspaceAuthority } from '../governance/workspace-authority.ts';
import { recordOrder, recordsView, type RecordsModel } from './records-page.ts';
import type { Decision } from '../decisions/types.ts';
import { standardModel, exceptionModel } from './standard-data.ts';
import { standardView } from './standard-page.ts';
import { exceptionView } from './exception-page.ts';
import { spaceJobsData } from './jobs-data.ts';
import { spaceJobsPage } from './jobs.ts';
import { showcasePage, showcasesPage } from './showcases-page.ts';
import { itemUrl } from './work-views.ts';
import { keepsPeople } from '../people/list.ts';
import { peoplePage } from './people-page.ts';
import { activityLines } from './space-activity.ts';
import { workspaceActivity } from './workspace-data.ts';
import { sendPage, type Crumb, type FramePlace } from './app-page.ts';
import { ADMIN_CRUMB } from './settings-send.ts';

export interface SpacePages {
  readonly routes: Hono<HubEnv>;
}

/** The address of a space's records, with the filters a link keeps. */
export function recordsHref(slug: string, q: Readonly<Record<string, string | undefined>> = {}): string {
  const p = new URLSearchParams(Object.entries(q).filter((e): e is [string, string] => !!e[1]));
  const s = p.toString();
  return `/w/${encodeURIComponent(slug)}/records${s ? `?${s}` : ''}`;
}

/** A registry's records in the order its list draws them for this reader, for J and K on a record's page. */
export async function recordListOrder(ctx: AppContext, p: Principal, slug: string, prefix: string): Promise<Decision[]> {
  const registry = (await listRegistries(ctx, p, slug)).find((r) => r.prefix === prefix);
  if (!registry) return [];
  const all = await listDecisions(ctx, p, prefix);
  return recordOrder(all, await ruleableIds(ctx.dbRead, p, all.filter((d) => d.status === 'proposed').map((d) => d.id)), registry.categories);
}

export function spacePages(ctx: AppContext): SpacePages {
  const app = new Hono<HubEnv>();

  /** The workspace the page is in, opened as a viewer; an admin who is not a member visits it. */
  const open = async (p: Principal, slug: string): Promise<{ ws: AccessibleWorkspace; workspaces: AccessibleWorkspace[]; visiting: boolean }> => {
    const ws = await requireWorkspace(ctx.db, p, slug, 'viewer');
    const workspaces = await memberWorkspaces(ctx.db, p);
    return { ws, workspaces, visiting: !workspaces.some((w) => w.id === ws.id) };
  };

  /** Where a page of the space sits: in the space, or in Admin for an admin visiting it. */
  const placed = (at: { ws: AccessibleWorkspace; visiting: boolean }): { place: FramePlace } => ({ place: at.visiting ? { kind: 'admin' } : { kind: 'workspace', slug: at.ws.slug } });
  const visit = (at: { visiting: boolean }): Crumb[] => (at.visiting ? [ADMIN_CRUMB] : []);

  // The space's jobs (VAN-3112): what works here, its switches, and its last runs.
  app.get('/w/:workspace/jobs', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const at = await open(p, c.req.param('workspace'));
    const name = spaceName(at.ws, p.userId);
    const view = spaceJobsPage(await spaceJobsData(ctx, p, at.ws), name);
    return sendPage(ctx, c, { title: `Jobs in ${name}`, ...placed(at), node: 'jobs', crumbs: [...visit(at), { label: name, href: `/w/${encodeURIComponent(at.ws.slug)}` }, { label: 'Jobs' }], view: { kind: 'space-jobs', ...view } });
  });

  // Who runs the space and who works in it (VAN-5102); in the organization's own space, everyone by team.
  app.get('/w/:workspace/people', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const at = await open(p, c.req.param('workspace'));
    if (!keepsPeople(at.ws)) throw notFound('page');
    const name = spaceName(at.ws, p.userId);
    const view = await peoplePage(ctx, p, at.ws);
    return sendPage(ctx, c, { title: `People in ${name}`, ...placed(at), node: 'people', crumbs: [...visit(at), { label: name, href: `/w/${encodeURIComponent(at.ws.slug)}` }, { label: 'People' }], view: { kind: 'people', ...view } });
  });

  // What happened in the space, newest first.
  app.get('/w/:workspace/activity', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const at = await open(p, c.req.param('workspace'));
    const name = spaceName(at.ws, p.userId);
    const lines = activityLines(await workspaceActivity(ctx.db, at.ws, p.userId), Date.now());
    return sendPage(ctx, c, { title: `Activity in ${name}`, ...placed(at), node: 'activity', crumbs: [...visit(at), { label: name, href: `/w/${encodeURIComponent(at.ws.slug)}` }, { label: 'Activity' }], view: { kind: 'space-activity', lines } });
  });

  // The space's showcases (VAN-3143): one page for each finished outcome, newest first.
  app.get('/w/:workspace/showcases', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const at = await open(p, c.req.param('workspace'));
    const name = spaceName(at.ws, p.userId);
    const view = await showcasesPage(ctx, p, { space: { slug: at.ws.slug, name }, from: Number(c.req.query('from') ?? 0) });
    return sendPage(ctx, c, { title: `Showcases in ${name}`, ...placed(at), node: 'part:showcases', crumbs: [...visit(at), { label: name, href: `/w/${encodeURIComponent(at.ws.slug)}` }, { label: 'Showcases' }], view: { kind: 'showcases', ...view } });
  });

  // One showcase, read inside Vantage: its page in a frame, with its file to download. An item with no page sends the reader to the item.
  app.get('/w/:workspace/showcases/:key', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const at = await open(p, c.req.param('workspace'));
    const key = c.req.param('key');
    const view = await showcasePage(ctx, p, at.ws.slug, key);
    if (!view) return c.redirect(itemUrl(at.ws.slug, key));
    const name = spaceName(at.ws, p.userId);
    const list = `/w/${encodeURIComponent(at.ws.slug)}/showcases`;
    return sendPage(ctx, c, { title: view.title, ...placed(at), node: 'part:showcases', crumbs: [...visit(at), { label: name, href: `/w/${encodeURIComponent(at.ws.slug)}` }, { label: 'Showcases', href: list }, { label: view.key }], view: { kind: 'showcase', ...view } });
  });

  app.get('/w/:workspace/records', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const at = await open(p, c.req.param('workspace'));
    const registries = await listRegistries(ctx, p, at.ws.slug);
    const q = c.req.query();
    const current = registries.find((r) => r.prefix === q['registry']) ?? registries[0];
    const all = current ? await listDecisions(ctx, p, current.prefix) : [];
    const ruleable = await ruleableIds(ctx.dbRead, p, all.filter((d) => d.status === 'proposed').map((d) => d.id));
    const ids = new Map(all.map((d) => [d.id, d.ref]));
    const clashes = new Map<string, string[]>();
    for (const k of (await listConflicts(ctx.dbRead, p.orgId, 200)).filter((x) => x.state === 'open')) {
      for (const id of k.lines) if (ids.has(id)) clashes.set(ids.get(id)!, k.lines.filter((x) => x !== id).map((x) => ids.get(x) ?? '').filter(Boolean));
    }
    const status = STATUSES.find((s) => s === q['status']);
    const category = q['category'] !== undefined && /^\d$/.test(q['category']) ? Number(q['category']) : undefined;
    const authority = current ? await workspaceAuthority(ctx.dbRead, p, at.ws) : undefined;
    const policyFrom = authority?.records.from.rulers;
    const ruledBy = authority ? { people: authority.rulers, by: policyFrom ? `the policy of ${authority.layerNames[policyFrom] ?? policyFrom}` : "the default: the record owner, its decision makers, and the space owner" } : undefined;
    const model: RecordsModel = { ws: at.ws, registries, ...(ruledBy ? { ruledBy } : {}), ...(current ? { current } : {}), all, ruleable, clashes, filter: { ...(status ? { status } : {}), ...(category !== undefined ? { category } : {}), ...(q['q']?.trim() ? { q: q['q'].trim() } : {}) } };
    const name = spaceName(at.ws, p.userId);
    return sendPage(ctx, c, { title: `${current?.name ?? 'Records'}`, ...placed(at), node: current ? `records:${current.prefix}` : 'records', crumbs: [...visit(at), { label: name, href: `/w/${encodeURIComponent(at.ws.slug)}` }, { label: 'Records' }], view: { kind: 'records', ...recordsView(model) } });
  });

  app.get('/w/:workspace/standard', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const at = await open(p, c.req.param('workspace'));
    const asked = Number(c.req.query('edition'));
    const m = await standardModel(ctx, p, at.ws, Number.isInteger(asked) && asked > 0 ? asked : undefined, c.req.query('from'), Number(c.req.query('compare')) || undefined);
    const name = spaceName(at.ws, p.userId);
    return sendPage(ctx, c, { title: `Standard for ${name}`, ...placed(at), node: 'standard', crumbs: [...visit(at), { label: name, href: `/w/${encodeURIComponent(at.ws.slug)}` }, { label: 'Standard' }], view: { kind: 'standard', ...standardView(m, name) } });
  });

  app.get('/w/:workspace/standard/exceptions/:n', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const at = await open(p, c.req.param('workspace'));
    const n = Number(c.req.param('n'));
    if (!Number.isInteger(n) || n <= 0) throw notFound('exception');
    const m = await exceptionModel(ctx, p, at.ws, n);
    const name = spaceName(at.ws, p.userId);
    const base = `/w/${encodeURIComponent(at.ws.slug)}`;
    return sendPage(ctx, c, { title: `Exception ${n}`, ...placed(at), node: 'standard', crumbs: [...visit(at), { label: name, href: base }, { label: 'Standard', href: `${base}/standard` }, { label: `Exception ${n}` }], view: { kind: 'exception', ...exceptionView(m) } });
  });

  return { routes: app };
}
