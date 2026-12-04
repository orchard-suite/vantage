/**
 * A space's own pages (VAN-5017): its Room at /w/:workspace, its records at
 * /w/:workspace/records, the standard that binds it at
 * /w/:workspace/standard, and one exception to it at
 * /w/:workspace/standard/exceptions/:n, and its jobs at /w/:workspace/jobs. Each is a row of the space in the
 * Spaces panel, and each reads through the same checks as the API.
 */
import { Hono, type Context } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import type { AgentSetup } from '../agents.ts';
import type { Principal } from '../auth/principal.ts';
import { memberWorkspaces, requireWorkspace, type AccessibleWorkspace } from '../authz.ts';
import { unauthorized, notFound } from '../http.ts';
import { homeDocuments } from './home-data.ts';
import { frameWorkspaces, type HomeUser } from './home.ts';
import { appPage, type Crumb, type FrameNode, type PageAction } from './frame.ts';
import { newProjectIn, startsProjects } from './create.ts';
import { spaceName } from './library.ts';
import { kindsIn } from '../tracking/kinds.ts';
import { listDecisions, listRegistries } from '../decisions/read.ts';
import { STATUSES } from '../decisions/types.ts';
import { ruleableIds } from '../decisions/rule.ts';
import { RULE_SCRIPT } from './decisions-page.ts';
import { workspaceScope } from '../scopes/outline.ts';
import { mirrorView } from '../workspace-mirror.ts';
import { lockLine, mirrorHead } from './mirror-view.ts';
import { accessPills, KIND_WORD, scopesHtml } from './workspace.ts';
import { roomGoals, roomModel } from './room.ts';
import { isGoal } from '../tracking/goal.ts';
import { roomHtml } from './room-view.ts';
import { listConflicts } from '../standards/repo.ts';
import { workspaceAuthority } from '../governance/workspace-authority.ts';
import { recordOrder, recordsHtml, RECORDS_SCRIPT, type RecordsModel } from './records-page.ts';
import type { Decision } from '../decisions/types.ts';
import { standardModel, exceptionModel } from './standard-data.ts';
import { standardHtml } from './standard-page.ts';
import { exceptionHtml, EXCEPTION_SCRIPT } from './exception-page.ts';
import { spaceJobsData } from './jobs-data.ts';
import { SPACE_JOBS_SCRIPT, spaceJobsHtml } from './space-jobs.ts';

type FrameUserOf = (p: Principal) => Promise<HomeUser & { readonly admin: boolean }>;

