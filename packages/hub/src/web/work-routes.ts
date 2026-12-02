/**
 * The work pages' data: the Work tab's model and the page of one item at
 * /w/:workspace/work/:key. Both read through the tracking verbs, so a
 * person named on an item sees the same item an agent or a module would,
 * and a person who may not see it is answered as if it did not exist.
 */
import { programPartText, programThing } from '../program/thing.ts';
import { programBody } from './program-page.ts';
import { hrefOn, runHtml, runsHtml, runsView } from './runs-page.ts';
import { analyticsHref, analyticsHtml, analyticsView } from './analytics-page.ts';
import { isRun, runWhole, whereOf } from '../tracking/runs.ts';
import { escapeHtml } from './html.ts';
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import type { Principal } from '../auth/principal.ts';
import type { AgentSetup } from '../agents.ts';
import type { HomeUser } from './home.ts';
import { memberWorkspaces, accessibleWorkspaces, requireWorkspace } from '../authz.ts';
import { documentBySlug } from '../documents/repo.ts';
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
import { membersOf, openMoves } from '../tracking/gate.ts';
import { barredApprovals, evidenceRows } from './work-evidence.ts';
import { flowHref } from './flow-page.ts';
import { bodyOf, cardOf, filesOf, find, history, notes } from '../tracking/read.ts';
import { relatedOf } from '../tracking/related.ts';
import { planBody } from './item-tree.ts';
import { classOf, kindByPrefix, type KindRow } from '../tracking/kinds.ts';
import { isRequest } from '../tracking/risk.ts';
import { requestBody, REQUEST_SCRIPT } from './request-page.ts';
import { DUE_FILTERS, readsDue, type DueFilter } from '../tracking/due.ts';
import { factsOf, isFact } from '../tracking/facts.ts';
import { mine } from '../tracking/mine.ts';
import { personNotifications } from '../notify/notify.ts';
import { mineBody } from './mine-page.ts';
import { defaultLook, itemUrl, WORK_SCRIPT, type WorkLook, type WorkTabModel } from './work-page.ts';
import { itemBody } from './item-page.ts';
import { READINGS_MAX, readingsOf } from '../tracking/goal.ts';
import { goalsView } from '../tracking/goals-view.ts';
import { goalsBody } from './goal-view.ts';
import { dayOf } from '../day.ts';
import { INBOX_SCRIPT } from './inbox.ts';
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
import type { KindSetup } from './settings-tab.ts';
import { statusOutline, statusThing } from '../status/write.ts';
import { statusBody } from './status-page.ts';
import { RULE_SCRIPT } from './decisions-page.ts';
import { insightView } from './insight-view.ts';
import { isInsight } from '../insights/insight.ts';
import { scopeNamed, scopeText } from '../scopes/repo.ts';

/** An item's scope as a person says it, from the tree; undefined for none, or one the tree does not hold. */
const scopeWords = async (ctx: AppContext, orgId: string, id: string | null): Promise<string | undefined> => {
  const s = id ? await scopeNamed(ctx.db, orgId, id) : undefined;
  return s && scopeText(s);
};
import { COMMENT_SCRIPT } from './record-page.ts';

