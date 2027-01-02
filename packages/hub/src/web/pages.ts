/**
 * Browser routes: the shell, the admin page, the API page, the viewer per document with its bundle
 * (the event stream and presence are live-routes.ts), the embed route, guest link entry, the kit page, and
 * the font and brand files the pages load.
 */
import { namedIn, namedList } from '../identity/linked.ts';
import { hubRoutes } from './hub-routes.ts';
import { describe } from '../identity/describe.ts';
import { analyticsHref, analyticsModel, analyticsView } from './analytics-page.ts';
import { headKind, orchestrateOf, workCrumbs, workHeadModel, workTabList, viewsOf } from './work-head.ts';
import { dayText } from '../day.ts';
import { workspaceScope } from '../scopes/outline.ts';
import { Hono, type Context } from 'hono';
import { brandAsset, fontAsset } from '@vantage/render';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import { memberWorkspaces, mayWrite, requireWorkspace, workspaceBySlug, type AccessibleWorkspace } from '../authz.ts';
import { mirrorView } from '../workspace-mirror.ts';
import type { Principal } from '../auth/principal.ts';
import { adminRoutes } from './admin-routes.ts';
import { SETTINGS_TABS, settingsRoutes } from './settings-routes.ts';
import { spaceActivityHref } from './space-words.ts';
import { yourSproutPages } from './your-sprout-routes.ts';
import { readLayered, readPrefs } from '../prefs/repo.ts';
import { startsAtDesk } from '../service-desk/roster.ts';
import { worked } from '../service-desk/queue.ts';
import { headVersion } from '../documents/repo.ts';
import { embedHtml, messageHtml, passcodeHtml, viewerHtml } from './html.ts';
import { readerIdentity, thumbnailArtifacts } from './home-data.ts';
import { present, recordUrl, requireDecision, listRegistries } from '../decisions/read.ts';
import { refOf, revisionsOf } from '../decisions/repo.ts';
import { itemsOfRecord } from '../decisions/items.ts';
import { listComments, onRecord } from '../comments.ts';
import { commentNotesModel, commentTalk } from './comment-notes.ts';
import { lastVisit } from './recent.ts';
import { shakenByRuling } from '../tracking/shaken.ts';
import { workOfRevision } from '../tracking/ruling-work.ts';
import { mayRule, waits } from '../decisions/rule.ts';
import { isAgent } from '../auth/principal.ts';
import { keysOf, recordMarkdown } from './decisions-page.ts';
import { recordView } from './record-view.ts';
import { linksFor } from '../text/links.ts';
import type { Viewing } from './view-as-banner.ts';
import { viewablePeople } from '../auth/view-as.ts';
import { isMine, spaceName } from './library.ts';
import { workView } from './work-page.ts';
import { importView } from './import-page.ts';
import { newView } from './new-page.ts';
import { allowance } from '../revise/limits.ts';
import { starter } from './starters.ts';
import { libraryRoutes } from './library-routes.ts';
import { docRoutes } from './doc-page.ts';
import { guideRoutes } from './guide-routes.ts';
import { profileRoutes } from './profile-page.ts';
import { DESK_PAGE, serviceDeskRoutes } from './service-desk-page.ts';
import { playbookRoutes } from './playbook-page.ts';
import { deskCustomersRoutes } from './desk-customers-page.ts';
import { deskNumbersRoutes } from './desk-numbers-page.ts';
import { deskTeamRoutes } from './desk-team-page.ts';
import { stakeholderRoutes } from './stakeholder-page.ts';
import { thingRoutes } from './thing-page.ts';
import { kindAmong, kindNamed, kindsIn } from '../tracking/kinds.ts';
import { workRoutes } from './work-routes.ts';
import { workTabModel } from './work-model.ts';
import { movedWork, opensOnBoard, spaceWorkView } from './space-work.ts';
import { floorRoutes } from './floor-routes.ts';
import { mapRoutes } from './map-page.ts';
import { flowRoutes } from './flow-routes.ts';
import { restsOf } from './rests.ts';
import { whyRoutes } from './why-routes.ts';
import { conflictRoutes } from './conflict-routes.ts';
import { fileRoutes } from './files-routes.ts';
import { governanceRoutes } from './governance-routes.ts';
import { homesRoutes } from './homes-routes.ts';
import { openWork } from '../desk/held.ts';
import { spacePages, recordsHref } from './space-routes.ts';
import { recordListOrder } from './records-data.ts';
import { readTies, tiesCard, tiesView } from './record-ties.ts';
import { guideTab, spacePage } from './room-page.ts';
import { filterOf, filterQuery, isWhole, recordSteps } from './records-page.ts';
import { personNotifications } from '../notify/notify.ts';
import { deskCard, deskModel, inboxAsk, leftInbox } from './desk-routes.ts';
import { CARD_HEADER } from './app-paths.ts';
import { goalsPlaceRoutes } from './goals-place-page.ts';
import { INBOX, type DeskModel } from './desk-model.ts';
import { WORK_LIST } from './orchestrate-work-model.ts';
import { deskCount } from './rail-badges.ts';
import { todayModel } from './today.ts';
import { dashboardModel, openDashboard } from './dashboard.ts';
import { dashboardHref } from '../dashboards/write.ts';
import { OVERVIEW } from '../dashboards/model.ts';
import { sendPage, type PageAction } from './app-page.ts';
import { apiView } from './api-page.ts';
import { API_VERSION } from '../api/index.ts';
import type { RouteDoc } from '../api/openapi.ts';
import { csp } from './middleware.ts';
import { GUEST_COOKIE, resolveFile } from './resolve.ts';
import { readerAudio, readerRecordings } from '../api/recordings.ts';
import { bundleResponse, fileResponse, headBundle, viewEntryResponse, viewKitResponse } from './bundle-serve.ts';
import { createRateLimiter } from '../ratelimit.ts';
import { HttpError, notFound, unauthorized } from '../http.ts';
import { checkPasscode, closeGuessed, PASSCODE_TRIES, resolveGuestLink } from '../guest.ts';
import { guess, waitWords } from '../guard/guesses.ts';
import { addressKey } from '../guard/address.ts';
import { cookieHeader, readCookie } from '../auth/session.ts';
import { open, seal } from '../crypto.ts';
import { cardPicture } from './card-picture.ts';
import { journalPage } from './journal-page.ts';
import { spaceHead } from './space-head.ts';
import { keepsJournal } from '../journal/text.ts';
import { ADMIN_CRUMB } from './settings-send.ts';
import { overrides } from '../roles.ts';
import { buildersHref } from '../floor/words.ts';
import { people, whoNamed } from '../shared/facts.ts';
import { askedBy } from '../tracking/asked.ts';
/** The looks that were Work's Plan, as a link named them: Orchestrate's now (VAN-3180). */
const PLAN_LOOK: ReadonlySet<string> = new Set(['initiatives', 'schedule', 'builders', 'timeline', 'path']);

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
  app.route('/', guideRoutes(ctx));

  app.get('/', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const workspaces = await memberWorkspaces(ctx.db, p);
    // Older links narrowed the home page to one workspace; that is the workspace page now.
    const ws = c.req.query('ws');
    if (ws && workspaces.some((w) => w.slug === ws)) return c.redirect(`/w/${encodeURIComponent(ws)}`);
    const show = c.req.query('show');
    // Opening the hub from outside it (a bookmark, a typed address) lands on the start page the reader picked; a link inside the hub reaches Today.
    const { prefs, sources } = await readLayered(ctx.dbRead, p.userId);
    const start = prefs['start.page'];
    if (!show && c.req.header('sec-fetch-site') === 'none') {
      // Someone who works a service desk starts there until they, or the organization, picked another page (VAN-5108).
      if (start === 'desk' || sources['start.page'] === 'default') {
        const desks = await worked(ctx, p);
        if (start === 'desk' ? desks.length : startsAtDesk(desks)) return c.redirect(DESK_PAGE);
      }
      const slug = start.startsWith('space:') ? start.slice(6) : undefined;
      if (slug && workspaces.some((w) => w.slug === slug)) return c.redirect(`/w/${encodeURIComponent(slug)}`);
      if (start === 'inbox') return c.redirect(INBOX);
      if (start === 'orchestrate') return c.redirect('/orchestrate');
    }
    // Mentions are the Inbox's now, and an old Desk address names a row or a tab of it.
    if (show === 'mentions') return c.redirect('/inbox?tab=mentioned', 301);
    if (c.req.query('open') || c.req.query('tab') || c.req.query('part')) return c.redirect(`${INBOX}?${new URL(c.req.url).searchParams}`, 301);
    // A first visit meets Today too: what does not apply to the reader yet is left off, and what is empty says how it fills (VAN-5066).
    const today = await todayModel(ctx, p, { workspaces, widgets: prefs['today.widgets'], hiddenTabs: prefs['dashboards.hidden'], named: show === 'today' });
    if (!today) {
      const list = await askedBy(ctx, p, Number(c.req.query('page')) || 1);
      return sendPage(ctx, c, { title: 'Your requests', place: { kind: 'home' }, crumbs: [{ label: 'Your requests' }], view: { kind: 'your-requests', ...list } });
    }
    return sendPage(ctx, c, { title: 'Today', place: { kind: 'home' }, crumbs: [{ label: 'Today' }], view: { kind: 'today', ...today } }, { asks: today.counts.asks, upkeep: today.counts.upkeep });
  });

  // A person's own dashboard is a tab beside Today (VAN-5058, VAN-5059 point 5); a space's opens on the space's page (point 12), unless a bundle shares it with a reader outside the space (VAN-5079).
  app.get('/dashboard/:ws/:slug', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const o = await openDashboard(ctx, p, c.req.param('ws'), c.req.param('slug'));
    if (o.ws.through !== 'bundle' && (o.ws.kind !== 'personal' || o.row.slug === OVERVIEW)) return c.redirect(dashboardHref(o.ws, o.row.slug), 301);
    const [workspaces, prefs] = await Promise.all([memberWorkspaces(ctx.db, p), readPrefs(ctx.dbRead, p.userId)]);
    const m = await dashboardModel(ctx, p, workspaces, prefs['dashboards.hidden'], o, c.req.query());
    return sendPage(ctx, c, { title: m.board.name, place: { kind: 'home' }, crumbs: [{ label: 'Today', href: '/' }, { label: m.board.name }], view: { kind: 'dashboard', ...m } });
  });

  /** The Inbox page: what asks the reader for something, with its count in the title and the badge. */
  const sendInbox = (c: Context<HubEnv>, desk: DeskModel): Promise<Response> | Response =>
    sendPage(ctx, c, { title: desk.desk.counts.all ? `Inbox (${desk.desk.counts.all})` : 'Inbox', place: { kind: 'inbox' }, crumbs: [{ label: 'Inbox' }], view: { kind: 'desk', ...desk } }, deskCount(desk.desk.counts));

  app.get(INBOX, async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    if (leftInbox(c.req.query('tab'), c.req.query('lane'))) return c.redirect(WORK_LIST, 302);
    const workspaces = await memberWorkspaces(ctx.db, p);
    // A move from row to row reads only the card it opens (VANW-1179).
    if (c.req.header(CARD_HEADER)) return c.json(await deskCard(ctx, p, inboxAsk(c, workspaces, 'inbox')));
    const prefs = await readPrefs(ctx.dbRead, p.userId);
    const desk = await deskModel(ctx, p, inboxAsk(c, workspaces, prefs['inbox.view']));
    return sendInbox(c, desk);
  });

  /** A space's page, open on one of its dashboards: its Overview, or another it owns (VAN-5059 point 12). */
  const sendSpace = async (c: Context<HubEnv>, p: Principal, workspace: AccessibleWorkspace, workspaces: readonly AccessibleWorkspace[], slug: string): Promise<Response> => {
    const visiting = !workspaces.some((w) => w.id === workspace.id);
    // Only a dashboard other than the Overview reaches a member's home, so only it reads what they keep off it.
    const hidden = slug === OVERVIEW ? [] : (await readPrefs(ctx.dbRead, p.userId))['dashboards.hidden'];
    const page = await spacePage(ctx, p, workspace, workspaces, slug, hidden, c.req.query());
    const h = page.view.head;
    const home = `/w/${encodeURIComponent(workspace.slug)}`;
    const board = page.empty || slug === OVERVIEW ? undefined : page.view.board.name;
    const crumbs = [...(visiting ? [ADMIN_CRUMB] : []), ...(h.home ? [{ label: h.home.name, href: `/w/${encodeURIComponent(h.home.slug)}` }] : []), ...(board ? [{ label: h.name, href: home }, { label: board }] : [{ label: h.name }])];
    const base = { title: board ? `${board}, ${h.name}` : h.name, place: visiting ? ({ kind: 'admin' } as const) : ({ kind: 'workspace', slug: workspace.slug } as const), node: 'room' as const, crumbs };
    if (page.empty) return sendPage(ctx, c, { ...base, view: { kind: 'space-empty', ...page.view } });
    return sendPage(ctx, c, { ...base, view: { kind: 'room', ...page.view } });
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

  // A person's own space opens on their page (VAN-5102); its Overview is a tab there.
  app.route('/', profileRoutes(ctx));
  // A space opens for its stakeholder on its queue and its roadmap (VAN-3155).
  app.route('/', stakeholderRoutes(ctx));
  app.route('/', serviceDeskRoutes(ctx));
  app.route('/', deskCustomersRoutes(ctx));
  app.route('/', deskTeamRoutes(ctx));
  app.route('/', deskNumbersRoutes(ctx));
  app.route('/', playbookRoutes(ctx));
  app.route('/', thingRoutes(ctx));

  app.get('/w/:workspace', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const workspace = await requireWorkspace(ctx.db, p, c.req.param('workspace'), 'viewer');
    // Members, connectors, publications, and settings are the space's settings now (VAN-5017).
    const moved = SETTINGS_TABS[c.req.query('tab') ?? ''];
    if (moved) return c.redirect(`/settings/spaces/${encodeURIComponent(workspace.slug)}#${moved}`, 301);
    if (c.req.query('tab') === 'activity') return c.redirect(spaceActivityHref(workspace.slug), 301);
    const workspaces = await memberWorkspaces(ctx.db, p);
    // An admin may open a workspace nobody shared with them; it stays out of their sidebar.
    const visiting = !workspaces.some((w) => w.id === workspace.id);
    const asked = c.req.query('tab');
    // The Runs tab became the Floor, narrowed to this space (VAN-5017).
    if (asked === 'runs') return c.redirect(buildersHref(workspace.slug), 301);
    const tab: 'journal' | 'work' | 'analytics' | undefined = asked === 'journal' && keepsJournal(workspace) ? 'journal' : asked === 'work' || asked === 'analytics' ? asked : undefined;
    // How the program's guide covers its features (VAN-5098); a space with no program has none.
    const cover = asked === 'guide' ? await guideTab(ctx, p, workspace, workspaces) : undefined;
    if (cover) {
      const crumbs = [...(visiting ? [ADMIN_CRUMB] : []), { label: cover.head.name, href: `/w/${encodeURIComponent(workspace.slug)}` }, { label: 'Guide' }];
      return sendPage(ctx, c, { title: `Guide, ${cover.head.name}`, place: visiting ? { kind: 'admin' } : { kind: 'workspace', slug: workspace.slug }, node: 'room', crumbs, view: { kind: 'guide-cover', ...cover } });
    }
    // The records moved to a page of their own; an old link keeps its filters.
    if (asked === 'decisions') return c.redirect(recordsHref(workspace.slug, { registry: c.req.query('registry'), category: c.req.query('category'), status: c.req.query('status'), q: c.req.query('q') }));
    // A space opens on its Overview (VAN-5017, VAN-5044); an unknown part does too.
    if (!tab && asked && !(asked === OVERVIEW && workspace.kind === 'personal')) return c.redirect(`/w/${encodeURIComponent(workspace.slug)}`);
    if (!tab) return sendSpace(c, p, workspace, workspaces, OVERVIEW);
    const kinds = await kindsIn(ctx.db, p.orgId, [workspace.id]);
    const [scope, program, source] = await Promise.all([workspaceScope(ctx, p.orgId, workspace.scope), workspaceScope(ctx, p.orgId, workspace.program), mirrorView(ctx, workspace)]);
    const head = spaceHead({ ws: workspace, userId: p.userId, visiting, source, ...(scope ? { scope } : {}), ...(program ? { program } : {}), workspaces });
    const spaceCrumbs = [...(visiting ? [ADMIN_CRUMB] : []), { label: head.name, href: `/w/${encodeURIComponent(workspace.slug)}` }];
    const partCrumbs = (label: string) => [...spaceCrumbs, { label }];
    const partBase = { title: head.name, place: visiting ? ({ kind: 'admin' } as const) : ({ kind: 'workspace', slug: workspace.slug } as const) };
    if (tab === 'journal') {
      const journal = await journalPage(ctx, workspace, c.req.query(), p);
      return sendPage(ctx, c, { ...partBase, node: 'part:journal', crumbs: partCrumbs('Journal'), view: { kind: 'journal', head, ...journal } });
    }
    if (tab === 'analytics') {
      const v = kinds.length ? await analyticsView(ctx, p, workspace.slug, c.req.query('p')) : undefined;
      const found = v && c.req.query('kind') ? await kindAmong(ctx.dbRead, p.orgId, kinds, c.req.query('kind')!, workspace.slug) : undefined;
      const kind = found ? headKind(found) : undefined;
      const work = v ? workHeadModel({ ...(kind ? { kind } : {}), spaceName: head.name, words: `How work flows, week of ${dayText(v.answer.lens.week)}`, tabs: workTabList(workspace, kind, viewsOf(found), 'analytics') }) : undefined;
      const analytics = v ? analyticsModel(v, analyticsHref({ zoom: workspace.slug, base: `/w/${encodeURIComponent(workspace.slug)}?tab=analytics` })) : undefined;
      const crumbs = kind ? [...spaceCrumbs, ...workCrumbs(workspace, kind, 'Analytics')] : partCrumbs('Analytics');
      return sendPage(ctx, c, { ...partBase, node: kind ? `work:${kind.address}` : 'part:analytics', crumbs, view: { kind: 'analytics', head, ...(work ? { work } : {}), ...(analytics ? { analytics } : {}) } });
    }
    // A space's plan is Orchestrate's, cut to the space (VAN-3180 point 1): an old link to a plan look in Work opens it there.
    if (PLAN_LOOK.has(c.req.query('view') ?? '') || PLAN_LOOK.has(c.req.query('look') ?? '')) return c.redirect(orchestrateOf(workspace).href);
    const typed = c.req.query();
    const kindAt = typed['kind'] ? ((await kindAmong(ctx.dbRead, p.orgId, kinds, typed['kind'], workspace.slug)) ?? (await kindNamed(ctx.dbRead, p.orgId, typed['kind'], workspace.slug)))?.address : undefined;
    // An address made before the list and Orchestrate's Work tab were one opens what it named (VAN-5073).
    const older = movedWork(workspace, typed, kindAt);
    if (older) return c.redirect(older);
    // The title line names the look, so the crumbs stop at Work in every look.
    const drawn = { ...partBase, node: 'work' as const, crumbs: [...spaceCrumbs, ...workCrumbs(workspace, undefined)] };
    if (await opensOnBoard(ctx, p, workspace, typed)) return sendPage(ctx, c, { ...drawn, view: { kind: 'work', head, work: workView(workspace, await workTabModel(ctx, p, kinds, { ...typed, view: 'board' }, { ws: workspace })) } });
    return sendPage(ctx, c, { ...drawn, view: { kind: 'space-work', ...(await spaceWorkView(ctx, p, workspace, kinds, head, typed)) } });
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
    // A record is read from the workspace that holds its registry; an old or hand-made link is sent there, with the view and the search it asked for.
    if (wsSlug !== c.req.param('workspace') || ref !== refOf(row)) return c.redirect(`${recordUrl(wsSlug, refOf(row))}${new URL(c.req.url).search}`);
    // Its owner may read it from a workspace they cannot open (VAN-3073); the page then frames it as that workspace, to read.
    const workspace = await requireWorkspace(ctx.db, p, wsSlug, 'viewer').catch(async (err: unknown) => {
      const ws = err instanceof HttpError && (err.status === 404 || err.status === 403) ? await workspaceBySlug(ctx.db, p.orgId, wsSlug) : undefined;
      if (!ws) throw err;
      return { ...ws, role: 'viewer' as const, granted: 'viewer' as const, mirror_live: false };
    });
    // What needs only the record is asked side by side, in one trip.
    const [[d], ruler, canEdit, comments, since, revisions, items, everyone, shaken, rests] = await Promise.all([
      present(ctx, p, [row]),
      mayRule(ctx.dbRead, p, row),
      // Whoever may write the record takes a change a note proposes to it.
      mayWrite(ctx, p, wsSlug),
      listComments(ctx.dbRead, onRecord(row.id)),
      lastVisit(ctx, p.userId, 'record', row.id),
      revisionsOf(ctx.dbRead, row.id),
      itemsOfRecord(ctx, p, row.id),
      people(ctx.dbRead, p.orgId),
      shakenByRuling(ctx, p, { id: row.id, ref: refOf(row), status: row.status }),
      restsOf(ctx, p, { id: row.id, key: refOf(row), title: row.title }),
    ]);
    // A person it waits on rules; an admin who is not may rule for them, on the record (VAN-3073).
    const ruling = ruler || (overrides(p) && !isAgent(p) && waits(row) ? ('admin' as const) : false);
    const talk = await commentTalk(ctx, p, comments, canEdit);
    const links = await linksFor(ctx, p, [...keysOf(...recordMarkdown(d!)), ...talk.keys], row.registry_id, row.workspace_id);
    const around = {
      revisions,
      items,
      who: whoNamed(everyone),
      notes: commentNotesModel(talk, `/api/v1/decisions/${encodeURIComponent(refOf(row))}/comments`, links, { reach: 'People who follow this record hear about it. Write @ to name someone.', since, canEdit }),
      shaken,
      work: d!.status === 'accepted' && d!.revision && !d!.revision.clash ? await workOfRevision(ctx, p, { id: row.id, ref: refOf(row) }, d!.revision.touches) : undefined,
    };
    const [ties, naming] = await Promise.all([readTies(ctx, p, d!, row.registry_id), namedIn(ctx, p, p.orgId, row.id)]);
    const named = await namedList(ctx, p, naming.sources, workspace.id);
    // J and K step through the list the reader came from, as its filter draws it; a record that filter leaves out steps through the whole list.
    const filter = filterOf(c.req.query());
    const registry = (await listRegistries(ctx, p, workspace.slug)).length > 1 ? row.prefix : undefined;
    const from = isWhole(filter) ? undefined : recordSteps(await recordListOrder(ctx, p, workspace.slug, row.prefix, filter), d!.ref, { filter, href: `${recordsHref(workspace.slug)}${filterQuery(filter, registry)}` });
    const steps = from ?? recordSteps(await recordListOrder(ctx, p, workspace.slug, row.prefix, {}), d!.ref);
    const query = from ? filterQuery(filter) : '';
    const at = { place: { kind: 'workspace' as const, slug: workspace.slug }, node: `records:${row.prefix}` as const };
    const crumbs = [{ label: spaceName(workspace, p.userId), href: `/w/${encodeURIComponent(workspace.slug)}` }, { label: `${row.prefix} records`, href: from?.from?.href ?? recordsHref(workspace.slug, { registry: row.prefix }) }];
    // What its card counts, each by name, is a look of the same page.
    if (c.req.query('view') === 'ties') return sendPage(ctx, c, { title: `How ${d!.ref} connects`, ...at, crumbs: [...crumbs, { label: d!.ref, href: `${recordUrl(workspace.slug, d!.ref)}${query}` }, { label: 'How it connects' }], view: { kind: 'record-ties', ...(await tiesView(ctx, p, d!, ties, { space: workspace.slug, named, query })) } });
    const view = recordView(d!, workspace.slug, links, ruling, around, { leans: ties.leans, card: await tiesCard(ctx, p, d!, ties, query) }, steps);
    const stepActs: PageAction[] = steps ? [...(steps.prev ? [{ label: 'Previous record (K)', icon: 'left' as const, href: steps.prev }] : []), ...(steps.next ? [{ label: 'Next record (J)', icon: 'right' as const, href: steps.next }] : [])] : [];
    return sendPage(ctx, c, { title: `${d!.ref} ${d!.title}`, actions: stepActs, ...at, recent: { kind: 'record', id: row.id, label: d!.ref, title: d!.title, href: recordUrl(workspace.slug, d!.ref), space: workspace.slug, at: new Date().toISOString() }, crumbs: [...crumbs, { label: d!.ref }], view: { kind: 'record', ...view, ...(rests ? { rests } : {}) } });
  });

  app.route('/', hubRoutes(ctx));
  app.route('/admin', adminRoutes(ctx));
  app.route('/', space.routes);
  app.route('/', settingsRoutes(ctx));
  app.route('/', yourSproutPages(ctx));
  app.route('/', workRoutes(ctx));
  app.route('/', floorRoutes(ctx));
  app.route('/', mapRoutes(ctx));
  app.route('/', flowRoutes(ctx));
  app.route('/', conflictRoutes(ctx));
  app.route('/', whyRoutes(ctx));
  app.route('/', fileRoutes(ctx));
  app.route('/', governanceRoutes(ctx));
  app.route('/', homesRoutes(ctx));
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
    // Any origin may read them: an HTML slide's page, shown in a sandbox with no origin of its own, loads the slide font set from here (VAN-3033).
    return c.body(new Uint8Array(bytes), 200, { 'content-type': 'font/woff2', 'cache-control': ASSET_CACHE, 'access-control-allow-origin': '*' });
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
    if (!guest) {
      c.set('refusal', { reason: 'guest_link', tried: token });
      return c.html(messageHtml('Link unavailable', 'This guest link is unknown, expired, or revoked.', c.get('nonce')), 404);
    }
    if (guest.passcode_hash) {
      const unlocked = await open(ctx.config.SESSION_SECRET, readCookie(c.req.header('cookie'), GUEST_COOKIE) ?? '');
      if (unlocked !== guest.id) return c.html(passcodeHtml(`/g/${token}`, c.get('nonce'), false));
    }
    return c.html(viewerHtml(`g/${token}`, 'Shared diagram', c.get('nonce')));
  });

  app.post('/g/:token', async (c) => {
    const token = c.req.param('token');
    const address = c.get('address');
    if (!guestLimiter.allow(`passcode:${addressKey(address)}`)) throw new HttpError(429, 'too many guest requests');
    const guest = await resolveGuestLink(ctx.db, ctx.config, token);
    if (!guest) {
      c.set('refusal', { reason: 'guest_link', tried: token });
      throw notFound('guest link');
    }
    const form = await c.req.parseBody();
    const passcode = typeof form['passcode'] === 'string' ? form['passcode'] : undefined;
    const g = guest.passcode_hash ? await guess(ctx.db, 'passcode', guest.id, () => checkPasscode(guest, passcode)) : undefined;
    if (g && g.verdict !== 'right') {
      c.set('refusal', { reason: 'passcode' });
      ctx.log.warn('guest.passcode.wrong', { guestLinkId: guest.id, address, verdict: g.verdict, total: g.total });
      if (g.total >= PASSCODE_TRIES && (await closeGuessed(ctx, guest, g.total))) await c.get('watch').linkClosed({ id: guest.id, orgId: guest.org_id }, address, g.total);
      if (g.verdict === 'wait') return c.html(passcodeHtml(`/g/${token}`, c.get('nonce'), true, waitWords(g.wait)), 429, { 'retry-after': String(g.wait) });
      return c.html(passcodeHtml(`/g/${token}`, c.get('nonce'), true), 403);
    }
    const cookie = cookieHeader(GUEST_COOKIE, await seal(ctx.config.SESSION_SECRET, guest.id), { maxAge: 3600, secure });
    ctx.log.info('guest.passcode.ok', { guestLinkId: guest.id });
    return new Response(null, { status: 303, headers: { location: `/g/${token}`, 'set-cookie': cookie } });
  });

  return app;
}
