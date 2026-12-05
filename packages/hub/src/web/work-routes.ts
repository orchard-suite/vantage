/**
 * The work pages' data: the Work tab's model and the page of one item at
 * /w/:workspace/work/:key. Both read through the tracking verbs, so a
 * person named on an item sees the same item an agent or a module would,
 * and a person who may not see it is answered as if it did not exist.
 */
import { shownDocument } from '../access/narrowing.ts';
import { programPartText, programThing } from '../program/thing.ts';
import { programBody } from './program-page.ts';
import { analyticsHref, analyticsHtml, analyticsView } from './analytics-page.ts';
import { timeBody, TIME_SCRIPT } from './time-page.ts';
import { timesheetThing } from '../time/text.ts';
import { timeSetting } from '../time/settings.ts';
import { escapeHtml } from './html.ts';
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import type { Principal } from '../auth/principal.ts';
import type { AgentSetup } from '../agents.ts';
import type { HomeUser } from './home.ts';
import { memberWorkspaces, accessibleWorkspaces, requireWorkspace } from '../authz.ts';

import { styleBuilderBody, STYLE_BUILDER_SCRIPT } from './style-builder.ts';
import { maybe } from '../db/db.ts';
import { HttpError, unauthorized } from '../http.ts';
import { appPage } from './frame.ts';
import { frameWorkspaces } from './home.ts';
import { homeDocuments } from './home-data.ts';
import { spaceName } from './library.ts';
import { findItem, type Found } from '../tracking/access.ts';
import { claimHolds } from '../tracking/liveness.ts';
import { LIVE_SCRIPT } from './live-page.ts';
import { asksNote, membersOf, openMoves } from '../tracking/gate.ts';
import { barredApprovals, evidenceRows } from './work-evidence.ts';
import { flowHref } from './flow-page.ts';
import { bodyOf, cardOf, filesOf, find, people } from '../tracking/read.ts';
import { relatedOf } from '../tracking/related.ts';
import { planBody } from './item-tree.ts';
import { classOf, jobKindOf, kindByPrefix, type KindRow } from '../tracking/kinds.ts';
import { startersOf } from '../tracking/stamp.ts';
import { isRequest } from '../tracking/risk.ts';
import { requireFiles } from '../filers.ts';
import { requestBody, REQUEST_SCRIPT } from './request-page.ts';
import { DUE_FILTERS, readsDue, type DueFilter } from '../tracking/due.ts';
import { factsOf, isFact } from '../tracking/facts.ts';
import { itemUrl, WORK_SCRIPT } from './work-page.ts';
import { itemBody, STATE_SCRIPT } from './item-page.ts';
import { itemAgents } from './item-runs-data.ts';
import { timelineOf } from './item-timeline.ts';
import { TIMELINE_SCRIPT } from './item-timeline-view.ts';
import { READINGS_MAX, historyOf, readingsOf } from '../tracking/goal.ts';
import { attestRefusal } from '../tracking/attest.ts';
import { goalsView } from '../tracking/goals-view.ts';
import { goalsBody } from './goal-view.ts';
import { dayOf } from '../day.ts';
import { approvalBody, approvalGone, APPROVAL_SCRIPT } from './approval-page.ts';
import { approvalFor } from '../catalog/ask.ts';
import { keysIn, ROADMAP_LOOKS, type RoadmapLook } from '@vantage/model';
import { linksFor } from '../text/links.ts';
import { keysOf } from './decisions-page.ts';
import { filtersOf } from './work-bulk.ts';
import { runQuery } from '../tracking/query-read.ts';
import { listSaved, savedQuery } from '../tracking/saved-query.ts';
import { parseQuery } from '../tracking/query.ts';
import { queryBody, type QueryLook } from './query-page.ts';
import { ROADMAP_LOADER } from './work-views.ts';
import type { UnknownKind } from './item-tree.ts';
import { frontierOf } from '../tracking/frontier.ts';
import { stepsOf } from '../forecast/steps.ts';
import type { KindSetup } from './space-settings-parts.ts';
import { statusOutline, statusThing } from '../status/write.ts';
import { statusBody } from './status-page.ts';
import { RULE_SCRIPT } from './decisions-page.ts';
import { insightView } from './insight-view.ts';
import { isInsight } from '../insights/insight.ts';
import { scopeNamed, scopeText } from '../scopes/repo.ts';