export async function workTabModel(ctx: AppContext, p: Principal, kinds: readonly KindRow[], q: Record<string, string>, workspace: string): Promise<WorkTabModel> {
  const none: WorkTabModel = { kinds, counts: {}, rows: [], total: 0, factCounts: {}, look: 'list', roadmapLook: 'lanes', author: false, filters: {}, saved: [] };
  const dept = await departmentOf(ctx, p.orgId, workspace);
  if (!kinds.length && !dept) return none;
  // With no kind picked the tab opens on the workspace's own roadmap: every kind, the top items with their parts (VAN-3068); a department's, on its whole scope (VAN-3086).
  if (!q['kind']) return allModel(ctx, p, kinds, q, workspace, none, dept);
  const current = kinds.find((k) => k.prefix === q['kind']) ?? kinds[0]!;
  const state = current.definition.states.some((s) => s.id === q['state']) ? q['state'] : undefined;
  // A kind that reads due dates can be narrowed to the items overdue or due soon, with a count of each.
  const dated = readsDue(current.definition);
  const due = dated && (DUE_FILTERS as readonly string[]).includes(q['due'] ?? '') ? (q['due'] as DueFilter) : undefined;
  const counts = (await find(ctx, p, { kinds: [current.prefix], countBy: 'state' })).counts ?? {};
  // The query narrows the list as it does for an agent (VAN-3042); one it refuses shows its refusal and narrows nothing.
  const filters = filtersOf(q);
  // The facts the hub works out (VAN-3071) narrow it the same way, each chip with its count.
  const facts = factsOf(current.definition);
  const fact = q['fact'] && isFact(q['fact']) && facts.includes(q['fact']) ? q['fact'] : undefined;
  const within = { kinds: [current.prefix], ...(state ? { state } : {}), ...(due ? { due } : {}), ...(fact ? { fact } : {}) };
  let error: string | undefined;
  const page = filters.query
    ? await runQuery(ctx, p, filters.query, { within, limit: 100 }).catch(async (err: unknown) => {
        error = (err as Error).message;
        return find(ctx, p, { ...within, limit: 100 });
      })
    : await find(ctx, p, { ...within, limit: 100 });
  const saved = (await listSaved(ctx, p, 20)).queries;
  const factCounts = Object.fromEntries(await Promise.all(facts.map(async (f) => [f, (await find(ctx, p, { kinds: [current.prefix], fact: f, limit: 1 })).total] as const)));
  const dueCounts = dated ? { overdue: (await find(ctx, p, { kinds: [current.prefix], due: 'overdue', limit: 1 })).total, soon: (await find(ctx, p, { kinds: [current.prefix], due: 'soon', limit: 1 })).total } : undefined;
  // The roadmap's own looks, and the board and timeline it replaced, open the roadmap on that look; a link made before keeps working.
  const asked = q['look'] ?? '';
  const named: RoadmapLook | undefined = asked === 'board' ? 'lanes' : (ROADMAP_LOOKS as readonly string[]).includes(asked) ? (asked as RoadmapLook) : undefined;
  const look: WorkLook = asked === 'list' ? 'list' : asked === 'roadmap' || named ? 'roadmap' : defaultLook(current);
  const author = (await accessibleWorkspaces(ctx.db, p)).find((w) => w.id === current.workspace_id)?.role === 'author';
  const events = await eventsOf(ctx, current);
  return { kinds, current, counts, rows: page.rows, total: page.total, state, due, ...(dueCounts ? { dueCounts } : {}), fact, factCounts, look, roadmapLook: named ?? 'lanes', ...(events ? { events } : {}), author, filters, saved, ...(error ? { error } : {}) };
}

/** Each kind the workspace defines, as its Settings tab lists it: its flow, the file that keeps it, and its count. */
export async function kindSetup(ctx: AppContext, p: Principal, workspace: string, kinds: readonly KindRow[]): Promise<KindSetup[]> {
  const docs = await ctx.dbRead.query<{ id: string; slug: string }>('select id, slug from documents where id = any($1::text[])', [kinds.map((k) => k.document_id).filter((x): x is string => !!x)]);
  const slugOf = new Map(docs.map((d) => [d.id, d.slug]));
  const counts = (await find(ctx, p, { kinds: kinds.map((k) => k.prefix), countBy: 'kind' })).counts ?? {};
  return kinds.map((k) => {
    const doc = k.document_id ? slugOf.get(k.document_id) : undefined;
    return { prefix: k.prefix, name: k.name, flow: flowHref(workspace, k.prefix), ...(doc ? { document: `/w/${encodeURIComponent(workspace)}/${encodeURIComponent(doc)}` } : {}), items: counts[k.prefix] ?? 0 };
  });
}

