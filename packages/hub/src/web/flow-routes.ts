/**
 * The flow pages (VAN-3062): /w/:workspace/flow/:prefix draws how a kind's
 * work flows and, for the workspace's authors, edits it; /w/:workspace/flow/new
 * makes a new kind from a template. Both read the kind as the gate does.
 */
import { Hono } from 'hono';
import { evidenceOf } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import type { Principal } from '../auth/principal.ts';
import type { AgentSetup } from '../agents.ts';
import type { HomeUser } from './home.ts';
import { accessibleWorkspaces, memberWorkspaces, requireWorkspace } from '../authz.ts';
import { maybe } from '../db/db.ts';
import { workCrumbs } from './work-head.ts';
import { HttpError, unauthorized } from '../http.ts';
import { appPage } from './frame.ts';
import { frameWorkspaces } from './home.ts';
import { homeDocuments } from './home-data.ts';
import { spaceName } from './library.ts';
import { kindByPrefix, kindsIn, type KindRow } from '../tracking/kinds.ts';
import { find } from '../tracking/read.ts';
import { specOf } from '../flow/shape.ts';
import { selfOf } from '../api/flow.ts';
import { flowBody, newKindBody } from './flow-page.ts';
import { FLOW_SCRIPT } from './flow-script.ts';

/** Environments a person may pick for a deployment: those the catalog's deployments ran in, and those any kind names. */
export async function knownEnvironments(ctx: AppContext, orgId: string, kinds: readonly KindRow[]): Promise<string[]> {
  const seen = (await ctx.dbRead.query<{ environment: string }>('select distinct environment from deployments where org_id = $1 order by environment', [orgId])).map((r) => r.environment);
  const named = kinds.flatMap((k) => k.definition.states.flatMap((s) => (s.evidence ?? []).flatMap((e) => (evidenceOf(e).kind === 'deployment' ? [evidenceOf(e).value.toLowerCase()] : []))));
  return [...new Set([...seen, ...named])].sort();
}

export function flowRoutes(ctx: AppContext, frameUser: (p: Principal) => Promise<HomeUser>, agents: AgentSetup): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  const frame = async (p: Principal) => {
    const workspaces = await memberWorkspaces(ctx.db, p);
    const documents = await homeDocuments(ctx.dbRead, workspaces, p.userId);
    return frameWorkspaces(workspaces, documents, p.userId);
  };

  app.get('/w/:workspace/flow/new', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const ws = await requireWorkspace(ctx.db, p, c.req.param('workspace'), 'author');
    const { spaces, shared, starred } = await frame(p);
    const csrf = c.get('csrf');
    return c.html(appPage({ title: 'A new kind of work', nonce: c.get('nonce'), ...(csrf ? { csrf } : {}), user: await frameUser(p), workspaces: spaces, sharedCount: shared, starredCount: starred, place: { kind: 'workspace', slug: ws.slug }, node: 'part:settings', agents, body: newKindBody(ws, spaceName(ws, p.userId)) }, FLOW_SCRIPT));
  });

  app.get('/w/:workspace/flow/:prefix', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const ws = await requireWorkspace(ctx.db, p, c.req.param('workspace'), 'viewer');
    const kind = await kindByPrefix(ctx.db, p.orgId, c.req.param('prefix'));
    if (!kind || kind.workspace_id !== ws.id) throw new HttpError(404, `${ws.slug} has no kind ${c.req.param('prefix')}`);
    const def = kind.definition;
    const counts = (await find(ctx, p, { kinds: [kind.prefix], countBy: 'state' })).counts ?? {};
    const doc = await maybe<{ slug: string; head: string | null }>(ctx.db, 'select slug, head_version_id as head from documents where id = $1', [kind.document_id]);
    const author = (await accessibleWorkspaces(ctx.db, p)).find((w) => w.id === ws.id)?.role === 'author';
    const follows = def.drawnIn.shipped?.startsWith('delivery-') ? def.drawnIn.shipped : undefined;
    const body = flowBody(ws, spaceName(ws, p.userId), {
      kind,
      author,
      spec: specOf(def.states, def.moves, def.roles),
      follows,
      counts,
      environments: await knownEnvironments(ctx, p.orgId, await kindsIn(ctx.db, p.orgId, [ws.id])),
      workspaceSelf: selfOf(ws.settings),
      version: doc?.head ?? undefined,
      documentUrl: doc ? `/w/${encodeURIComponent(ws.slug)}/${encodeURIComponent(doc.slug)}` : undefined,
    });
    const { spaces, shared, starred } = await frame(p);
    const csrf = c.get('csrf');
    return c.html(appPage({ title: `How ${kind.name} flows`, nonce: c.get('nonce'), ...(csrf ? { csrf } : {}), user: await frameUser(p), workspaces: spaces, sharedCount: shared, starredCount: starred, place: { kind: 'workspace', slug: ws.slug }, node: `work:${kind.prefix}`, crumbs: [{ label: spaceName(ws, p.userId), href: `/w/${encodeURIComponent(ws.slug)}` }, ...workCrumbs(ws, { prefix: kind.prefix, name: kind.name }, 'Lifecycle')], agents, body }, FLOW_SCRIPT));
  });

  return app;
}