/** An item's scope as a person says it, from the tree; undefined for none, or one the tree does not hold. */
/** The space's unknown kind as the item page offers it: its prefix, and the choices of its by label. */
const unknownOffer = (k: KindRow | undefined): UnknownKind | undefined => {
  if (!k) return undefined;
  const answer = k.definition.moves.find((m) => m.from === k.definition.states[0]?.id && m.label === 'answer');
  return { prefix: k.prefix, by: k.definition.labels.find((l) => l.name === 'by')?.choices ?? [], ...(answer ? { answer: { from: answer.from, to: answer.to } } : {}) };
};

const scopeWords = async (ctx: AppContext, orgId: string, id: string | null): Promise<string | undefined> => {
  const s = id ? await scopeNamed(ctx.db, orgId, id) : undefined;
  return s && scopeText(s);
};

/** Each kind the workspace defines, as its Settings tab lists it: its flow, the file that keeps it, and its count. */
export async function kindSetup(ctx: AppContext, p: Principal, workspace: string, kinds: readonly KindRow[]): Promise<KindSetup[]> {
  const docs = await ctx.dbRead.query<{ id: string; slug: string }>('select id, slug from documents where id = any($1::text[])', [kinds.map((k) => k.document_id).filter((x): x is string => !!x)]);
  const slugOf = new Map(docs.map((d) => [d.id, d.slug]));
  const counts = (await find(ctx, p, { kinds: kinds.map((k) => k.prefix), countBy: 'kind' })).counts ?? {};
  return kinds.map((k) => {
    const doc = k.document_id ? slugOf.get(k.document_id) : undefined;
    return { prefix: k.prefix, name: k.name, flow: flowHref(workspace, k.prefix), ...(doc ? { document: `/w/${encodeURIComponent(workspace)}/${encodeURIComponent(doc)}` } : {}), items: counts[k.prefix] ?? 0, ...(isRequest(k.definition) ? { door: true as const } : {}) };
  });
}

/** Whom the reader names to stop the agent run that claims an item: themselves, or, as an author, the person it works for (VAN-3080). */
async function stopsFor(ctx: AppContext, p: Principal, f: Found): Promise<string | undefined> {
  const c = f.item.claim;
  if (!c?.agentId || !(await claimHolds(ctx.dbRead, p.orgId, c))) return undefined;
  if (c.userId === p.userId) return 'me';
  if (f.caller.role !== 'author') return undefined;
  return (await maybe<{ email: string | null }>(ctx.dbRead, 'select email from users where id = $1', [c.userId]))?.email ?? undefined;
}

