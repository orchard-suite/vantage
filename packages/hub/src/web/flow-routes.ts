/**
 * The flow pages (VAN-3062): /w/:workspace/flow/:address draws how a kind's
 * work flows and, for the space's leads (VAN-3179), edits it;
 * /w/:workspace/flow/new makes a new kind from a template or on another
 * kind, for its leads. Both read the kind as the gate does.
 */
import { Hono } from 'hono';
import { evidenceOf } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import { accessibleWorkspaces, ownWorkspaces, requireWorkspace, type AccessibleWorkspace } from '../authz.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { workCrumbs } from './work-head.ts';
import { HttpError, unauthorized } from '../http.ts';
import { spaceName, when } from './library.ts';
import { listVersions } from '../documents/repo.ts';
import { userLabels } from '../mentions.ts';
import { isShipped, kindNamed, kindsIn, shippedDef, type KindDef, type KindRow } from '../tracking/kinds.ts';
import { diffLines, kindDiff, stageNames } from '../setup/kind-diff.ts';
import { find } from '../tracking/read.ts';
import { specOf } from '../flow/shape.ts';
import { selfOf } from '../api/flow.ts';
import { levelOf, spaceSteps } from '../tracking/steps.ts';
import { flowHref, flowView, type FlowBase, type FlowVersions, type NewKindView } from './flow-page.ts';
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

/** What a kind builds on, as its flow page names it, with each change against it (VAN-3179 point 3). A base kind in a space the reader cannot open is named, never linked. */
async function flowBase(ctx: AppContext, def: KindDef, readable: readonly AccessibleWorkspace[]): Promise<FlowBase | undefined> {
  if (def.base === undefined) return undefined;
  const row = def.baseId ? await maybe<KindRow>(ctx.dbRead, 'select * from item_kinds where id = $1', [def.baseId]) : undefined;
  const shipped = !row && isShipped(def.base) ? shippedDef(def.base) : undefined;
  const base = row?.definition ?? shipped;
  if (!base) return undefined;
  const at = row ? readable.find((w) => w.id === row.workspace_id) : undefined;
  const name = row ? `${row.name}${at ? ` in ${at.name}` : ''}` : `the built-in ${def.base.replace(/^delivery-/, '').replace(/-/g, ' ')} steps`;
  const own = !def.drawnIn.shipped && !def.drawnIn.kind;
  const lines = diffLines(kindDiff(base, def), stageNames(def, base)).map((l) => `${l[0]!.toUpperCase()}${l.slice(1)}.`);
  return { name, ...(row && at ? { href: flowHref(at.slug, row.address) } : {}), own, lines };
}

/** The kinds a person may build a new kind on: every kind in a space they open that ends at a shipped kind, grouped by space (VAN-3025). */
async function basesFor(ctx: AppContext, p: Principal): Promise<NewKindView['bases']> {
  const spaces = (await ownWorkspaces(ctx.dbRead, p)).filter((w) => !w.through);
  const kinds = await kindsIn(ctx.dbRead, p.orgId, spaces.map((w) => w.id));
  return spaces
    .map((w) => ({ space: spaceName(w, p.userId), kinds: kinds.filter((k) => k.workspace_id === w.id && k.definition.base !== undefined).map((k) => ({ address: k.address, name: k.name })) }))
    .filter((g) => g.kinds.length)
    .sort((a, b) => a.space.localeCompare(b.space));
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
    return sendPage(ctx, c, { title: 'A new kind of work', place: { kind: 'workspace', slug: ws.slug }, node: 'part:settings', crumbs: [{ label: spaceName(ws, p.userId), href: `/w/${encodeURIComponent(ws.slug)}` }, { label: 'New kind of work' }], view: { kind: 'new-kind', workspace: ws.slug, bases: await basesFor(ctx, p) } });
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
    const readable = await accessibleWorkspaces(ctx.db, p);
    const author = readable.find((w) => w.id === ws.id)?.role === 'author';
    const versions = author && kind.document_id && doc?.head ? await versionsOf(ctx, kind.document_id, doc.head) : undefined;
    const lead = author && (await leads(ctx.db, p, ws));
    const view = flowView(ws, spaceName(ws, p.userId), {
      kind,
      author,
      lead,
      leads: author && !lead ? leadNames(await leadsOf(ctx.db, ws)) : '',
      spec: specOf(def.states, def.moves, def.roles),
      base: await flowBase(ctx, def, readable),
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
