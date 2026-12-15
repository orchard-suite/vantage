/**
 * Browser routes: the shell, the admin page, the API page, the viewer per document with its bundle
 * (the event stream and presence are live-routes.ts), the embed route, guest link entry, the kit page, and
 * the font and brand files the pages load.
 */
import { hubRoutes } from './hub-routes.ts';
import { describe } from '../identity/describe.ts';
import { analyticsHref, analyticsModel, analyticsView } from './analytics-page.ts';
import { workCrumbs, workHeadModel, workTabList, viewsOf } from './work-head.ts';
import { dayText } from '../day.ts';
import { workspaceScope } from '../scopes/outline.ts';
import { Hono, type Context } from 'hono';
import { brandAsset, editorScript, engineScript, fontAsset, roadmapScript, viewerScript } from '@vantage/render';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import { memberWorkspaces, requireWorkspace, workspaceBySlug, type AccessibleWorkspace } from '../authz.ts';
import { mirrorView } from '../workspace-mirror.ts';
import type { Principal } from '../auth/principal.ts';
import { adminRoutes } from './admin-routes.ts';
import { SETTINGS_TABS, settingsRoutes } from './settings-routes.ts';
import { readPrefs } from '../prefs/repo.ts';
import { firstRun } from './first-run.ts';
import { headVersion } from '../documents/repo.ts';
import { embedHtml, messageHtml, passcodeHtml, viewerHtml } from './html.ts';
import { readerIdentity, homeDocuments, thumbnailArtifacts } from './home-data.ts';
import { present, recordUrl, requireDecision } from '../decisions/read.ts';
import { refOf, revisionsOf } from '../decisions/repo.ts';
import { itemsOfRecord } from '../decisions/items.ts';
import { listComments, mentionTokens, onRecord } from '../comments.ts';
import { shakenByRuling } from '../tracking/shaken.ts';
import { mayRule, waits } from '../decisions/rule.ts';
import { isAgent, realUserId } from '../auth/principal.ts';
import { keysOf, recordMarkdown } from './decisions-page.ts';
import { recordView } from './record-view.ts';
import { linksFor } from '../text/links.ts';
import { decisionCitations } from '../decisions/backlinks.ts';
import type { Viewing } from './view-as-banner.ts';
import { viewablePeople } from '../auth/view-as.ts';
import { isMine, spaceName } from './library.ts';
import { workView } from './work-page.ts';
import { VIEW_TEXT } from './list/display.ts';
import { importView } from './import-page.ts';
import { newView } from './new-page.ts';
import { allowance } from '../revise/limits.ts';
import { startExamples, starter, starterPicture } from './starters.ts';
import { libraryRoutes } from './library-routes.ts';
import { docRoutes } from './doc-page.ts';
import { kindAmong, kindsIn } from '../tracking/kinds.ts';
import { isRequest } from '../tracking/risk.ts';
import { declinesByLine } from '../tracking/align.ts';
import { workRoutes } from './work-routes.ts';
import { workTabModel } from './work-model.ts';
import { floorRoutes } from './floor-routes.ts';
import { mapRoutes } from './map-page.ts';
import { flowRoutes } from './flow-routes.ts';
import { conflictRoutes } from './conflict-routes.ts';
import { fileRoutes } from './files-routes.ts';
import { governanceRoutes } from './governance-routes.ts';
import { homesRoutes } from './homes-routes.ts';
import { openWork } from '../desk/held.ts';
import { spacePages, recordsHref, recordListOrder } from './space-routes.ts';
import { spacePage } from './room-page.ts';
import { startsProjects } from './create-model.ts';
import { recordSteps } from './records-page.ts';
import { personNotifications } from '../notify/notify.ts';
import { deskCard, deskModel, inboxAsk } from './desk-routes.ts';
import { CARD_HEADER } from './app-paths.ts';
import { mineRoutes } from './mine-page.ts';
import { goalsPlaceRoutes } from './goals-place-page.ts';
import { INBOX, type DeskModel } from './desk-model.ts';
import { MINE } from './inbox-ahead.ts';
import { deskCount } from './rail-badges.ts';
import { todayModel } from './today.ts';
import { dashboardModel, openDashboard } from './dashboard.ts';
import { dashboardHref } from '../dashboards/write.ts';
import { OVERVIEW } from '../dashboards/model.ts';
import { newProject, sendPage, type PageAction } from './app-page.ts';
import { apiView } from './api-page.ts';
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
import { cardPicture } from './card-picture.ts';
import { journalModel, journalView } from './journal-page.ts';
import { spaceHead } from './space-head.ts';
import { keepsJournal } from '../journal/text.ts';
import { HUB_CRUMB } from './settings-send.ts';
import { overrides } from '../roles.ts';