export function workRoutes(ctx: AppContext, frameUser: (p: Principal) => Promise<HomeUser>, agents: AgentSetup): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  // One approval that waits on the reader in another system (VAN-5013), read again from the catalog: the pane, or a page.
  app.get('/approval', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const key = c.req.query('key') ?? '';
    const found = key ? await approvalFor(ctx, p, key) : undefined;
    const html = found ? approvalBody(found.approval) : approvalGone();
    if (c.req.query('pane')) return c.html(`<div class="pane">${html}</div>`);
    const workspaces = await memberWorkspaces(ctx.db, p);
    const documents = await homeDocuments(ctx.dbRead, workspaces, p);
    const { spaces, shared, starred } = frameWorkspaces(workspaces, documents, p.userId);
    const csrf = c.get('csrf');
    return c.html(appPage({ title: found?.approval.title ?? 'Approval', nonce: c.get('nonce'), ...(csrf ? { csrf } : {}), user: await frameUser(p), workspaces: spaces, sharedCount: shared, starredCount: starred, place: { kind: 'home' }, agents, body: `<div class="pane ap-page">${html}</div>` }, APPROVAL_SCRIPT));
  });

  // A saved query opened by its link (VAN-3042): its items as the person who opens it may see them.
  app.get('/queries/:slug', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const slug = c.req.param('slug');
    const q = await savedQuery(ctx, p, slug);
    const pageNo = Math.max(1, Number(c.req.query('page')) || 1);
    const look: QueryLook = c.req.query('look') === 'list' ? 'list' : 'roadmap';
    const a = await runQuery(ctx, p, `saved: ${slug}`, { page: pageNo });
    // A query of one kind opens on that kind's Work tab too, where it shows as a list or a roadmap.
    const named = parseQuery(q.text).clauses.filter((x) => x.field === 'kind' && !x.not).flatMap((x) => x.value.split(','));
    const kind = named.length === 1 ? await kindByPrefix(ctx.db, p.orgId, named[0]!.toUpperCase()) : undefined;
    const at = kind ? (await accessibleWorkspaces(ctx.db, p)).find((w) => w.id === kind.workspace_id) : undefined;
    const board = kind && at ? `/w/${encodeURIComponent(at.slug)}?tab=work&kind=${encodeURIComponent(kind.prefix)}&query=${encodeURIComponent(`saved: ${slug}`)}` : undefined;
    const workspaces = await memberWorkspaces(ctx.db, p);
    const documents = await homeDocuments(ctx.dbRead, workspaces, p);
    const { spaces, shared, starred } = frameWorkspaces(workspaces, documents, p.userId);
    const csrf = c.get('csrf');
    return c.html(appPage({ title: q.name, nonce: c.get('nonce'), ...(csrf ? { csrf } : {}), user: await frameUser(p), workspaces: spaces, sharedCount: shared, starredCount: starred, place: { kind: 'work' }, agents, body: queryBody(q, a, slug, board, look) }, look === 'roadmap' ? ROADMAP_LOADER : ''));
  });

  // A space's front door (VAN-3029, VAN-3103): its members and filers file a request at /request/<space>, the space's one
  // request kind; /request/<PREFIX> names the kind itself. Prefixes and workspace slugs share one namespace, so neither shadows the other.
  app.get('/request/:at', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const named = c.req.param('at');
    const kind = (await kindByPrefix(ctx.db, p.orgId, named)) ?? (await jobKindOf(ctx.db, p.orgId, { slug: named }, 'request'));
    if (!kind || !isRequest(kind.definition)) throw new HttpError(404, `no space or kind of request ${named}`);
    // Its members and the filers it names file here (VAN-2027); anyone else is told whom to ask.
    if (!(await accessibleWorkspaces(ctx.db, p)).some((w) => w.id === kind.workspace_id)) await requireFiles(ctx.db, p, kind.workspace_id);
    const at = await maybe<{ slug: string; scope: string | null }>(ctx.db, 'select slug, scope from workspaces where id = $1', [kind.workspace_id]);
    const workspaces = await memberWorkspaces(ctx.db, p);
    const documents = await homeDocuments(ctx.dbRead, workspaces, p);
    const { spaces, shared, starred } = frameWorkspaces(workspaces, documents, p.userId);
    const csrf = c.get('csrf');
    const body = requestBody(kind, at?.slug ?? '', at?.scope ? ((await scopeNamed(ctx.db, p.orgId, at.scope))?.name ?? at.scope) : null);
    return c.html(appPage({ title: kind.name, nonce: c.get('nonce'), ...(csrf ? { csrf } : {}), user: await frameUser(p), workspaces: spaces, sharedCount: shared, starredCount: starred, place: { kind: 'work' }, agents, body }, REQUEST_SCRIPT));
  });

  // A scope's status update (VAN-3031), as the text space answers it.
  app.get('/status/:scope', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const at = c.req.param('scope');
    const thing = await statusThing(ctx, p, at);
    const editions = (await statusOutline(ctx, p, at)).split('\n').slice(1).map((l) => l.trim());
    const workspaces = await memberWorkspaces(ctx.db, p);
    const documents = await homeDocuments(ctx.dbRead, workspaces, p);
    const { spaces, shared, starred } = frameWorkspaces(workspaces, documents, p.userId);
    const csrf = c.get('csrf');
    return c.html(appPage({ title: thing.address, nonce: c.get('nonce'), ...(csrf ? { csrf } : {}), user: await frameUser(p), workspaces: spaces, sharedCount: shared, starredCount: starred, place: { kind: 'work' }, agents, body: statusBody(thing.address, thing.text, editions, await linksFor(ctx, p, keysOf(thing.text))) }));
  });

  // A style's builder (VAN-3034): its stewards edit and publish it; anyone who reads its workspace sees it read only.
  app.get('/styles/:workspace/:doc', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const ws = await requireWorkspace(ctx.db, p, c.req.param('workspace'), 'viewer');
    const d = await shownDocument(ctx.db, p, ws.id, c.req.param('doc'));
    if (!d) throw new HttpError(404, 'document not found');
    const workspaces = await memberWorkspaces(ctx.db, p);
    const documents = await homeDocuments(ctx.dbRead, workspaces, p);
    const { spaces, shared, starred } = frameWorkspaces(workspaces, documents, p.userId);
    const csrf = c.get('csrf');
    return c.html(appPage({ title: `${d.name}: style`, nonce: c.get('nonce'), ...(csrf ? { csrf } : {}), user: await frameUser(p), workspaces: spaces, sharedCount: shared, starredCount: starred, place: { kind: 'workspace', slug: ws.slug }, node: 'docs', agents, body: styleBuilderBody(`${ws.slug}/${d.slug}`, d.name) }, STYLE_BUILDER_SCRIPT));
  });

  // A program's card (VAN-0003), as the text space answers it, and one part whole with ?part=.
  app.get('/program/:scope', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const id = c.req.param('scope');
    const part = c.req.query('part') || undefined;
    const text = part ? await programPartText(ctx, p, id, part) : (await programThing(ctx, p, id)).text;
    const workspaces = await memberWorkspaces(ctx.db, p);
    const documents = await homeDocuments(ctx.dbRead, workspaces, p);
    const { spaces, shared, starred } = frameWorkspaces(workspaces, documents, p.userId);
    const csrf = c.get('csrf');
    return c.html(appPage({ title: `program/${id}`, nonce: c.get('nonce'), ...(csrf ? { csrf } : {}), user: await frameUser(p), workspaces: spaces, sharedCount: shared, starredCount: starred, place: { kind: 'work' }, agents, body: programBody(id, text, part, await linksFor(ctx, p, keysOf(text))) }));
  });

  // Analytics (VAN-3081): a week of counted facts at any zoom, as analytics/<zoom> answers it.
  app.get('/analytics/:id', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const id = c.req.param('id');
    const v = await analyticsView(ctx, p, id, c.req.query('p') || undefined);
    const body = `<header class="part-head"><h1>Analytics: ${escapeHtml(v.answer.zoom.name)}</h1></header>${analyticsHtml(v, analyticsHref())}`;
    const workspaces = await memberWorkspaces(ctx.db, p);
    const documents = await homeDocuments(ctx.dbRead, workspaces, p);
    const { spaces, shared, starred } = frameWorkspaces(workspaces, documents, p.userId);
    const csrf = c.get('csrf');
    return c.html(appPage({ title: `analytics/${id}`, nonce: c.get('nonce'), ...(csrf ? { csrf } : {}), user: await frameUser(p), workspaces: spaces, sharedCount: shared, starredCount: starred, place: { kind: 'analytics' }, agents, body }));
  });

  // A timesheet (VAN-3095): the week or month timesheet/<period> answers, drawn; ?person= reads another person's, for whoever may.
  app.get('/time/:period?', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const person = c.req.query('person') || undefined;
    const t = await timesheetThing(ctx, p, c.req.param('period') || undefined, person);
    const setting = await timeSetting(ctx.dbRead, p.orgId);
    const categories = setting.categories.map((x) => ({ id: x.id, name: x.name }));
    const body = timeBody({ t, own: t.sheet.userId === p.userId, submitOn: setting.submit.on && !!setting.submit.endpoint, ...(person ? { person } : {}), today: dayOf(), categories });
    const workspaces = await memberWorkspaces(ctx.db, p);
    const documents = await homeDocuments(ctx.dbRead, workspaces, p);
    const { spaces, shared, starred } = frameWorkspaces(workspaces, documents, p.userId);
    const csrf = c.get('csrf');
    return c.html(appPage({ title: 'Timesheet', nonce: c.get('nonce'), ...(csrf ? { csrf } : {}), user: await frameUser(p), workspaces: spaces, sharedCount: shared, starredCount: starred, place: { kind: 'other' }, agents, crumbs: [{ label: 'Timesheet' }], body }, TIME_SCRIPT));
  });

  app.get('/w/:workspace/work/:key', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const f = await findItem(ctx, p, c.req.param('key'));
    const ws = await maybe<{ slug: string; settings: Record<string, unknown> }>(ctx.db, 'select slug, settings from workspaces where id = $1', [f.item.workspaceId]);
    // An item is read from the workspace that holds its kind; an old or hand-made link is sent there.
    if (ws && ws.slug !== c.req.param('workspace')) return c.redirect(itemUrl(ws.slug, f.item.key));
    // The page lists every part the reader may see, up to the most one page draws.
    const card = await cardOf(ctx, p, f, ITEM_PAGE_PARTS);
    const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
    const [tl, files, body, working] = await Promise.all([timelineOf(ctx, f, p), filesOf(ctx, f), bodyOf(ctx, f.item), itemAgents(ctx, p, f, f.caller.role === 'author')]);
    // The lifecycle is drawn in the kind's own file, or in the file of the kind it builds on.
    const drawn = f.kind.definition.drawnIn;
    const drawer = drawn.kind ? await maybe<{ document_id: string }>(ctx.db, 'select document_id from item_kinds where org_id = $1 and prefix = $2', [p.orgId, drawn.kind]) : undefined;
    const lifecycleDoc = await maybe<{ slug: string; ws: string }>(ctx.db, 'select d.slug, w.slug as ws from documents d join workspaces w on w.id = d.workspace_id where d.id = $1', [drawer?.document_id ?? f.kind.document_id]);
    const workspace = (await accessibleWorkspaces(ctx.db, p)).find((w) => w.id === f.item.workspaceId);
    const workspaces = await memberWorkspaces(ctx.db, p);
    const documents = await homeDocuments(ctx.dbRead, workspaces, p);
    const { spaces, shared, starred } = frameWorkspaces(workspaces, documents, p.userId);
    const csrf = c.get('csrf');
    const lifecycleUrl = drawn.shipped || !lifecycleDoc ? undefined : `/w/${encodeURIComponent(lifecycleDoc.ws)}/${encodeURIComponent(lifecycleDoc.slug)}#${encodeURIComponent(drawn.view)}`;
    const moves = openMoves(f.kind.definition, f.item, f.caller, members);
    const insight = isInsight(f.kind.definition) ? await insightView(ctx, f, ws?.slug ?? c.req.param('workspace'), body, moves.some((o) => o.to === 'dismissed')) : undefined;
    const keys = await linksFor(ctx, p, [...keysOf(body, ...tl.entries.flatMap((e) => (e.text ? [e.text] : []))), ...keysIn(...tl.entries.flatMap((e) => [e.what, ...e.changes.map((x) => x.to ?? '')]), card.parent ?? '', ...Object.values(card.labels).map(String), ...(card.outlook?.waits.map((w) => w.key) ?? []))]);
    const html = itemBody(workspace, {
      card,
      keys,
      body,
      moves,
      timeline: tl.entries,
      older: tl.older,
      files,
      author: f.caller.role === 'author',
      held: f.item.holders.includes(p.userId),
      watching: f.item.watchers.includes(p.userId),
      lifecycleUrl,
      shipped: f.kind.definition.drawnIn.shipped,
      // The owner of a proposal accepts the changes they check: a move open to them to its done state.
      accepts: openMoves(f.kind.definition, f.item, f.caller, members).some((o) => classOf(f.kind.definition, o.to) === 'done'),
      evidence: evidenceRows(f.item.links),
      barred: barredApprovals(f.kind.definition, f.item, f.caller, members),
      flowUrl: ws ? flowHref(ws.slug, f.kind.prefix) : undefined,
      // A goal takes a goal of any kind as a part (VAN-3085); its own kind is the one to offer.
      partKinds: card.goal ? [f.kind.prefix, ...f.kind.definition.parts] : f.kind.definition.parts,
      // An outcome being charted waits on its unknowns before it has parts; its frontier starts with them.
      frontier: (card.related.partsTotal || f.item.links.some((l) => l.rel === 'waits-on')) && !card.goal ? await frontierOf(ctx, p, f) : undefined,
      chart: f.kind.definition.parts.length && !card.goal && f.item.class !== 'done' && f.item.class !== 'parked' && f.item.owner?.kind === 'user' && f.item.owner.id === p.userId && !f.locked ? f.item.events : undefined,
      stamp: card.related.partsTotal && !card.goal && f.caller.role === 'author' && !f.locked ? { starter: startersOf(ws?.settings ?? {}).includes(f.item.id) } : undefined,
      steps: card.related.partsTotal && !card.goal ? await stepsOf(ctx, p, f) : undefined,
      unknownKind: f.caller.role === 'author' ? unknownOffer(await jobKindOf(ctx.db, p.orgId, { id: f.item.workspaceId }, 'unknown')) : undefined,
      stops: await stopsFor(ctx, p, f),
      scopeText: await scopeWords(ctx, p.orgId, f.item.scope),
      insight,
      agents: working,
      reader: p.userId,
      me: (await people(ctx, [p.userId])).get(p.userId),
      doneTo: moves.find((o) => classOf(f.kind.definition, o.to) === 'done' && !asksNote(o.needs))?.to,
      ...(card.goal
        ? {
            goalPage: {
              history: await historyOf(ctx.dbRead, f.item),
              attestations: (await readingsOf(ctx.dbRead, f.item.id, { limit: READINGS_MAX })).rows.filter((r) => r.part === 'attested').map((r) => ({ at: r.at, points: r.value, ...(r.note ? { note: r.note } : {}) })),
              attests: f.caller.role === 'author' && !f.locked && attestRefusal(p, f.item) === undefined,
            },
          }
        : {}),
    });
    // A peek asks for the item alone.
    if (c.req.query('pane')) return c.html(`<div class="pane">${html}</div>`);
    return c.html(appPage({ title: `${card.key} ${card.title}`, nonce: c.get('nonce'), ...(csrf ? { csrf } : {}), user: await frameUser(p), workspaces: spaces, sharedCount: shared, starredCount: starred, place: workspace ? { kind: 'workspace', slug: workspace.slug } : { kind: 'home' }, node: `work:${card.key.slice(0, card.key.lastIndexOf('-'))}`, agents, body: html, crumbs: workspace ? [{ label: spaceName(workspace, p.userId), href: `/w/${encodeURIComponent(workspace.slug)}` }, { label: `${f.kind.prefix} ${f.kind.name}`, href: `/w/${encodeURIComponent(workspace.slug)}?tab=work&kind=${encodeURIComponent(f.kind.prefix)}` }, { label: card.key }] : [{ label: card.key }] }, WORK_SCRIPT + LIVE_SCRIPT + STATE_SCRIPT + TIMELINE_SCRIPT + (insight?.acts ? RULE_SCRIPT : '')));
  });

  // A workspace's goals for one year (VAN-3085); a personal workspace's are its owner's, in every workspace (VAN-3108).
  app.get('/w/:workspace/goals', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const asked = Number(c.req.query('year') ?? dayOf().slice(0, 4));
    const view = await goalsView(ctx, p, c.req.param('workspace'), Number.isInteger(asked) ? asked : Number(dayOf().slice(0, 4)));
    const workspace = (await accessibleWorkspaces(ctx.db, p)).find((w) => w.slug === view.workspace);
    const workspaces = await memberWorkspaces(ctx.db, p);
    const documents = await homeDocuments(ctx.dbRead, workspaces, p);
    const { spaces, shared, starred } = frameWorkspaces(workspaces, documents, p.userId);
    const csrf = c.get('csrf');
    // A manager reads a report's goals here without opening the report's workspace (VAN-3108).
    const name = workspace ? spaceName(workspace, p.userId) : (view.person?.person.name ?? view.workspace);
    const body = goalsBody(view, name, { dropped: c.req.query('dropped') === '1' });
    const crumbs = workspace ? [{ label: spaceName(workspace, p.userId), href: `/w/${encodeURIComponent(workspace.slug)}` }, { label: `Goals ${view.year}` }] : [{ label: `Goals ${view.year}` }];
    return c.html(appPage({ title: `Goals ${view.year}`, nonce: c.get('nonce'), ...(csrf ? { csrf } : {}), user: await frameUser(p), workspaces: spaces, sharedCount: shared, starredCount: starred, place: workspace ? { kind: 'workspace', slug: workspace.slug } : { kind: 'home' }, node: 'goals', crumbs, agents, body }));
  });

  // An item's plan (VAN-5011): the roadmap surface over the item and every item below it.
  app.get('/w/:workspace/work/:key/plan', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const f = await findItem(ctx, p, c.req.param('key'));
    const ws = await maybe<{ slug: string }>(ctx.db, 'select slug from workspaces where id = $1', [f.item.workspaceId]);
    if (ws && ws.slug !== c.req.param('workspace')) return c.redirect(`${itemUrl(ws.slug, f.item.key)}/plan`);
    const workspace = (await accessibleWorkspaces(ctx.db, p)).find((w) => w.id === f.item.workspaceId);
    if (!workspace) throw new HttpError(404, `no item ${f.item.key} that you may see`);
    const related = await relatedOf(ctx, p, f, 0);
    const asked = c.req.query('look') ?? '';
    const look: RoadmapLook = (ROADMAP_LOOKS as readonly string[]).includes(asked) ? (asked as RoadmapLook) : 'path';
    const workspaces = await memberWorkspaces(ctx.db, p);
    const documents = await homeDocuments(ctx.dbRead, workspaces, p);
    const { spaces, shared, starred } = frameWorkspaces(workspaces, documents, p.userId);
    const csrf = c.get('csrf');
    const body = planBody(workspace, spaceName(workspace, p.userId), f.kind.prefix, f.item.key, f.item.title, related, look);
    return c.html(appPage({ title: `${f.item.key} plan`, nonce: c.get('nonce'), ...(csrf ? { csrf } : {}), user: await frameUser(p), workspaces: spaces, sharedCount: shared, starredCount: starred, place: { kind: 'workspace', slug: workspace.slug }, node: `work:${f.kind.prefix}`, agents, body }, ROADMAP_LOADER));
  });

  return app;
}

/** The most parts an item's page lists; past it the page names the read for the rest. */
const ITEM_PAGE_PARTS = 200;
