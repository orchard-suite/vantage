/**
 * The flow pages (VAN-3062): /w/:workspace/flow/:address draws how a kind's
 * work flows and, for the space's leads (VAN-3179), edits it;
 * /w/:workspace/flow/new makes a new kind from a template, for its leads.
 * Both read the kind as the gate does.
 */
import { Hono } from 'hono';
import { evidenceOf } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import { accessibleWorkspaces, requireWorkspace } from '../authz.ts';
import { maybe } from '../db/db.ts';
import { workCrumbs } from './work-head.ts';
import { HttpError, unauthorized } from '../http.ts';
import { spaceName, when } from './library.ts';
import { listVersions } from '../documents/repo.ts';
import { userLabels } from '../mentions.ts';
import { kindNamed, kindsIn, type KindRow } from '../tracking/kinds.ts';
import { find } from '../tracking/read.ts';
import { specOf } from '../flow/shape.ts';
import { selfOf } from '../api/flow.ts';
import { levelOf, spaceSteps } from '../tracking/steps.ts';
import { flowView, type FlowVersions } from './flow-page.ts';
import { sendPage } from './app-page.ts';
import { leadNames, leads, leadsOf, requireLead } from '../leads.ts';

/** Environments a person may pick for a deployment: those the catalog's deployments ran in, and those any kind names. */
export async function knownEnvironments(ctx: AppContext, orgId: string, kinds: readonly KindRow[]): Promise<string[]> {
  const seen = (await ctx.dbRead.query<{ environment: string }>('select distinct environment from deployments where org_id = $1 order by environment', [orgId])).map((r) => r.environment);
  const named = kinds.flatMap((k) => k.definition.states.flatMap((s) => (s.evidence ?? []).flatMap((e) => (evidenceOf(e).kind === 'deployment' ? [evidenceOf(e).value.toLowerCase()] : []))));
  return [...new Set([...seen, ...named])].sort();
}

/** The newest saved versions of a kind's document, each with who saved it, for an author to put one back. */
async function versionsOf(ctx: AppContext, documentId: string, head: string): Promise<FlowVersions> {
  const rows = await listVersions(ctx.dbRead, documentId, VERSIONS_SHOWN);
  const labels = await userLabels(ctx.dbRead, rows.map((v) => v.author_user_id));
  const now = Date.now();
  return { document: documentId, head, list: rows.map((v) => ({ id: v.id, when: when(v.created_at, now), at: v.created_at.toISOString(), by: (v.author_user_id && labels.get(v.author_user_id)) || 'the hub', message: v.message })) };
}

/** How many saved versions the flow page lists; the document's history holds the rest. */
const VERSIONS_SHOWN = 20;

export function flowRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  app.get('/w/:workspace/flow/new', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const ws = await requireWorkspace(ctx.db, p, c.req.param('workspace'), 'author');
    await requireLead(ctx.db, p, ws, 'kinds');
    return sendPage(ctx, c, { title: 'A new kind of work', place: { kind: 'workspace', slug: ws.slug }, node: 'part:settings', crumbs: [{ label: spaceName(ws, p.userId), href: `/w/${encodeURIComponent(ws.slug)}` }, { label: 'New kind of work' }], view: { kind: 'new-kind', workspace: ws.slug } });
  });

  app.get('/w/:workspace/flow/:address', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const ws = await requireWorkspace(ctx.db, p, c.req.param('workspace'), 'viewer');
    const kind = await kindNamed(ctx.db, p.orgId, c.req.param('address'), ws.slug);
    if (!kind || kind.workspace_id !== ws.id) throw new HttpError(404, `${ws.slug} has no kind ${c.req.param('address')}`);
    const def = kind.definition;
    const counts = (await find(ctx, p, { kinds: [kind.address], countBy: 'state' })).counts ?? {};
    const doc = await maybe<{ slug: string; head: string | null }>(ctx.db, 'select slug, head_version_id as head from documents where id = $1', [kind.document_id]);
    const author = (await accessibleWorkspaces(ctx.db, p)).find((w) => w.id === ws.id)?.role === 'author';
    const versions = author && kind.document_id && doc?.head ? await versionsOf(ctx, kind.document_id, doc.head) : undefined;
    const follows = def.drawnIn.shipped?.startsWith('delivery-') ? def.drawnIn.shipped : undefined;
    const lead = author && (await leads(ctx.db, p, ws));
    const view = flowView(ws, spaceName(ws, p.userId), {
      kind,
      author,
      lead,
      leads: author && !lead ? leadNames(await leadsOf(ctx.db, ws)) : '',
      spec: specOf(def.states, def.moves, def.roles),
      follows,
      counts,
      environments: await knownEnvironments(ctx, p.orgId, await kindsIn(ctx.db, p.orgId, [ws.id])),
      workspaceSelf: selfOf(ws.settings),
      version: doc?.head ?? undefined,
      plan: levelOf('plan', def.steps, spaceSteps(ws.settings)),
      documentUrl: doc ? `/w/${encodeURIComponent(ws.slug)}/${encodeURIComponent(doc.slug)}` : undefined,
      versions,
    });
    return sendPage(ctx, c, { title: `How ${kind.name} flows`, place: { kind: 'workspace', slug: ws.slug }, node: `work:${kind.address}`, crumbs: [{ label: spaceName(ws, p.userId), href: `/w/${encodeURIComponent(ws.slug)}` }, ...workCrumbs(ws, { address: kind.address, name: kind.name }, 'Lifecycle')], view: { kind: 'flow', ...view } });
  });

  return app;
}