/** The tab across every kind: the workspace's roadmap, or the same items as a list, narrowed by the bar's query. */
async function allModel(ctx: AppContext, p: Principal, kinds: readonly KindRow[], q: Record<string, string>, workspace: string, none: WorkTabModel, dept: string | undefined): Promise<WorkTabModel> {
  const filters = filtersOf(q);
  // A department's lineup is every open item under its scope in the order it steers them; its drag writes the lineup.
  const lineup = dept !== undefined && q['look'] === 'lineup';
  const base = lineup ? `scope: ${dept} state: open sort: lineup` : dept ? `scope: ${dept} parent: none` : `workspace: ${workspace} parent: none`;
  const query = `${base}${filters.query ? ` ${filters.query}` : ''}`;
  const look: WorkLook = q['look'] === 'list' ? 'list' : 'roadmap';
  const asked = q['look'] ?? '';
  const named: RoadmapLook | undefined = (ROADMAP_LOOKS as readonly string[]).includes(asked) ? (asked as RoadmapLook) : undefined;
  let error: string | undefined;
  const page = await runQuery(ctx, p, query, { limit: 100 }).catch((err: unknown) => {
    error = (err as Error).message;
    return { rows: [], total: 0 };
  });
  const author = (await accessibleWorkspaces(ctx.db, p)).some((w) => w.slug === workspace && w.role === 'author');
  return { ...none, all: { query, base, ...(dept ? { dept } : {}), ...(lineup ? { lineup: true as const } : {}) }, rows: page.rows, total: page.total, look, roadmapLook: named ?? 'lanes', author, filters, saved: (await listSaved(ctx, p, 20)).queries, ...(error ? { error } : {}) };
}

/** The scope a department's workspace opens on: its owner scope, when scopes sit under it (VAN-3086). */
async function departmentOf(ctx: AppContext, orgId: string, workspace: string): Promise<string | undefined> {
  const r = await ctx.dbRead.query<{ scope: string }>('select w.scope from workspaces w where w.org_id = $1 and w.slug = $2 and w.scope is not null and exists (select 1 from scopes s where s.org_id = $1 and s.parent = w.scope)', [orgId, workspace]);
  return r[0]?.scope;
}