export const GUEST_LIMIT = { requests: 120, windowMs: 60_000 };

export function pageRoutes(ctx: AppContext, apiReference: readonly RouteDoc[]): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const guestLimiter = createRateLimiter(GUEST_LIMIT.requests, GUEST_LIMIT.windowMs);
  // A guest's viewer reads one entry per view of a large document, so entries have a limit of their own.
  const entryLimiter = createRateLimiter(GUEST_LIMIT.requests * 10, GUEST_LIMIT.windowMs);
  const secure = ctx.config.PUBLIC_URL.startsWith('https://');
  const space = spacePages(ctx);
  /** The banner's model while an admin views as this person (VAN-2019). */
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
    // Opening the hub from outside it (a bookmark, a typed address) lands on the start page the reader picked; a link inside the hub reaches Today.
    const prefs = await readPrefs(ctx.dbRead, p.userId);
    const start = prefs['start.page'];
    if (!show && c.req.header('sec-fetch-site') === 'none') {
      const slug = start.startsWith('space:') ? start.slice(6) : undefined;
      if (slug && workspaces.some((w) => w.slug === slug)) return c.redirect(`/w/${encodeURIComponent(slug)}`);
      if (start === 'inbox') return c.redirect(INBOX);
      if (start === 'mine') return c.redirect(MINE);
    }
    // Mentions are the Inbox's now, and an old Desk address names a row or a tab of it.
    if (show === 'mentions') return c.redirect('/inbox?tab=mentioned', 301);
    if (c.req.query('open') || c.req.query('tab') || c.req.query('part')) return c.redirect(`${INBOX}?${new URL(c.req.url).searchParams}`, 301);
    const today = await todayModel(ctx, p, { workspaces, documents, widgets: prefs['today.widgets'], hiddenTabs: prefs['dashboards.hidden'] });
    if (today) return sendPage(ctx, c, { title: 'Today', place: { kind: 'home' }, crumbs: [{ label: 'Today' }], actions: [newProject()], view: { kind: 'today', ...today } }, { asks: today.counts.asks, upkeep: today.counts.upkeep });
    // A first run, with nothing on the Desk and nowhere to work yet, meets the Welcome instead (first-run.ts).
    const holds = { mine: await openWork(ctx, p), told: await personNotifications(ctx, p.userId, 20), mentions: await listMentions(ctx, p) };
    const own = workspaces.find((w) => isMine(w, p.userId));
    if (firstRun(workspaces, documents, holds, prefs['welcome.seen'])) return sendPage(ctx, c, { title: 'Welcome', place: { kind: 'home' }, crumbs: [{ label: 'Welcome' }], view: { kind: 'welcome', ...(own ? { own: own.slug } : {}) } });
    ctx.log.debug('shell.render', { userId: p.userId, workspaces: workspaces.length, documents: documents.length, place: 'home' });
    const writable = workspaces.filter((w) => w.role === 'author');
    const first = writable.find((w) => isMine(w, p.userId)) ?? writable[0];
    return sendPage(ctx, c, { title: 'Vantage', place: { kind: 'home' }, actions: [newProject()], view: { kind: 'start', ...(first ? { own: first.slug } : {}), examples: first ? startExamples() : [] } });
  });

  // A person's own dashboard is a tab beside Today (VAN-5058, VAN-5059 point 5); a space's opens on the space's page (point 12).
  app.get('/dashboard/:ws/:slug', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const o = await openDashboard(ctx, p, c.req.param('ws'), c.req.param('slug'));
    if (o.ws.kind !== 'personal' || o.row.slug === OVERVIEW) return c.redirect(dashboardHref(o.ws, o.row.slug), 301);
    const [workspaces, prefs] = await Promise.all([memberWorkspaces(ctx.db, p), readPrefs(ctx.dbRead, p.userId)]);
    const m = await dashboardModel(ctx, p, workspaces, prefs['dashboards.hidden'], o);
    return sendPage(ctx, c, { title: m.board.name, place: { kind: 'home' }, crumbs: [{ label: 'Today', href: '/' }, { label: m.board.name }], actions: [newProject()], view: { kind: 'dashboard', ...m } });
  });

  /** The Inbox page: what asks the reader for something, with its count in the title and the badge. */
  const sendInbox = (c: Context<HubEnv>, desk: DeskModel): Promise<Response> | Response =>
    sendPage(ctx, c, { title: desk.desk.counts.all ? `Inbox (${desk.desk.counts.all})` : 'Inbox', place: { kind: 'inbox' }, crumbs: [{ label: 'Inbox' }], actions: [newProject()], view: { kind: 'desk', ...desk } }, deskCount(desk.desk.counts));

  app.get(INBOX, async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const workspaces = await memberWorkspaces(ctx.db, p);
    // A move from row to row reads only the card it opens (VANW-1179).
    if (c.req.header(CARD_HEADER)) return c.json(await deskCard(ctx, p, inboxAsk(c, workspaces, [], 'inbox')));
    const documents = await homeDocuments(ctx.dbRead, workspaces, p);
    const prefs = await readPrefs(ctx.dbRead, p.userId);
    const desk = await deskModel(ctx, p, inboxAsk(c, workspaces, documents, prefs['inbox.view']));
    // A first run with nothing yet lands on the home page, which greets it.
    return desk ? sendInbox(c, desk) : c.redirect('/');
  });

  /** A space's page, open on one of its dashboards: its Overview, or another it owns (VAN-5059 point 12). */
  const sendSpace = async (c: Context<HubEnv>, p: Principal, workspace: AccessibleWorkspace, workspaces: readonly AccessibleWorkspace[], slug: string): Promise<Response> => {
    const visiting = !workspaces.some((w) => w.id === workspace.id);
    // Only a dashboard other than the Overview reaches a member's home, so only it reads what they keep off it.
    const hidden = slug === OVERVIEW ? [] : (await readPrefs(ctx.dbRead, p.userId))['dashboards.hidden'];
    const page = await spacePage(ctx, p, workspace, workspaces, slug, hidden);
    const h = page.view.head;
    const home = `/w/${encodeURIComponent(workspace.slug)}`;
    const board = page.empty || slug === OVERVIEW ? undefined : page.view.board.name;
    const crumbs = [...(visiting ? [HUB_CRUMB] : []), ...(h.home ? [{ label: h.home.name, href: `/w/${encodeURIComponent(h.home.slug)}` }] : []), ...(board ? [{ label: h.name, href: home }, { label: board }] : [{ label: h.name }])];
    const base = { title: board ? `${board}, ${h.name}` : h.name, place: visiting ? ({ kind: 'admin' } as const) : ({ kind: 'workspace', slug: workspace.slug } as const), node: 'room' as const, crumbs };
    if (page.empty) return sendPage(ctx, c, { ...base, view: { kind: 'space-empty', ...page.view } });
    const projects = startsProjects(workspace, visiting, Boolean(h.mirror));
    return sendPage(ctx, c, { ...base, ...(projects ? { actions: [newProject(workspace.slug)] } : {}), view: { kind: 'room', ...page.view } });
  };

  app.get('/w/:workspace/dashboards/:slug', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const workspace = await requireWorkspace(ctx.db, p, c.req.param('workspace'), 'viewer');
    // A person's own dashboard sits beside Today, and a space's Overview is the space's own address.
    if (workspace.kind === 'personal' && c.req.param('slug') !== OVERVIEW) return c.redirect(dashboardHref(workspace, c.req.param('slug')), 301);
    if (c.req.param('slug') === OVERVIEW) return c.redirect(dashboardHref(workspace, OVERVIEW), 301);
    return sendSpace(c, p, workspace, await memberWorkspaces(ctx.db, p), c.req.param('slug'));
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
    const asked = c.req.query('tab');
    // The Runs tab became the Floor, narrowed to this space (VAN-5017).
    if (asked === 'runs') return c.redirect(`/floor?space=${encodeURIComponent(workspace.slug)}`, 301);
    const tab: 'journal' | 'work' | 'analytics' | undefined = asked === 'journal' && keepsJournal(workspace) ? 'journal' : asked === 'work' || asked === 'analytics' ? asked : undefined;
    // The records moved to a page of their own; an old link keeps its filters.
    if (asked === 'decisions') return c.redirect(recordsHref(workspace.slug, { registry: c.req.query('registry'), category: c.req.query('category'), status: c.req.query('status'), q: c.req.query('q') }));
    // A space opens on its Overview (VAN-5017, VAN-5044); an unknown part does too.
    if (!tab && asked) return c.redirect(`/w/${encodeURIComponent(workspace.slug)}`);
    if (!tab) return sendSpace(c, p, workspace, workspaces, OVERVIEW);
    const kinds = await kindsIn(ctx.db, p.orgId, [workspace.id]);
    const [scope, program, source] = await Promise.all([workspaceScope(ctx, p.orgId, workspace.scope), workspaceScope(ctx, p.orgId, workspace.program), mirrorView(ctx, workspace)]);
    const head = spaceHead({ ws: workspace, userId: p.userId, visiting, source, ...(scope ? { scope } : {}), ...(program ? { program } : {}), workspaces });
    const spaceCrumbs = [...(visiting ? [HUB_CRUMB] : []), { label: head.name, href: `/w/${encodeURIComponent(workspace.slug)}` }];
    const partCrumbs = (label: string) => [...spaceCrumbs, { label }];
    const partBase = { title: head.name, place: visiting ? ({ kind: 'admin' } as const) : ({ kind: 'workspace', slug: workspace.slug } as const), ...(startsProjects(workspace, visiting, Boolean(source.mirror)) ? { actions: [newProject(workspace.slug)] } : {}) };
    if (tab === 'journal') {
      const journal = journalModel(await journalView(ctx, workspace, c.req.query(), realUserId(p)));
      return sendPage(ctx, c, { ...partBase, node: 'part:journal', crumbs: partCrumbs('Journal'), view: { kind: 'journal', head, ...journal } });
    }
    if (tab === 'analytics') {
      const v = kinds.length ? await analyticsView(ctx, p, workspace.slug, c.req.query('p')) : undefined;
      const found = v && c.req.query('kind') ? await kindAmong(ctx.dbRead, p.orgId, kinds, c.req.query('kind')!, workspace.slug) : undefined;
      const kind = found ? { address: found.address, name: found.name } : undefined;
      const work = v ? workHeadModel({ ...(kind ? { kind } : {}), spaceName: head.name, words: `How work flows, week of ${dayText(v.answer.lens.week)}`, tabs: workTabList(workspace, kind, viewsOf(found), 'analytics') }) : undefined;
      const analytics = v ? analyticsModel(v, analyticsHref({ zoom: workspace.slug, base: `/w/${encodeURIComponent(workspace.slug)}?tab=analytics` })) : undefined;
      const crumbs = kind ? [...spaceCrumbs, ...workCrumbs(workspace, kind, 'Analytics')] : partCrumbs('Analytics');
      return sendPage(ctx, c, { ...partBase, node: kind ? `work:${kind.address}` : 'part:analytics', crumbs, view: { kind: 'analytics', head, ...(work ? { work } : {}), ...(analytics ? { analytics } : {}) } });
    }
    const tab0 = await workTabModel(ctx, p, kinds, c.req.query(), workspace);
    // A request kind's owner sees which lines its declines quote (VAN-3149).
    const declines = tab0.current && isRequest(tab0.current.definition) && workspace.role === 'author' ? await declinesByLine(ctx.dbRead, [workspace.id], tab0.current.id) : [];
    const work = declines.length ? { ...tab0, declines } : tab0;
    const kind = work.current;
    const here = work.all?.lineup ? 'Lineup' : work.display ? VIEW_TEXT[work.display.view] : 'Work';
    return sendPage(ctx, c, { ...partBase, node: kind ? `work:${kind.address}` : 'work', crumbs: [...spaceCrumbs, ...workCrumbs(workspace, kind && { address: kind.address, name: kind.name }, here)], view: { kind: 'work', head, work: workView(workspace, work) } });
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
    const ruling = (await mayRule(ctx.dbRead, p, row)) || (overrides(p) && !isAgent(p) && waits(row) ? ('admin' as const) : false);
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
    // J and K step through the records in the order the space's list draws them.
    const steps = recordSteps(await recordListOrder(ctx, p, workspace.slug, row.prefix), d!.ref);
    const view = recordView(d!, workspace, links, await decisionCitations(ctx, p, refOf(row)), ruling, around, steps);
    const stepActs: PageAction[] = steps ? [...(steps.prev ? [{ label: 'Previous record (K)', icon: 'left' as const, href: steps.prev }] : []), ...(steps.next ? [{ label: 'Next record (J)', icon: 'right' as const, href: steps.next }] : [])] : [];
    return sendPage(ctx, c, { title: `${d!.ref} ${d!.title}`, actions: stepActs, place: { kind: 'workspace', slug: workspace.slug }, node: `records:${row.prefix}`, crumbs: [{ label: spaceName(workspace, p.userId), href: `/w/${encodeURIComponent(workspace.slug)}` }, { label: `${row.prefix} records`, href: recordsHref(workspace.slug, { registry: row.prefix }) }, { label: d!.ref }], view: { kind: 'record', ...view } });
  });

  app.route('/', hubRoutes(ctx));
  app.route('/admin', adminRoutes(ctx));
  app.route('/', space.routes);
  app.route('/', settingsRoutes(ctx));
  app.route('/', workRoutes(ctx));
  app.route('/', floorRoutes(ctx));
  app.route('/', mapRoutes(ctx));
  app.route('/', flowRoutes(ctx));
  app.route('/', conflictRoutes(ctx));
  app.route('/', fileRoutes(ctx));
  app.route('/', governanceRoutes(ctx));
  app.route('/', homesRoutes(ctx));
  app.route('/', mineRoutes(ctx));
  app.route('/', goalsPlaceRoutes(ctx));

  app.get('/import/:workspace', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const ws = await requireWorkspace(ctx.db, p, c.req.param('workspace'), 'author');
    const view = importView(ws, p.userId);
    return sendPage(ctx, c, { title: `Import into ${view.name}`, place: { kind: 'workspace', slug: ws.slug }, node: 'docs', crumbs: [{ label: view.name, href: `/w/${encodeURIComponent(ws.slug)}` }, { label: 'Import' }], view: { kind: 'import', ...view } });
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
    if (!workspace) throw new HttpError(403, 'you cannot edit any space on this hub');
    const view = newView({
      userId: p.userId,
      workspace,
      workspaces,
      starter: starter(c.req.query('from')),
      describe: ctx.ai ? { models: await ctx.ai.models(), defaultModel: ctx.ai.defaultModel, allowance: await allowance(ctx.db, ctx.config, p.orgId, p.userId) } : undefined,
    });
    return sendPage(ctx, c, { title: 'New diagram', place: { kind: 'other' }, view: { kind: 'new', ...view } });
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

  app.get('/api', (c) => {
    if (!c.get('principal')) throw unauthorized();
    return sendPage(ctx, c, { title: 'API', place: { kind: 'other' }, crumbs: [{ label: 'API' }], view: { kind: 'api', ...apiView(ctx.config.PUBLIC_URL, API_VERSION, apiReference) } });
  });

  app.get('/kit', (c) => {
    if (!c.get('principal')) throw unauthorized();
    return sendPage(ctx, c, { title: 'Interface kit', place: { kind: 'other' }, crumbs: [{ label: 'Interface kit' }], view: { kind: 'kit' } });
  });

  app.get('/viewer.js', (c) => c.body(viewerScript(), 200, { 'content-type': 'text/javascript', 'cache-control': 'public, max-age=3600' }));
  app.get('/engine.js', (c) => c.body(engineScript(), 200, { 'content-type': 'text/javascript', 'cache-control': 'public, max-age=3600' }));
  app.get('/editor.js', (c) => c.body(editorScript(), 200, { 'content-type': 'text/javascript', 'cache-control': 'public, max-age=3600' }));
  app.get('/roadmap.js', (c) => c.body(roadmapScript(), 200, { 'content-type': 'text/javascript', 'cache-control': 'public, max-age=3600' }));

  app.route('/', docRoutes(ctx, viewing, guestLimiter));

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