export interface SpacePages {
  readonly routes: Hono<HubEnv>;
  /** The Room, which the workspace route answers when no other part is asked for. */
  readonly room: (c: Context<HubEnv>) => Promise<Response>;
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

export function spacePages(ctx: AppContext, frameUser: FrameUserOf, agents: AgentSetup): SpacePages {
  const app = new Hono<HubEnv>();

  /** The workspace the page is in, opened as a viewer; an admin who is not a member visits it. */
  const open = async (p: Principal, slug: string): Promise<{ ws: AccessibleWorkspace; workspaces: AccessibleWorkspace[]; visiting: boolean }> => {
    const ws = await requireWorkspace(ctx.db, p, slug, 'viewer');
    const workspaces = await memberWorkspaces(ctx.db, p);
    return { ws, workspaces, visiting: !workspaces.some((w) => w.id === ws.id) };
  };

  /** The page in the frame, lit at its row of the space. */
  const framed = async (c: Context<HubEnv>, p: Principal, at: { ws: AccessibleWorkspace; workspaces: AccessibleWorkspace[]; visiting: boolean }, o: { title: string; node?: FrameNode; crumbs: Crumb[]; body: string; script?: string; user?: HomeUser; actions?: PageAction[] }): Promise<Response> => {
    const documents = await homeDocuments(ctx.dbRead, at.workspaces, p);
    const { spaces, shared, starred } = frameWorkspaces(at.workspaces, documents, p.userId);
    const csrf = c.get('csrf');
    return c.html(
      appPage(
        { title: o.title, nonce: c.get('nonce'), ...(csrf ? { csrf } : {}), user: o.user ?? (await frameUser(p)), workspaces: spaces, sharedCount: shared, starredCount: starred, place: at.visiting ? { kind: 'admin' } : { kind: 'workspace', slug: at.ws.slug }, ...(o.node ? { node: o.node } : {}), ...(o.actions ? { actions: o.actions } : {}), agents, crumbs: [...(at.visiting ? [{ label: 'Admin', href: '/admin' }] : []), ...o.crumbs], body: o.body },
        o.script ?? '',
      ),
    );
  };

  const room = async (c: Context<HubEnv>): Promise<Response> => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const at = await open(p, c.req.param('workspace')!);
    const ws = at.ws;
    const [kinds, registries, scope, program, source, documents] = await Promise.all([
      kindsIn(ctx.db, p.orgId, [ws.id]),
      listRegistries(ctx, p, ws.slug),
      workspaceScope(ctx, p.orgId, ws.scope),
      workspaceScope(ctx, p.orgId, ws.program),
      mirrorView(ctx, ws),
      homeDocuments(ctx.dbRead, [ws], p),
    ]);
    const user = await frameUser(p);
    const me = [user.name, user.email].filter((x): x is string => !!x);
    const docs = documents.filter((d) => d.form !== 'kind');
    const name = spaceName(ws, p.userId);
    // The restricted area is a part of its person's space (VAN-2025): its crumbs start at that space.
    const home = ws.kind === 'area' ? at.workspaces.find((w) => w.id === ws.area_of) : undefined;
    const where = ws.kind === 'area' ? 'Only you and your own agents see this. Nothing in it leaves you.' : program ? `Program in ${scope?.name ?? program.above[program.above.length - 1]?.name ?? 'the estate'}` : scope ? `${ws.kind === 'personal' ? 'Personal space' : 'Space'} in ${scope.name}` : ws.kind === 'personal' ? 'Your own space' : '';
    const visit = at.visiting ? `<div class="banner"><span>You see this ${KIND_WORD[ws.kind]} as an org admin. It is not shared with you, so it stays out of your sidebar. Find it again in Admin, under Workspaces.</span></div>` : '';
    // Goals are not work (VAN-3085): the Room counts only work, and shows the year's goals on their own; a personal Room shows its owner's goals from every workspace (VAN-3108).
    const work = kinds.filter((k) => !isGoal(k.definition));
    const goals = work.length < kinds.length || ws.kind === 'personal' ? await roomGoals(ctx, p, ws.slug) : undefined;
    const body = roomHtml({ ws, name, room: await roomModel(ctx, p, ws, work, registries, me), ...(goals ? { goals } : {}), docs, docsTotal: docs.length, ...(where ? { where } : {}), me, hasWork: work.length > 0, above: `${visit}${source ? lockLine(ws, source) : ''}`, badges: `${accessPills(ws)}${source ? mirrorHead(source) : ''}`, about: scopesHtml(scope, program), spaceNames: new Map(at.workspaces.map((w) => [w.slug, spaceName(w, p.userId)])) });
    return framed(c, p, at, { title: name, node: 'room', crumbs: [...(home ? [{ label: spaceName(home, p.userId), href: `/w/${encodeURIComponent(home.slug)}` }] : []), { label: name }], body, user, ...(startsProjects(ws, at.visiting, Boolean(source.mirror)) ? { actions: [newProjectIn(ws.slug)] } : {}) });
  };

  // The space's jobs (VAN-3112): what works here, its switches, and its last runs.
  app.get('/w/:workspace/jobs', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const at = await open(p, c.req.param('workspace'));
    const name = spaceName(at.ws, p.userId);
    const body = spaceJobsHtml({ ...(await spaceJobsData(ctx, p, at.ws)), name });
    return framed(c, p, at, { title: `Jobs in ${name}`, node: 'jobs', crumbs: [{ label: name, href: `/w/${encodeURIComponent(at.ws.slug)}` }, { label: 'Jobs' }], body, script: SPACE_JOBS_SCRIPT });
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
    return framed(c, p, at, { title: `${current?.name ?? 'Records'}`, node: current ? `records:${current.prefix}` : 'records', crumbs: [{ label: name, href: `/w/${encodeURIComponent(at.ws.slug)}` }, { label: 'Records' }], body: recordsHtml(model), script: `${ruleable.size ? RULE_SCRIPT : ''}${RECORDS_SCRIPT}` });
  });

  app.get('/w/:workspace/standard', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const at = await open(p, c.req.param('workspace'));
    const asked = Number(c.req.query('edition'));
    const m = await standardModel(ctx, p, at.ws, Number.isInteger(asked) && asked > 0 ? asked : undefined, c.req.query('from'), Number(c.req.query('compare')) || undefined);
    const name = spaceName(at.ws, p.userId);
    return framed(c, p, at, { title: `Standard for ${name}`, node: 'standard', crumbs: [{ label: name, href: `/w/${encodeURIComponent(at.ws.slug)}` }, { label: 'Standard' }], body: standardHtml(m, name) });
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
    return framed(c, p, at, { title: `Exception ${n}`, node: 'standard', crumbs: [{ label: name, href: base }, { label: 'Standard', href: `${base}/standard` }, { label: `Exception ${n}` }], body: exceptionHtml(m), script: m.acts ? EXCEPTION_SCRIPT : '' });
  });

  return { routes: app, room };
}