/** The live stream of the document that defines the kind, told of the kind's items: an open roadmap reads again when they move. */
async function eventsOf(ctx: AppContext, kind: KindRow): Promise<string | undefined> {
  const doc = await ctx.dbRead.query<{ ws: string; slug: string }>('select w.slug as ws, d.slug from documents d join workspaces w on w.id = d.workspace_id where d.id = $1', [kind.document_id]);
  const d = doc[0];
  return d ? `/w/${encodeURIComponent(d.ws)}/${encodeURIComponent(d.slug)}/api/events?kinds=${encodeURIComponent(kind.prefix)}` : undefined;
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

  // A person's own work across every workspace (VAN-3024), and what the hub told them (VAN-6001).
  app.get('/work', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const workspaces = await memberWorkspaces(ctx.db, p);
    const documents = await homeDocuments(ctx.dbRead, workspaces, p.userId);
    const { spaces, shared, starred } = frameWorkspaces(workspaces, documents, p.userId);
    const csrf = c.get('csrf');
    const names = new Map(workspaces.map((w) => [w.slug, spaceName(w, p.userId)]));
    const body = mineBody(await mine(ctx, p), await personNotifications(ctx, p.userId, 20), Date.now(), (slug) => names.get(slug) ?? slug);
    return c.html(appPage({ title: 'My work', nonce: c.get('nonce'), ...(csrf ? { csrf } : {}), user: await frameUser(p), workspaces: spaces, sharedCount: shared, starredCount: starred, place: { kind: 'work' }, agents, body }, RULE_SCRIPT + INBOX_SCRIPT + WORK_SCRIPT + COMMENT_SCRIPT + APPROVAL_SCRIPT + LIVE_SCRIPT));
  });

  // One approval that waits on the reader in another system (VAN-5013), read again from the catalog: the pane, or a page.
  app.get('/approval', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const key = c.req.query('key') ?? '';
    const found = key ? await approvalFor(ctx, p, key) : undefined;
    const html = found ? approvalBody(found.approval) : approvalGone();
    if (c.req.query('pane')) return c.html(`<div class="pane">${html}</div>`);
    const workspaces = await memberWorkspaces(ctx.db, p);
    const documents = await homeDocuments(ctx.dbRead, workspaces, p.userId);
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
    const documents = await homeDocuments(ctx.dbRead, workspaces, p.userId);
    const { spaces, shared, starred } = frameWorkspaces(workspaces, documents, p.userId);
    const csrf = c.get('csrf');
    return c.html(appPage({ title: q.name, nonce: c.get('nonce'), ...(csrf ? { csrf } : {}), user: await frameUser(p), workspaces: spaces, sharedCount: shared, starredCount: starred, place: { kind: 'work' }, agents, body: queryBody(q, a, slug, board, look) }, look === 'roadmap' ? ROADMAP_LOADER : ''));
  });

  // A program's front door (VAN-3029): anyone in the organization files a request of a kind built on the shipped request.
  app.get('/request/:prefix', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const kind = await kindByPrefix(ctx.db, p.orgId, c.req.param('prefix'));
    if (!kind || !isRequest(kind.definition)) throw new HttpError(404, `no kind of request ${c.req.param('prefix')}`);
    const at = await maybe<{ slug: string; scope: string | null }>(ctx.db, 'select slug, scope from workspaces where id = $1', [kind.workspace_id]);
    const workspaces = await memberWorkspaces(ctx.db, p);
    const documents = await homeDocuments(ctx.dbRead, workspaces, p.userId);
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
    const documents = await homeDocuments(ctx.dbRead, workspaces, p.userId);
    const { spaces, shared, starred } = frameWorkspaces(workspaces, documents, p.userId);
    const csrf = c.get('csrf');
    return c.html(appPage({ title: thing.address, nonce: c.get('nonce'), ...(csrf ? { csrf } : {}), user: await frameUser(p), workspaces: spaces, sharedCount: shared, starredCount: starred, place: { kind: 'work' }, agents, body: statusBody(thing.address, thing.text, editions, await linksFor(ctx, p, keysOf(thing.text))) }));
  });

  // A style's builder (VAN-3034): its stewards edit and publish it; anyone who reads its workspace sees it read only.
  app.get('/styles/:workspace/:doc', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const ws = await requireWorkspace(ctx.db, p, c.req.param('workspace'), 'viewer');
    const d = await documentBySlug(ctx.db, ws.id, c.req.param('doc'));
    if (!d) throw new HttpError(404, 'document not found');
    const workspaces = await memberWorkspaces(ctx.db, p);
    const documents = await homeDocuments(ctx.dbRead, workspaces, p.userId);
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
    const documents = await homeDocuments(ctx.dbRead, workspaces, p.userId);
    const { spaces, shared, starred } = frameWorkspaces(workspaces, documents, p.userId);
    const csrf = c.get('csrf');
    return c.html(appPage({ title: `program/${id}`, nonce: c.get('nonce'), ...(csrf ? { csrf } : {}), user: await frameUser(p), workspaces: spaces, sharedCount: shared, starredCount: starred, place: { kind: 'work' }, agents, body: programBody(id, text, part, await linksFor(ctx, p, keysOf(text))) }));
  });

  // Runs (VAN-3074, VAN-3081): a scope's, a workspace's, your workspaces' (~), or the estate's lanes with the chosen run, or one run whole, as runs/<id> answers it.
  app.get('/runs/:id', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const id = c.req.param('id');
    const after = c.req.query('after');
    let body: string;
    if (await isRun(ctx, p, id)) {
      const r = await runWhole(ctx, p, id, after && /^\d+$/.test(after) ? { after: Number(after) } : {});
      const links = await linksFor(ctx, p, [...r.items.map((i) => i.key), ...r.filed.map((f) => f.key), ...r.events.map((e) => e.key), ...(r.handout?.items ?? [])]);
      body = `<header class="part-head"><h1>Run</h1></header>${runHtml(r, links, (_w, run, next) => `/runs/${encodeURIComponent(run ?? id)}${next !== undefined ? `?after=${next}` : ''}`, { span: 'day', mine: false }, after ? Number(after) : undefined)}`;
    } else {
      const where = await whereOf(ctx, p, id);
      const v = await runsView(ctx, p, where, { w: c.req.query('w'), run: c.req.query('run'), after });
      const base = `/runs/${encodeURIComponent(id)}`;
      const here = where.kind === 'workspace' || where.kind === 'scope' ? { label: where.name, base } : undefined;
      body = `<header class="part-head"><h1>Runs in ${escapeHtml(where.name)}</h1></header>${runsHtml(v, hrefOn(base), { after: after ? Number(after) : undefined, here })}`;
    }
    const workspaces = await memberWorkspaces(ctx.db, p);
    const documents = await homeDocuments(ctx.dbRead, workspaces, p.userId);
    const { spaces, shared, starred } = frameWorkspaces(workspaces, documents, p.userId);
    const csrf = c.get('csrf');
    return c.html(appPage({ title: `runs/${id}`, nonce: c.get('nonce'), ...(csrf ? { csrf } : {}), user: await frameUser(p), workspaces: spaces, sharedCount: shared, starredCount: starred, place: { kind: 'runs' }, agents, body }));
  });

  // Analytics (VAN-3081): a week of counted facts at any zoom, as analytics/<zoom> answers it.
  app.get('/analytics/:id', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const id = c.req.param('id');
    const v = await analyticsView(ctx, p, id, c.req.query('p') || undefined);
    const body = `<header class="part-head"><h1>Analytics: ${escapeHtml(v.answer.zoom.name)}</h1></header>${analyticsHtml(v, analyticsHref())}`;
    const workspaces = await memberWorkspaces(ctx.db, p);
    const documents = await homeDocuments(ctx.dbRead, workspaces, p.userId);
    const { spaces, shared, starred } = frameWorkspaces(workspaces, documents, p.userId);
    const csrf = c.get('csrf');
    return c.html(appPage({ title: `analytics/${id}`, nonce: c.get('nonce'), ...(csrf ? { csrf } : {}), user: await frameUser(p), workspaces: spaces, sharedCount: shared, starredCount: starred, place: { kind: 'analytics' }, agents, body }));
  });

  app.get('/w/:workspace/work/:key', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const f = await findItem(ctx, p, c.req.param('key'));
    const ws = await maybe<{ slug: string }>(ctx.db, 'select slug from workspaces where id = $1', [f.item.workspaceId]);
    // An item is read from the workspace that holds its kind; an old or hand-made link is sent there.
    if (ws && ws.slug !== c.req.param('workspace')) return c.redirect(itemUrl(ws.slug, f.item.key));
    // The page lists every part the reader may see, up to the most one page draws.
    const card = await cardOf(ctx, p, f, ITEM_PAGE_PARTS);
    const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
    const [n, h, files, body] = await Promise.all([notes(ctx, f), history(ctx, f), filesOf(ctx, f), bodyOf(ctx, f.item)]);
    // The lifecycle is drawn in the kind's own file, or in the file of the kind it builds on.
    const drawn = f.kind.definition.drawnIn;
    const drawer = drawn.kind ? await maybe<{ document_id: string }>(ctx.db, 'select document_id from item_kinds where org_id = $1 and prefix = $2', [p.orgId, drawn.kind]) : undefined;
    const lifecycleDoc = await maybe<{ slug: string; ws: string }>(ctx.db, 'select d.slug, w.slug as ws from documents d join workspaces w on w.id = d.workspace_id where d.id = $1', [drawer?.document_id ?? f.kind.document_id]);
    const workspace = (await accessibleWorkspaces(ctx.db, p)).find((w) => w.id === f.item.workspaceId);
    const workspaces = await memberWorkspaces(ctx.db, p);
    const documents = await homeDocuments(ctx.dbRead, workspaces, p.userId);
    const { spaces, shared, starred } = frameWorkspaces(workspaces, documents, p.userId);
    const csrf = c.get('csrf');
    const lifecycleUrl = drawn.shipped || !lifecycleDoc ? undefined : `/w/${encodeURIComponent(lifecycleDoc.ws)}/${encodeURIComponent(lifecycleDoc.slug)}#${encodeURIComponent(drawn.view)}`;
    const noteLines = n.lines.map((l) => l.replace(/^### /, '**').replace(/\n\n/, '**\n\n'));
    const moves = openMoves(f.kind.definition, f.item, f.caller, members);
    const insight = isInsight(f.kind.definition) ? await insightView(ctx, f, ws?.slug ?? c.req.param('workspace'), body, moves.some((o) => o.to === 'dismissed')) : undefined;
    const keys = await linksFor(ctx, p, [...keysOf(body, ...noteLines), ...keysIn(...h.lines, card.parent ?? '', ...Object.values(card.labels).map(String), ...(card.outlook?.waits.map((w) => w.key) ?? []))]);
    const html = itemBody(workspace, workspace ? spaceName(workspace, p.userId) : '', {
      card,
      keys,
      body,
      moves,
      notes: noteLines,
      history: h.lines,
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
      stops: await stopsFor(ctx, p, f),
      scopeText: await scopeWords(ctx, p.orgId, f.item.scope),
      insight,
      ...(card.goal ? { readings: (await readingsOf(ctx.dbRead, f.item.id, { limit: READINGS_MAX })).rows } : {}),
    });
    // The Inbox's pane asks for the item alone.
    if (c.req.query('pane')) return c.html(`<div class="pane">${html}</div>`);
    return c.html(appPage({ title: `${card.key} ${card.title}`, nonce: c.get('nonce'), ...(csrf ? { csrf } : {}), user: await frameUser(p), workspaces: spaces, sharedCount: shared, starredCount: starred, place: workspace ? { kind: 'workspace', slug: workspace.slug } : { kind: 'home' }, node: `work:${card.key.slice(0, card.key.lastIndexOf('-'))}`, agents, body: html }, WORK_SCRIPT + LIVE_SCRIPT + (insight?.acts ? RULE_SCRIPT : '')));
  });

  // A workspace's goals for one year (VAN-3085).
  app.get('/w/:workspace/goals', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const asked = Number(c.req.query('year') ?? dayOf().slice(0, 4));
    const view = await goalsView(ctx, p, c.req.param('workspace'), Number.isInteger(asked) ? asked : Number(dayOf().slice(0, 4)));
    const workspace = (await accessibleWorkspaces(ctx.db, p)).find((w) => w.slug === view.workspace);
    const workspaces = await memberWorkspaces(ctx.db, p);
    const documents = await homeDocuments(ctx.dbRead, workspaces, p.userId);
    const { spaces, shared, starred } = frameWorkspaces(workspaces, documents, p.userId);
    const csrf = c.get('csrf');
    const body = goalsBody(view, workspace ? spaceName(workspace, p.userId) : view.workspace);
    return c.html(appPage({ title: `Goals ${view.year}`, nonce: c.get('nonce'), ...(csrf ? { csrf } : {}), user: await frameUser(p), workspaces: spaces, sharedCount: shared, starredCount: starred, place: workspace ? { kind: 'workspace', slug: workspace.slug } : { kind: 'home' }, agents, body }));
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
    const documents = await homeDocuments(ctx.dbRead, workspaces, p.userId);
    const { spaces, shared, starred } = frameWorkspaces(workspaces, documents, p.userId);
    const csrf = c.get('csrf');
    const body = planBody(workspace, spaceName(workspace, p.userId), f.kind.prefix, f.item.key, f.item.title, related, look);
    return c.html(appPage({ title: `${f.item.key} plan`, nonce: c.get('nonce'), ...(csrf ? { csrf } : {}), user: await frameUser(p), workspaces: spaces, sharedCount: shared, starredCount: starred, place: { kind: 'workspace', slug: workspace.slug }, node: `work:${f.kind.prefix}`, agents, body }, ROADMAP_LOADER));
  });

  return app;
}

/** The most parts an item's page lists; past it the page names the read for the rest. */
const ITEM_PAGE_PARTS = 200;
