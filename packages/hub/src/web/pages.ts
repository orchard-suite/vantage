/**
 * Browser routes: the shell, the admin page, the API page, the viewer per document with its bundle
 * (the event stream and presence are live-routes.ts), the embed route, guest link entry, the kit page, and
 * the font and brand files the pages load.
 */
import { describe } from '../identity/describe.ts';
import { analyticsHref, analyticsModel, analyticsView } from './analytics-page.ts';
import { workCrumbs, workHeadModel, workTabList, viewsOf } from './work-head.ts';
import { dayText } from '../day.ts';
import { workspaceScope } from '../scopes/outline.ts';
import { Hono, type Context } from 'hono';
import { brandAsset, editorScript, engineScript, fontAsset, roadmapScript, viewerScript } from '@vantage/render';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import { mayCreateTeamWorkspace, memberWorkspaces, requireWorkspace, workspaceBySlug } from '../authz.ts';
import { mirrorView } from '../workspace-mirror.ts';
import type { Principal } from '../auth/principal.ts';
import { adminRoutes } from './admin-routes.ts';
import { SETTINGS_TABS, settingsRoutes } from './settings-routes.ts';
import { readPrefs } from '../prefs/repo.ts';
import { firstRun } from './first-run.ts';
import { headVersion } from '../documents/repo.ts';
import { embedHtml, messageHtml, passcodeHtml, viewerHtml } from './html.ts';
import { readerIdentity, homeDocuments, thumbnailArtifacts, type HomeDocument } from './home-data.ts';
import type { PageAction } from './frame.ts';
import type { HomeUser } from './home.ts';
import { present, recordUrl, requireDecision } from '../decisions/read.ts';
import { refOf, revisionsOf } from '../decisions/repo.ts';
import { itemsOfRecord } from '../decisions/items.ts';
import { listComments, mentionTokens, onRecord } from '../comments.ts';
import { COMMENT_SCRIPT } from './record-page.ts';
import { shakenByRuling } from '../tracking/shaken.ts';
import { mayRule, waits } from '../decisions/rule.ts';
import { isAgent, realUserId } from '../auth/principal.ts';
import { RULE_SCRIPT, keysOf, recordMarkdown } from './decisions-page.ts';
import { decisionBody } from './record-view.ts';
import { linksFor } from '../text/links.ts';
import { decisionCitations } from '../decisions/backlinks.ts';
import { appPage } from './frame.ts';
import type { Viewing } from './view-as-banner.ts';
import { viewablePeople } from '../auth/view-as.ts';
import { frameWorkspaces } from './home.ts';
import { isMine, spaceName } from './library.ts';
import { workspaceHtml, type WorkspaceTab } from './workspace.ts';
import { importHtml } from './import-page.ts';
import { newDiagramHtml } from './new-page.ts';
import { allowance } from '../revise/limits.ts';
import { startExamples, starter, starterPicture } from './starters.ts';
import { kitHtml } from './kit.ts';
import { libraryRoutes } from './library-routes.ts';
import { docRoutes } from './doc-page.ts';
import { kindsIn } from '../tracking/kinds.ts';
import { workRoutes } from './work-routes.ts';
import { workTabModel } from './work-model.ts';
import { floorRoutes } from './floor-routes.ts';
import { flowRoutes } from './flow-routes.ts';
import { conflictRoutes } from './conflict-routes.ts';
import { governanceRoutes } from './governance-routes.ts';
import { homesRoutes } from './homes-routes.ts';
import { openWork } from '../desk/held.ts';
import { spacePages, recordsHref, recordListOrder } from './space-routes.ts';
import { spacePage } from './room-page.ts';
import { startsProjects } from './create.ts';
import { recordSteps, stepsMark, STEP_SCRIPT } from './records-page.ts';
import { personNotifications } from '../notify/notify.ts';
import { deskModel, deskRoutes } from './desk-routes.ts';
import { newProject, sendPage } from './app-page.ts';
import { apiHtml } from './api-page.ts';
import { API_VERSION } from '../api/index.ts';
import type { RouteDoc } from '../api/openapi.ts';
import { csp } from './middleware.ts';
import { GUEST_COOKIE, resolveFile } from './resolve.ts';
import { readerAudio, readerRecordings } from '../api/recordings.ts';
import { bundleResponse, fileResponse, headBundle, viewEntryResponse, viewKitResponse } from './bundle-serve.ts';
import { createRateLimiter } from '../ratelimit.ts';
import { HttpError, notFound, unauthorized } from '../http.ts';
import { listMentions, userLabels } from '../mentions.ts';
import { checkPasscode, resolveGuestLink } from '../guest.ts';
import { cookieHeader, readCookie } from '../auth/session.ts';
import { open, seal } from '../crypto.ts';
import { readerTheme } from '../theme.ts';
import { favoriteState } from '../favorites/repo.ts';
import { keepsFavorites } from '../favorites/write.ts';
import { agentSetup } from '../agents.ts';
import { cardPicture } from './card-picture.ts';
import { journalModel, journalView } from './journal-page.ts';
import { spaceHead } from './space-head.ts';
import { shellNav } from './shell-data.ts';
import { keepsJournal } from '../journal/text.ts';

