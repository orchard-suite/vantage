/**
 * Browser routes: the shell, the admin page, the API page, the viewer per document with its bundle
 * (the event stream and presence are live-routes.ts), the embed route, guest link entry, the kit page, and
 * the font and brand files the pages load.
 */
import { analyticsView } from './analytics-page.ts';
import { workspaceScope } from '../scopes/outline.ts';
import { Hono, type Context } from 'hono';
import { brandAsset, editorScript, engineScript, fontAsset, roadmapScript, viewerScript } from '@vantage/render';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import { mayCreateTeamWorkspace, memberWorkspaces, requireWorkspace, workspaceBySlug } from '../authz.ts';
import { mirrorView } from '../workspace-mirror.ts';
import type { Principal } from '../auth/principal.ts';
import { adminRoutes } from './admin-routes.ts';
import { headVersion } from '../documents/repo.ts';
import { embedHtml, messageHtml, passcodeHtml, viewerHtml } from './html.ts';
import { homeHtml } from './home.ts';
import { readerIdentity, homeDocuments, thumbnailArtifacts } from './home-data.ts';
import type { FramePlace } from './frame.ts';
import type { HomeUser } from './home.ts';
import { listDecisions, listRegistries, present, recordUrl, requireDecision } from '../decisions/read.ts';
import { countDecisions, refOf, revisionsOf } from '../decisions/repo.ts';
import { itemsOfRecord } from '../decisions/items.ts';
import { listComments, mentionTokens, onRecord } from '../comments.ts';
import { COMMENT_SCRIPT } from './record-page.ts';
import { STATUSES, type Registry } from '../decisions/types.ts';
import { mayRule, ruleableIds, waits } from '../decisions/rule.ts';
import { workspaceAuthority } from '../governance/workspace-authority.ts';
import { isAgent } from '../auth/principal.ts';
import { RULE_SCRIPT, keysOf, recordMarkdown, type DecisionsTabModel } from './decisions-page.ts';
import { decisionBody } from './record-view.ts';
import { linksFor } from '../text/links.ts';
import { decisionCitations } from '../decisions/backlinks.ts';
import { appPage } from './frame.ts';
import type { Viewing } from './view-as-banner.ts';
import { viewablePeople } from '../auth/view-as.ts';
import { frameWorkspaces } from './home.ts';
import { spaceName } from './library.ts';
import { workspaceHtml, type WorkspaceTab } from './workspace.ts';
import { importHtml } from './import-page.ts';
import { newDiagramHtml } from './new-page.ts';
import { allowance } from '../revise/limits.ts';
import { starter, starterPicture } from './starters.ts';
import { workspaceActivity, workspaceInvites, workspaceMembers, workspacePublications, workspaceSources } from './workspace-data.ts';
import { kitHtml } from './kit.ts';
import { libraryRoutes } from './library-routes.ts';
import { docRoutes } from './doc-page.ts';
import { kindsIn } from '../tracking/kinds.ts';
import { find as findItems } from '../tracking/read.ts';
import { kindSetup, workRoutes } from './work-routes.ts';
import { workTabModel } from './work-model.ts';
import { floorRoutes } from './floor-routes.ts';
import { flowRoutes } from './flow-routes.ts';
import { conflictRoutes } from './conflict-routes.ts';
import { mine } from '../tracking/mine.ts';
import { spaceOverview } from './space-overview.ts';
import { personNotifications } from '../notify/notify.ts';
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
import { accountHtml } from './account.ts';
import { delegationRows } from './account-delegations.ts';
import { channels } from '../notify/notify.ts';
import { listTokens } from '../auth/tokens.ts';
import { listGrants } from '../auth/oauth.ts';
import { listAgents } from '../auth/agents.ts';
import { cardPicture } from './card-picture.ts';
import { journalView } from './journal-page.ts';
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
  const frameUser = async (p: Principal): Promise<HomeUser & { readonly admin: boolean }> => ({
    id: p.userId,
    ...(await readerIdentity(ctx.db, p)),
    signOut: p.via === 'session',
    admin: p.admin,
    makesWorkspaces: await mayCreateTeamWorkspace(ctx.db, ctx.config.TEAM_WORKSPACES, p),
    theme: readerTheme(p),
    ...(keepsFavorites(p) ? { favorites: await favoriteState(ctx.db, p.orgId, p.userId) } : {}),
    ...(p.viewAs ? { viewing: await viewing(p, p.viewAs.by) } : {}),
    shell: await shellNav(ctx, p),
  });
  /** The banner's model while an admin views as this person (VAN-2019). */
  const viewing = async (p: Principal, by: string): Promise<Viewing> => ({ id: p.userId, ...(await readerIdentity(ctx.db, p)), people: await viewablePeople(ctx.db, p.orgId, by) });

  // The Library and search come first: they send the old addresses they replace on before the home and workspace pages draw.
  app.route('/', libraryRoutes(ctx, frameUser, agents));

  /** The Decisions tab: the registry asked for (or the first), its records, and the filter from the query. */
  const decisionsTabModel = async (p: Principal, registries: readonly Registry[], q: Record<string, string>): Promise<DecisionsTabModel> => {
    const current = registries.find((r) => r.prefix === q['registry']) ?? registries[0];
    const category = q['category'] !== undefined && /^\d$/.test(q['category']) ? Number(q['category']) : undefined;
    const status = STATUSES.find((s) => s === q['status']);
    const words = q['q']?.trim() || undefined;
    if (!current) return { registries, all: [], shown: [], filter: {} };
    const all = await listDecisions(ctx, p, current.prefix);
    const shown = category === undefined && !status && !words ? all : await listDecisions(ctx, p, current.prefix, { category, status, query: words });
    const ruleable = await ruleableIds(ctx.dbRead, p, shown.filter((d) => d.status === 'proposed').map((d) => d.id));
    return { registries, current, all, shown, ruleable, filter: { registry: current.prefix, category, status, q: words } };
  };

  app.get('/', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const workspaces = await memberWorkspaces(ctx.db, p);
    const documents = await homeDocuments(ctx.dbRead, workspaces, p.userId);
    // Older links narrowed the home page to one workspace; that is the workspace page now.
    const ws = c.req.query('ws');
    if (ws && workspaces.some((w) => w.slug === ws)) return c.redirect(`/w/${encodeURIComponent(ws)}`);
    const place: FramePlace = c.req.query('show') === 'mentions' ? { kind: 'mentions' } : { kind: 'home' };
    const mentions = await listMentions(ctx, p);
    const inbox = place.kind === 'home' ? { mine: await mine(ctx, p), told: await personNotifications(ctx, p.userId, 20), mentions } : undefined;
    const csrf = c.get('csrf');
    ctx.log.debug('shell.render', { userId: p.userId, workspaces: workspaces.length, documents: documents.length, place: place.kind });
    return c.html(homeHtml({
      nonce: c.get('nonce'),
      ...(csrf ? { csrf } : {}),
      user: await frameUser(p),
      workspaces,
      documents,
      place,
      agents,
      mentions,
      ...(inbox ? { inbox } : {}),
    }));
  });

  app.get('/w/:workspace', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const workspace = await requireWorkspace(ctx.db, p, c.req.param('workspace'), 'viewer');
    const workspaces = await memberWorkspaces(ctx.db, p);
    // An admin may open a workspace nobody shared with them; it stays out of their sidebar.
    const visiting = !workspaces.some((w) => w.id === workspace.id);
    const documents = await homeDocuments(ctx.dbRead, visiting ? [...workspaces, workspace] : workspaces, p.userId);
    const asked = c.req.query('tab');
    // The Runs tab became the Floor, narrowed to this space (VAN-5017).
    if (asked === 'runs') return c.redirect(`/floor?space=${encodeURIComponent(workspace.slug)}`, 301);
    const registries = await listRegistries(ctx, p, workspace.slug);
    const tab: WorkspaceTab = asked === 'journal' && keepsJournal(workspace) ? 'journal' : asked === 'decisions' || asked === 'work' || asked === 'analytics' || asked === 'connectors' || asked === 'publications' || asked === 'activity' || asked === 'settings' || (asked === 'members' && workspace.granted === 'author') ? asked : 'overview';
    // Counts on the tabs come with every tab; the lists are cheap at workspace scale.
    const [sources, publications, members] = await Promise.all([workspaceSources(ctx, workspace), workspacePublications(ctx.db, workspace), workspace.granted === 'author' ? workspaceMembers(ctx.db, workspace) : Promise.resolve(undefined)]);
    const activity = tab === 'activity' ? await workspaceActivity(ctx.db, workspace) : undefined;
    const invites = tab === 'members' && workspace.granted === 'author' ? await workspaceInvites(ctx.db, workspace) : undefined;
    const decisions = tab === 'decisions' ? await decisionsTabModel(p, registries, c.req.query()) : undefined;
    const decisionCount = registries.length || tab === 'decisions' ? await countDecisions(ctx.dbRead, registries.map((r) => r.id)) : undefined;
    const kinds = await kindsIn(ctx.db, p.orgId, [workspace.id]);
    const work = tab === 'work' ? await workTabModel(ctx, p, kinds, c.req.query(), workspace) : undefined;
    const analytics = tab === 'analytics' && kinds.length ? await analyticsView(ctx, p, workspace.slug, c.req.query('p')) : undefined;
    const analyticsKind = analytics ? kinds.find((k) => k.prefix === c.req.query('kind')) : undefined;
    const workCount = kinds.length ? (await findItems(ctx, p, { kinds: kinds.map((k) => k.prefix), limit: 1 })).total : undefined;
    // A kind's definition is setup, listed under Settings, never as a roadmap among the documents (VAN-3068).
    const setup = kinds.length ? await kindSetup(ctx, p, workspace.slug, kinds) : undefined;
    const authority = tab === 'settings' && workspace.kind === 'team' ? await workspaceAuthority(ctx.dbRead, p, workspace) : undefined;
    const journal = tab === 'journal' ? await journalView(ctx, workspace, c.req.query()) : undefined;
    const overview = tab === 'overview' ? await spaceOverview(ctx, p, kinds, registries, decisionCount ?? 0) : undefined;
    const [scope, program] = await Promise.all([workspaceScope(ctx, p.orgId, workspace.scope), workspaceScope(ctx, p.orgId, workspace.program)]);
    const source = await mirrorView(ctx, workspace);
    const csrf = c.get('csrf');
    return c.html(workspaceHtml({
      source,
      nonce: c.get('nonce'),
      ...(csrf ? { csrf } : {}),
      user: await frameUser(p),
      workspace,
      workspaces,
      documents,
      visiting,
      tab,
      agents,
      sources,
      publications,
      approvalRequired: ctx.config.PUBLICATION_APPROVAL,
      connectorApproval: ctx.config.CONNECTOR_APPROVAL,
      ...(members ? { members } : {}),
      ...(activity ? { activity } : {}),
      ...(invites ? { invites } : {}),
      ...(decisionCount !== undefined ? { decisionCount } : {}),
      ...(decisions ? { decisions } : {}),
      ...(overview ? { overview } : {}),
      ...(journal ? { journal } : {}),
      ...(workCount !== undefined ? { workCount } : {}),
      ...(setup ? { setup } : {}),
      ...(authority ? { authority } : {}),
      ...(work ? { work } : {}),
      ...(analytics ? { analytics } : {}),
      ...(analyticsKind ? { analyticsKind: { prefix: analyticsKind.prefix, name: analyticsKind.name } } : {}),
      ...(scope ? { scope } : {}),
      ...(program ? { program } : {}),
    }));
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
      const ws = err instanceof HttpError && err.status === 404 ? await workspaceBySlug(ctx.db, p.orgId, wsSlug) : undefined;
      if (!ws) throw err;
      return { ...ws, role: 'viewer' as const, granted: 'viewer' as const, mirror_live: false };
    });
    const [d] = await present(ctx, p, [row]);
    // A person it waits on rules; an admin who is not may rule for them, on the record (VAN-3073).
    const ruling = (await mayRule(ctx.dbRead, p, row)) || (p.admin && !isAgent(p) && waits(row) ? ('admin' as const) : false);
    const links = await linksFor(ctx, p, keysOf(...recordMarkdown(d!)), row.registry_id);
    const comments = await listComments(ctx.dbRead, onRecord(row.id));
    const around = {
      revisions: await revisionsOf(ctx.dbRead, row.id),
      items: await itemsOfRecord(ctx, p, row.id),
      comments,
      labels: await userLabels(ctx.dbRead, comments.flatMap((x) => [x.author_user_id, ...mentionTokens(x.text)])),
      api: `/api/v1/decisions/${encodeURIComponent(refOf(row))}/comments`,
    };
    const workspaces = await memberWorkspaces(ctx.db, p);
    const documents = await homeDocuments(ctx.dbRead, workspaces, p.userId);
    const { spaces, shared, starred } = frameWorkspaces(workspaces, documents, p.userId);
    const csrf = c.get('csrf');
    const user = await frameUser(p);
    const body = decisionBody(d!, workspace, spaceName(workspace, p.userId), links, await decisionCitations(ctx, p, refOf(row)), ruling, around);
    // The Inbox's pane asks for the record alone.
    if (c.req.query('pane')) return c.html(`<div class="pane">${body}</div>`);
    return c.html(appPage({ title: `${d!.ref} ${d!.title}`, nonce: c.get('nonce'), ...(csrf ? { csrf } : {}), user, workspaces: spaces, sharedCount: shared, starredCount: starred, place: { kind: 'workspace', slug: workspace.slug }, node: `records:${row.prefix}`, agents, body }, `${ruling ? RULE_SCRIPT : ''}${COMMENT_SCRIPT}`));
  });

  app.route('/admin', adminRoutes(ctx, frameUser, agents));
  app.route('/', workRoutes(ctx, frameUser, agents));
  app.route('/', floorRoutes(ctx, frameUser, agents));
  app.route('/', flowRoutes(ctx, frameUser, agents));
  app.route('/', conflictRoutes(ctx, frameUser, agents));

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
      documents: await homeDocuments(ctx.dbRead, workspaces, p.userId),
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
      documents: await homeDocuments(ctx.dbRead, workspaces, p.userId),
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
      documents: await homeDocuments(ctx.dbRead, workspaces, p.userId),
      agents,
      publicUrl: ctx.config.PUBLIC_URL,
      version: API_VERSION,
      routes: apiReference,
    }));
  });

  app.get('/account', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const workspaces = await memberWorkspaces(ctx.db, p);
    const csrf = c.get('csrf');
    return c.html(accountHtml({
      nonce: c.get('nonce'),
      ...(csrf ? { csrf } : {}),
      user: await frameUser(p),
      subject: p.subject,
      workspaces,
      documents: await homeDocuments(ctx.dbRead, workspaces, p.userId),
      agents,
      tokens: await listTokens(ctx.db, p.orgId, p.userId),
      connections: await listGrants(ctx.db, p.userId),
      actors: await listAgents(ctx.db, p.userId),
      delegations: await delegationRows(ctx.db, p.orgId, p.userId),
      deputies: await ctx.dbRead.query<{ deputy: string; until: string }>(
        "select coalesce(lower(u.email), u.subject) as deputy, to_char(d.until, 'YYYY-MM-DD') as until from deputies d join users u on u.id = d.deputy_id where d.user_id = $1 and d.until >= current_date order by 1",
        [p.userId],
      ),
      channels: await channels(ctx, p.userId),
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
    const stored = await headBundle(ctx, resolved, { onlyView: c.req.param('view') });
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