export const GUEST_LIMIT = { requests: 120, windowMs: 60_000 };

export function pageRoutes(ctx: AppContext, apiReference: readonly RouteDoc[]): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const guestLimiter = createRateLimiter(GUEST_LIMIT.requests, GUEST_LIMIT.windowMs);
  // A guest's viewer reads one entry per view of a large document, so entries have a limit of their own.
  const entryLimiter = createRateLimiter(GUEST_LIMIT.requests * 10, GUEST_LIMIT.windowMs);
  const secure = ctx.config.PUBLIC_URL.startsWith('https://');
  const agents = agentSetup(ctx.config.PUBLIC_URL, ctx.config.AGENT_SETUP);
  /** Who the sidebar shows as signed in, and what it offers them. */
  const frameUser = async (p: Principal, desk?: number): Promise<HomeUser & { readonly admin: boolean }> => ({
    id: p.userId,
    ...(await readerIdentity(ctx.db, p)),
    signOut: p.via === 'session',
    admin: p.admin,
    makesWorkspaces: await mayCreateTeamWorkspace(ctx.db, ctx.config.TEAM_WORKSPACES, p),
    theme: readerTheme(p),
    ...(keepsFavorites(p) ? { favorites: await favoriteState(ctx.db, p.orgId, p.userId) } : {}),
    ...(p.viewAs ? { viewing: await viewing(p, p.viewAs.by) } : {}),
    shell: await shellNav(ctx, p, desk),
  });
  /** The banner's model while an admin views as this person (VAN-2019). */
  const space = spacePages(ctx, frameUser, agents);
  const viewing = async (p: Principal, by: string): Promise<Viewing> => ({ id: p.userId, ...(await readerIdentity(ctx.db, p)), people: await viewablePeople(ctx.db, p.orgId, by) });

  // The Library and search come first: they send the old addresses they replace on before the home and workspace pages draw.
  app.route('/', libraryRoutes(ctx));

  app.get('/', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const workspaces = await memberWorkspaces(ctx.db, p);
    const documents = await homeDocuments(ctx.dbRead, workspaces, p);
    // Older links narrowed the home page to one workspace; that is the workspace page now.
    const ws = c.req.query('ws');
    if (ws && workspaces.some((w) => w.slug === ws)) return c.redirect(`/w/${encodeURIComponent(ws)}`);
    const show = c.req.query('show');
    // Opening the hub from outside it (a bookmark, a typed address) lands on the start page the reader picked; a link inside the hub reaches the Desk.
    const prefs = await readPrefs(ctx.dbRead, p.userId);
    if (!show) {
      const slug = prefs['start.page'].startsWith('space:') ? prefs['start.page'].slice(6) : undefined;
      if (slug && c.req.header('sec-fetch-site') === 'none' && workspaces.some((w) => w.slug === slug)) return c.redirect(`/w/${encodeURIComponent(slug)}`);
    }
    // Mentions are the Desk's now: the ones that ask something wait under Answer, the rest under Mentioned.
    if (show === 'mentions') return c.redirect('/?tab=mentioned', 301);
    const desk = await deskModel(ctx, p, { workspaces, documents, tab: c.req.query('tab'), open: c.req.query('open') });
    if (desk) return sendPage(ctx, c, { title: desk.desk.counts.all ? `Desk (${desk.desk.counts.all})` : 'Desk', place: { kind: 'home' }, crumbs: [{ label: 'Desk' }], actions: [newProject()], view: { kind: 'desk', ...desk } }, desk.desk.counts.all);
    // A first run, with nothing on the Desk and nowhere to work yet, meets the Welcome instead (first-run.ts).
    const holds = { mine: await openWork(ctx, p), told: await personNotifications(ctx, p.userId, 20), mentions: await listMentions(ctx, p) };
    const own = workspaces.find((w) => isMine(w, p.userId));
    if (firstRun(workspaces, documents, holds, prefs['welcome.seen'])) return sendPage(ctx, c, { title: 'Welcome', place: { kind: 'home' }, crumbs: [{ label: 'Welcome' }], view: { kind: 'welcome', ...(own ? { own: own.slug } : {}) } });
    ctx.log.debug('shell.render', { userId: p.userId, workspaces: workspaces.length, documents: documents.length, place: 'home' });
    const writable = workspaces.filter((w) => w.role === 'author');
    const first = writable.find((w) => isMine(w, p.userId)) ?? writable[0];
    return sendPage(ctx, c, { title: 'Vantage', place: { kind: 'home' }, actions: [newProject()], view: { kind: 'start', ...(first ? { own: first.slug } : {}), examples: first ? startExamples() : [] } });
  });

  app.get('/w/:workspace', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const workspace = await requireWorkspace(ctx.db, p, c.req.param('workspace'), 'viewer');
    // Members, connectors, publications, settings, and activity are the space's settings now (VAN-5017).
    const moved = SETTINGS_TABS[c.req.query('tab') ?? ''];
    if (moved) return c.redirect(`/settings/spaces/${encodeURIComponent(workspace.slug)}#${moved}`, 301);
    const workspaces = await memberWorkspaces(ctx.db, p);
    // An admin may open a workspace nobody shared with them; it stays out of their sidebar.
    const visiting = !workspaces.some((w) => w.id === workspace.id);
    // The frame's documents: read only by a page that draws the frame here, not by the Room.
    const allDocuments = (): Promise<HomeDocument[]> => homeDocuments(ctx.dbRead, visiting ? [...workspaces, workspace] : workspaces, p);
    const asked = c.req.query('tab');
    // The Runs tab became the Floor, narrowed to this space (VAN-5017).
    if (asked === 'runs') return c.redirect(`/floor?space=${encodeURIComponent(workspace.slug)}`, 301);
    const tab: WorkspaceTab | undefined = asked === 'journal' && keepsJournal(workspace) ? 'journal' : asked === 'work' || asked === 'analytics' ? asked : undefined;
    // The records moved to a page of their own; an old link keeps its filters.
    if (asked === 'decisions') return c.redirect(recordsHref(workspace.slug, { registry: c.req.query('registry'), category: c.req.query('category'), status: c.req.query('status'), q: c.req.query('q') }));
    // A space opens on its Room (VAN-5017); an unknown part does too.
    if (!tab && asked) return c.redirect(`/w/${encodeURIComponent(workspace.slug)}`);
    const kinds = await kindsIn(ctx.db, p.orgId, [workspace.id]);
    if (!tab) {
      const who = await readerIdentity(ctx.db, p);
      const page = await spacePage(ctx, p, workspace, workspaces, [who.name, who.email].filter((x): x is string => !!x));
      const h = page.view.head;
      const crumbs = [...(visiting ? [{ label: 'Admin', href: '/admin' }] : []), ...(h.home ? [{ label: h.home.name, href: `/w/${encodeURIComponent(h.home.slug)}` }] : []), { label: h.name }];
      const base = { title: h.name, place: visiting ? ({ kind: 'admin' } as const) : ({ kind: 'workspace', slug: workspace.slug } as const), node: 'room' as const, crumbs };
      if (page.empty) return sendPage(ctx, c, { ...base, view: { kind: 'space-empty', ...page.view } });
      const projects = startsProjects(workspace, visiting, Boolean(h.mirror));
      return sendPage(ctx, c, { ...base, ...(projects ? { actions: [newProject(workspace.slug)] } : {}), view: { kind: 'room', ...page.view } });
    }
    const [scope, program, source] = await Promise.all([workspaceScope(ctx, p.orgId, workspace.scope), workspaceScope(ctx, p.orgId, workspace.program), mirrorView(ctx, workspace)]);
    const head = spaceHead({ ws: workspace, userId: p.userId, visiting, source, ...(scope ? { scope } : {}), ...(program ? { program } : {}), workspaces });
    const spaceCrumbs = [...(visiting ? [{ label: 'Admin', href: '/admin' }] : []), { label: head.name, href: `/w/${encodeURIComponent(workspace.slug)}` }];
    const partCrumbs = (label: string) => [...spaceCrumbs, { label }];
    const partBase = { title: head.name, place: visiting ? ({ kind: 'admin' } as const) : ({ kind: 'workspace', slug: workspace.slug } as const), ...(startsProjects(workspace, visiting, Boolean(source.mirror)) ? { actions: [newProject(workspace.slug)] } : {}) };
    if (tab === 'journal') {
      const journal = journalModel(await journalView(ctx, workspace, c.req.query(), realUserId(p)));
      return sendPage(ctx, c, { ...partBase, node: 'part:journal', crumbs: partCrumbs('Journal'), view: { kind: 'journal', head, ...journal } });
    }
    if (tab === 'analytics') {
      const v = kinds.length ? await analyticsView(ctx, p, workspace.slug, c.req.query('p')) : undefined;
      const found = v ? kinds.find((k) => k.prefix === c.req.query('kind')) : undefined;
      const kind = found ? { prefix: found.prefix, name: found.name } : undefined;
      const work = v ? workHeadModel({ ...(kind ? { kind } : {}), spaceName: head.name, words: `How work flows, week of ${dayText(v.answer.lens.week)}`, tabs: workTabList(workspace, kind, viewsOf(kind), 'analytics') }) : undefined;
      const analytics = v ? analyticsModel(v, analyticsHref({ zoom: workspace.slug, base: `/w/${encodeURIComponent(workspace.slug)}?tab=analytics` })) : undefined;
      const crumbs = kind ? [...spaceCrumbs, ...workCrumbs(workspace, kind, 'Analytics')] : partCrumbs('Analytics');
      return sendPage(ctx, c, { ...partBase, node: kind ? `work:${kind.prefix}` : 'part:analytics', crumbs, view: { kind: 'analytics', head, ...(work ? { work } : {}), ...(analytics ? { analytics } : {}) } });
    }
    const work = await workTabModel(ctx, p, kinds, c.req.query(), workspace);
    const csrf = c.get('csrf');
    return c.html(workspaceHtml({
      source,
      nonce: c.get('nonce'),
      ...(csrf ? { csrf } : {}),
      user: await frameUser(p),
      workspace,
      workspaces,
      documents: await allDocuments(),
      visiting,
      agents,
      work,
      ...(scope ? { scope } : {}),
      ...(program ? { program } : {}),
    }));
  });

  // A permanent link opens the thing wherever it is now (VAN-3045).
  app.get('/x/:id', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const card = await describe(ctx, p, `x/${c.req.param('id')}`);
    return c.redirect(card.url.slice(ctx.config.PUBLIC_URL.length) || '/', 302);
  });

  app.get('/w/:workspace/decisions/:ref', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const ref = c.req.param('ref');
    const { row, workspace: wsSlug } = await requireDecision(ctx, p, ref, 'viewer');
    // A record is read from the workspace that holds its registry; an old or hand-made link is sent there.
    if (wsSlug !== c.req.param('workspace') || ref !== refOf(row)) return c.redirect(recordUrl(wsSlug, refOf(row)));
    // Its owner may read it from a workspace they cannot open (VAN-3073); the page then frames it as that workspace, to read.
    const workspace = await requireWorkspace(ctx.db, p, wsSlug, 'viewer').catch(async (err: unknown) => {
      const ws = err instanceof HttpError && (err.status === 404 || err.status === 403) ? await workspaceBySlug(ctx.db, p.orgId, wsSlug) : undefined;
      if (!ws) throw err;
      return { ...ws, role: 'viewer' as const, granted: 'viewer' as const, mirror_live: false };
    });
    const [d] = await present(ctx, p, [row]);
    // A person it waits on rules; an admin who is not may rule for them, on the record (VAN-3073).
    const ruling = (await mayRule(ctx.dbRead, p, row)) || (p.admin && !isAgent(p) && waits(row) ? ('admin' as const) : false);
    const links = await linksFor(ctx, p, keysOf(...recordMarkdown(d!)), row.registry_id, row.workspace_id);
    const comments = await listComments(ctx.dbRead, onRecord(row.id));
    const around = {
      revisions: await revisionsOf(ctx.dbRead, row.id),
      items: await itemsOfRecord(ctx, p, row.id),
      comments,
      labels: await userLabels(ctx.dbRead, comments.flatMap((x) => [x.author_user_id, ...mentionTokens(x.text)])),
      api: `/api/v1/decisions/${encodeURIComponent(refOf(row))}/comments`,
      shaken: await shakenByRuling(ctx, p, { id: row.id, ref: refOf(row), status: row.status, revision: !!row.revision }),
    };
    const workspaces = await memberWorkspaces(ctx.db, p);
    const documents = await homeDocuments(ctx.dbRead, workspaces, p);
    const { spaces, shared, starred } = frameWorkspaces(workspaces, documents, p.userId);
    const csrf = c.get('csrf');
    const user = await frameUser(p);
    const body = decisionBody(d!, workspace, links, await decisionCitations(ctx, p, refOf(row)), ruling, around);
    // A peek asks for the record alone.
    if (c.req.query('pane')) return c.html(`<div class="pane">${body}</div>`);
    // J and K step through the records in the order the space's list draws them.
    const steps = recordSteps(await recordListOrder(ctx, p, workspace.slug, row.prefix), d!.ref);
    const stepActs: PageAction[] = steps ? [...(steps.prev ? [{ label: 'Previous record (K)', icon: 'left' as const, href: steps.prev }] : []), ...(steps.next ? [{ label: 'Next record (J)', icon: 'right' as const, href: steps.next }] : [])] : [];
    return c.html(appPage({ title: `${d!.ref} ${d!.title}`, actions: stepActs, nonce: c.get('nonce'), ...(csrf ? { csrf } : {}), user, workspaces: spaces, sharedCount: shared, starredCount: starred, place: { kind: 'workspace', slug: workspace.slug }, node: `records:${row.prefix}`, agents, body: `${steps ? stepsMark(steps) : ''}${body}`, crumbs: [{ label: spaceName(workspace, p.userId), href: `/w/${encodeURIComponent(workspace.slug)}` }, { label: `${row.prefix} records`, href: recordsHref(workspace.slug, { registry: row.prefix }) }, { label: d!.ref }] }, `${ruling ? RULE_SCRIPT : ''}${COMMENT_SCRIPT}${steps ? STEP_SCRIPT : ''}`));
  });

  app.route('/admin', adminRoutes(ctx, frameUser, agents));
  app.route('/', space.routes);
  app.route('/', settingsRoutes(ctx, frameUser, agents));
  app.route('/', workRoutes(ctx, frameUser, agents));
  app.route('/', floorRoutes(ctx, frameUser, agents));
  app.route('/', flowRoutes(ctx, frameUser, agents));
  app.route('/', conflictRoutes(ctx, frameUser, agents));
  app.route('/', governanceRoutes(ctx, frameUser, agents));
  app.route('/', homesRoutes(ctx, frameUser, agents));
  app.route('/', deskRoutes());

  app.get('/import/:workspace', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const workspace = await requireWorkspace(ctx.db, p, c.req.param('workspace'), 'author');
    const workspaces = await memberWorkspaces(ctx.db, p);
    const csrf = c.get('csrf');
    return c.html(importHtml({
      nonce: c.get('nonce'),
      ...(csrf ? { csrf } : {}),
      user: await frameUser(p),
      workspace,
      workspaces,
      documents: await homeDocuments(ctx.dbRead, workspaces, p),
      agents,
    }));
  });

  // A new diagram: the reader's own space unless ?in= names another they edit.
  app.get('/new', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const workspaces = await memberWorkspaces(ctx.db, p);
    const asked = c.req.query('in');
    const editable = workspaces.filter((w) => w.role === 'author');
    // The workspace the reader names, also one an admin reaches from the admin console; else their own space.
    const named = asked ? await requireWorkspace(ctx.db, p, asked, 'viewer').catch(() => undefined) : undefined;
    const workspace = (named?.role === 'author' ? named : undefined) ?? editable.find((w) => w.kind === 'personal' && w.owner_user_id === p.userId) ?? editable[0];
    if (!workspace) throw new HttpError(403, 'you cannot edit any workspace on this hub');
    const csrf = c.get('csrf');
    return c.html(newDiagramHtml({
      nonce: c.get('nonce'),
      ...(csrf ? { csrf } : {}),
      user: await frameUser(p),
      workspace,
      workspaces,
      documents: await homeDocuments(ctx.dbRead, workspaces, p),
      starter: starter(c.req.query('from')),
      agents,
      describe: ctx.ai ? { models: await ctx.ai.models(), defaultModel: ctx.ai.defaultModel, allowance: await allowance(ctx.db, ctx.config, p.orgId, p.userId) } : undefined,
    }));
  });

  // An example's card picture, drawn once per process. Signed in readers only, like the pages that show it.
  app.get('/starters/:file', (c) => {
    if (!c.get('principal')) throw unauthorized();
    const svg = starterPicture(c.req.param('file').replace(/\.svg$/, ''));
    if (!svg) throw notFound('starter');
    return c.body(svg, 200, { 'content-type': 'image/svg+xml', 'cache-control': 'private, max-age=3600' });
  });

  // The picture a card shows: the first view of the head version. Same access as the viewer.
  app.get('/w/:workspace/:doc/thumb.svg', async (c) => {
    const { document } = await resolveFile(ctx, c, `${c.req.param('workspace')}/${c.req.param('doc')}`, guestLimiter, { recordGuestOpen: false });
    const head = await headVersion(ctx.db, document);
    const svg = head ? await cardPicture(ctx, document, await thumbnailArtifacts(ctx.db, head.hash)) : undefined;
    if (svg === undefined) throw notFound('thumbnail');
    return c.body(typeof svg === 'string' ? svg : new Uint8Array(svg), 200, { 'content-type': 'image/svg+xml', 'cache-control': 'private, max-age=60' });
  });

  // Public: the sign in, passcode and guest pages load these before anyone is known.
  const ASSET_CACHE = 'public, max-age=86400';
  app.get('/assets/fonts/:file', (c) => {
    const bytes = fontAsset(c.req.param('file'));
    if (!bytes) throw notFound('font');
    return c.body(new Uint8Array(bytes), 200, { 'content-type': 'font/woff2', 'cache-control': ASSET_CACHE });
  });
  app.get('/assets/brand/:file', (c) => {
    const bytes = brandAsset(c.req.param('file'));
    if (!bytes) throw notFound('brand file');
    return c.body(new Uint8Array(bytes), 200, { 'content-type': 'image/svg+xml', 'cache-control': ASSET_CACHE });
  });

  app.get('/api', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const workspaces = await memberWorkspaces(ctx.db, p);
    const csrf = c.get('csrf');
    return c.html(apiHtml({
      nonce: c.get('nonce'),
      ...(csrf ? { csrf } : {}),
      user: await frameUser(p),
      workspaces,
      documents: await homeDocuments(ctx.dbRead, workspaces, p),
      agents,
      publicUrl: ctx.config.PUBLIC_URL,
      version: API_VERSION,
      routes: apiReference,
    }));
  });

  app.get('/kit', (c) => {
    if (!c.get('principal')) throw unauthorized();
    return c.html(kitHtml(c.get('nonce')));
  });

  app.get('/viewer.js', (c) => c.body(viewerScript(), 200, { 'content-type': 'text/javascript', 'cache-control': 'public, max-age=3600' }));
  app.get('/engine.js', (c) => c.body(engineScript(), 200, { 'content-type': 'text/javascript', 'cache-control': 'public, max-age=3600' }));
  app.get('/editor.js', (c) => c.body(editorScript(), 200, { 'content-type': 'text/javascript', 'cache-control': 'public, max-age=3600' }));
  app.get('/roadmap.js', (c) => c.body(roadmapScript(), 200, { 'content-type': 'text/javascript', 'cache-control': 'public, max-age=3600' }));

  app.route('/', docRoutes(ctx, frameUser, agents, viewing, guestLimiter));

  const bundle = async (c: Context<HubEnv>, file: string | undefined): Promise<Response> => {
    const resolved = await resolveFile(ctx, c, file, guestLimiter, { recordGuestOpen: Boolean(file?.startsWith('g/')) });
    return bundleResponse(ctx, c, resolved, { csrf: c.get('csrf') });
  };
  const entry = async (c: Context<HubEnv>, file: string | undefined): Promise<Response> => viewEntryResponse(ctx, c, await resolveFile(ctx, c, file, entryLimiter, { recordGuestOpen: false }));
  const kit = async (c: Context<HubEnv>, file: string | undefined): Promise<Response> => viewKitResponse(ctx, c, await resolveFile(ctx, c, file, guestLimiter, { recordGuestOpen: false }));
  app.get('/api/bundle/kit', (c) => kit(c, c.req.query('file')));
  app.get('/w/:workspace/:doc/api/bundle/kit', (c) => kit(c, `${c.req.param('workspace')}/${c.req.param('doc')}`));
  const file = async (c: Context<HubEnv>, f: string | undefined): Promise<Response> => fileResponse(ctx, c, await resolveFile(ctx, c, f, entryLimiter, { recordGuestOpen: false }), c.req.param('hash') ?? '');
  app.get('/api/bundle/file/:hash', (c) => file(c, c.req.query('file')));
  app.get('/w/:workspace/:doc/api/bundle/file/:hash', (c) => file(c, `${c.req.param('workspace')}/${c.req.param('doc')}`));
  app.get('/api/bundle/view', (c) => entry(c, c.req.query('file')));
  app.get('/w/:workspace/:doc/api/bundle/view', (c) => entry(c, `${c.req.param('workspace')}/${c.req.param('doc')}`));
  // Voice walkthroughs a reader of this bundle may play, guests included.
  app.get('/api/bundle/recordings', async (c) => readerRecordings(ctx, c, await resolveFile(ctx, c, c.req.query('file'), guestLimiter, { recordGuestOpen: false })));
  app.get('/api/bundle/recordings/audio', async (c) => readerAudio(ctx, c, await resolveFile(ctx, c, c.req.query('file'), entryLimiter, { recordGuestOpen: false })));
  app.get('/api/bundle', (c) => bundle(c, c.req.query('file')));
  app.get('/w/:workspace/:doc/api/bundle', (c) => bundle(c, `${c.req.param('workspace')}/${c.req.param('doc')}`));

  app.get('/embed/:workspace/:doc/:view', async (c) => {
    const resolved = await resolveFile(ctx, c, `${c.req.param('workspace')}/${c.req.param('doc')}`, guestLimiter, { recordGuestOpen: false });
    if (resolved.onlyView !== undefined && resolved.onlyView !== c.req.param('view')) throw notFound('view');
    const stored = await headBundle(ctx, resolved, { onlyView: c.req.param('view'), reader: c.get('principal') });
    if (!stored) throw notFound('view (not rendered yet?)');
    const data = JSON.parse(stored.json) as Record<string, unknown>;
    if (!(data['views'] as unknown[]).length) throw notFound('view');
    const theme = c.req.query('theme');
    const html = embedHtml({ ...data, ...(theme === 'dark' || theme === 'light' ? { theme } : {}) }, c.get('nonce'));
    return c.html(html, 200, { 'content-security-policy': csp(c.get('nonce'), { embedIn: ctx.config.EMBED_ORIGINS }) });
  });

  app.get('/g/:token', async (c) => {
    const token = c.req.param('token');
    const guest = await resolveGuestLink(ctx.db, ctx.config, token);
    if (!guest) return c.html(messageHtml('Link unavailable', 'This guest link is unknown, expired, or revoked.', c.get('nonce')), 404);
    if (guest.passcode_hash) {
      const unlocked = await open(ctx.config.SESSION_SECRET, readCookie(c.req.header('cookie'), GUEST_COOKIE) ?? '');
      if (unlocked !== guest.id) return c.html(passcodeHtml(`/g/${token}`, c.get('nonce'), false));
    }
    return c.html(viewerHtml(`g/${token}`, 'Shared diagram', c.get('nonce')));
  });

  app.post('/g/:token', async (c) => {
    const token = c.req.param('token');
    const guest = await resolveGuestLink(ctx.db, ctx.config, token);
    if (!guest) throw notFound('guest link');
    const form = await c.req.parseBody();
    const passcode = typeof form['passcode'] === 'string' ? form['passcode'] : undefined;
    if (!(await checkPasscode(guest, passcode))) {
      ctx.log.warn('guest.passcode.wrong', { guestLinkId: guest.id });
      return c.html(passcodeHtml(`/g/${token}`, c.get('nonce'), true), 403);
    }
    const cookie = cookieHeader(GUEST_COOKIE, await seal(ctx.config.SESSION_SECRET, guest.id), { maxAge: 3600, secure });
    ctx.log.info('guest.passcode.ok', { guestLinkId: guest.id });
    return new Response(null, { status: 303, headers: { location: `/g/${token}`, 'set-cookie': cookie } });
  });

  return app;
}
