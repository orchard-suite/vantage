/**
 * The admin console's pages, mounted at /admin, each a room the Control
 * room's boxes open (hub-map.ts), read by every system role and acted in
 * as the roles table says (roles.ts, VAN-2034): People and agents and one person,
 * Workspaces (or a search) and one workspace, Organization, Writing,
 * Money, Jobs, Sprout, Sprout's tools, Health, Connectors and drift, Changes, and Hub
 * settings. Each answers its model for the app to draw.
 */
import { orgName } from '../scopes/org-name.ts';
import { Hono, type Context } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import type { Principal } from '../auth/principal.ts';
import type { AdminConnector, AdminPublication } from './admin-flows.ts';
import { can, opensHub, overrides, requirePlatform, requireRoom, type Room } from '../roles.ts';
import { adminArea, foldOffer, restrictedAreas } from './admin-areas.ts';
import { openArea, openedCookie, opensAreas } from '../areas/open.ts';
import { blockedReason, orgPublications } from '../publishing/repo.ts';
import { connectorBlocked, orgConnectors } from '../sources/repo.ts';
import { forbidden, notFound, unauthorized } from '../http.ts';
import { adminFootprint, adminWorkspaceDetail, findDiagrams, type Footprint } from './admin-data.ts';
import { adminWorkspacesModel } from './admin.ts';
import { adminHubModel, HUB_SETTINGS_TABS, hubSettingsHref } from './hub-settings-room.ts';
import { noticesSetting } from '../notify/reach.ts';
import { readOrgPrefs } from '../prefs/repo.ts';
import { defaultPrefs } from '../prefs/model.ts';
import { connectorsModel, openedConnector } from './connectors-room.ts';
import { driftFacts, failingSince, openRuns } from './connectors-data.ts';
import { CONNECTORS_ROOM, CONNECTORS_TABS } from './connectors-paths.ts';
import { peopleFacts } from './people-data.ts';
import { peopleModel } from './people-room.ts';
import { PEOPLE_ROOM, PEOPLE_SHOWS, PEOPLE_TABS } from './people-paths.ts';
import { keysFacts } from './keys-data.ts';
import { keysModel } from './keys-room.ts';
import { lifecycleFacts } from './lifecycle-data.ts';
import { lifecycleModel } from './lifecycle-room.ts';
import { KEYS_TABS } from './keys-paths.ts';
import { HUB } from './hub-routes.ts';
import { moneyFacts } from './money-data.ts';
import { moneyCsv, moneyHead, moneyModel } from './money.ts';
import { moneyJobsCsv, moneyJobsFacts, moneyJobsModel } from './money-jobs.ts';
import { jobPageModel } from './money-job.ts';
import { adminJobsPage, jobsHref, JOBS_TABS } from './jobs.ts';
import { sendAdmin } from './settings-send.ts';
import { adminLoadModel, pickBar, timeBars } from './admin-load.ts';
import { healthModel } from './health.ts';
import { windowOf } from '../load/view.ts';
import { flameBy } from '../load/flame.ts';
import { flameOf, loadCopy } from '../load/kept.ts';
import { adminJobsData } from './jobs-data.ts';
import { agentsData, agentsPage } from './admin-agents.ts';
import { toolsData, toolsPage } from './tools.ts';
import { sproutHref, SPROUT_TABS } from './sprout-paths.ts';
import { orgVoiceModel } from './your-sprout-routes.ts';
import { sproutForm } from '../cards/form.ts';
import { monthKey, monthStart, parseMonth } from '../day.ts';
import { adminWorkspaceModel } from './admin-workspace.ts';
import { adminPersonModel } from './admin-person.ts';
import { changesFilter, changesModel } from './changes.ts';
import { deploymentsBySource } from './admin-work.ts';
import { kindsIn } from '../tracking/kinds.ts';
import { reachOf } from '../governance/access.ts';
import { adminAccessModel } from './admin-access.ts';
import { orgFacts } from './organization-data.ts';
import { recordsFacts } from './records-room-data.ts';
import { recordsRoomModel } from './records-room.ts';
import { RECORDS_ROOM, RECORDS_TABS } from './records-paths.ts';
import { adminGuide } from './admin-guide.ts';
import { orgCore, orgMove } from './organization.ts';
import { orgHref, ORG_SHOWS, ORG_TABS } from './organization-paths.ts';
import { governanceModel } from './governance-page.ts';
import { sendPage } from './app-page.ts';
import type { View } from './views.ts';
import { favoritesSetting } from '../favorites/repo.ts';
import { adminSproutModel } from './admin-sprout.ts';
import { sproutAdminData } from './admin-sprout-data.ts';
import { sproutThing } from '../sprout/text.ts';
import { chatsOn, sproutSettings } from '../sprout/settings.ts';
import { ESTATE, layerVersions } from '../sprout/layers.ts';
import { isDefault, writingSetting } from '../writing/settings.ts';
import { emptyChanges } from '../widgets/empty-settings.ts';
import { followsDeployment, hubPolicy } from '../hub-settings.ts';
import { frictionRoomOf, readsPeople } from './friction-room-data.ts';
import { adminBadgesModel } from './admin-badges.ts';
import { frictionModel } from './friction-page.ts';
import { pagePoints } from '../friction/point-text.ts';
import { scoreOf } from '../friction/read.ts';
import { findersOf } from '../friction/finders.ts';

export function adminRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  /** The caller, when they read the room. */
  const reads = (c: Context<HubEnv>, room: Room): Principal => requireRoom(c.get('principal'), room, 'read');

  /** Every connector and publication; `off` holds the ids of disabled workspaces. */
  const edges = async (orgId: string, off: ReadonlySet<string>): Promise<{ connectors: AdminConnector[]; publications: AdminPublication[] }> => {
    const [pubs, conns, read, pol] = await Promise.all([orgPublications(ctx.db, orgId), orgConnectors(ctx.db, orgId), deploymentsBySource(ctx.db, orgId), hubPolicy(ctx, orgId)]);
    return {
      publications: pubs.map((r) => ({ row: r, workspaceSlug: r.workspace_slug, workspaceName: r.workspace_name, sourceName: r.source_name, createdByName: r.created_by_name, blocked: blockedReason(r, pol.PUBLICATION_APPROVAL), workspaceOff: off.has(r.workspace_id) })),
      connectors: conns.map((r) => ({ row: r, workspaceSlug: r.workspace_slug, workspaceName: r.workspace_name, createdByName: r.created_by_name, blocked: connectorBlocked(r, pol.CONNECTOR_APPROVAL), workspaceOff: off.has(r.workspace_id), deployments: read.get(r.id) })),
    };
  };

  const disabled = (fp: Footprint): Set<string> => new Set(fp.workspaces.filter((w) => w.disabledAt).map((w) => w.id));

  // The Overview is the Control room now (VAN-5048); the console's search lives on Workspaces.
  app.get('/', (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    if (!opensHub(p)) throw forbidden('the Control room is for System readers, System admins, and Platform admins');
    const q = c.req.query('q')?.trim();
    return c.redirect(q ? `/admin/workspaces?q=${encodeURIComponent(q)}` : HUB, 301);
  });

  app.get('/workspaces', async (c) => {
    const p = reads(c, 'workspaces');
    const q = c.req.query('q')?.trim() ?? '';
    const [footprint, found] = await Promise.all([adminFootprint(ctx.dbRead, p.orgId), q ? findDiagrams(ctx.dbRead, p.orgId, q) : Promise.resolve(undefined)]);
    // Restricted areas show to a Platform admin alone (VAN-2039).
    const areas = !q && overrides(p) ? await restrictedAreas(ctx.dbRead, p.orgId) : undefined;
    return sendAdmin(ctx, c, p, 'workspaces', 'Workspaces', { kind: 'admin-workspaces', ...adminWorkspacesModel(footprint, q ? { query: q, found: found ?? [] } : undefined), ...(areas ? { areas } : {}) });
  });

  // One restricted area, and opening it to the admin's session (VAN-2039): a Platform admin's alone.
  app.get('/a/:area', async (c) => {
    const p = requirePlatform(reads(c, 'workspaces'));
    const model = await adminArea(ctx.dbRead, p.orgId, c.req.param('area'));
    if (!model) throw notFound('restricted area');
    return sendAdmin(ctx, c, p, 'workspaces', model.name, { kind: 'admin-area', ...model }, [{ label: model.name }]);
  });

  app.get('/a/:area/open', async (c) => {
    const p = requirePlatform(reads(c, 'workspaces'));
    if (!opensAreas(p)) throw forbidden('only a Platform admin signed in as themselves in the browser opens an area');
    const opened = await openArea(ctx, p, c.req.param('area'), p.opened ?? []);
    const headers = new Headers({ location: `/w/${encodeURIComponent(opened.slug)}` });
    headers.append('set-cookie', openedCookie(opened.ids, ctx.config.PUBLIC_URL.startsWith('https://')));
    return new Response(null, { status: 302, headers });
  });

  // People and agents (VAN-5048 point 4): who is in, their roles, every agent, and the teams; the People page's address opens it.
  app.get('/people-and-agents', async (c) => {
    const p = reads(c, 'people');
    const tab = PEOPLE_TABS.find((t) => t === c.req.query('tab')) ?? 'people';
    const show = PEOPLE_SHOWS.find((s) => s === c.req.query('show')) ?? 'all';
    return sendAdmin(ctx, c, p, 'people', 'People and agents', { kind: 'admin-people', ...peopleModel(await peopleFacts(ctx.dbRead, p.orgId), { tab, show }) });
  });
  // Badges (VAN-5101): whether they are on, how many people hold each, and the founding badge.
  app.get('/badges', async (c) => {
    const p = reads(c, 'people');
    return sendAdmin(ctx, c, p, 'people', 'Badges', { kind: 'admin-badges', ...(await adminBadgesModel(ctx, p)) }, [{ label: 'Badges' }]);
  });
  // Keys and secrets (VAN-5048 point 4): every credential the hub holds or gave out, and when each ends.
  app.get('/keys', async (c) => {
    const p = reads(c, 'keys');
    const tab = KEYS_TABS.find((t) => t === c.req.query('tab')) ?? 'tokens';
    return sendAdmin(ctx, c, p, 'keys', 'Keys and secrets', { kind: 'admin-keys', ...keysModel(await keysFacts(ctx, p.orgId, tab), tab) });
  });
  // Data lifecycle (VAN-5048 point 4): what the hub keeps and for how long, archived spaces, the cleanup and the purge, and restores.
  app.get('/data', async (c) => {
    const p = reads(c, 'data');
    return sendAdmin(ctx, c, p, 'data', 'Data lifecycle', { kind: 'admin-data', ...lifecycleModel(await lifecycleFacts(ctx, p.orgId)) });
  });
  app.get('/people', (c) => {
    reads(c, 'people');
    return c.redirect(PEOPLE_ROOM, 301);
  });

  // Connectors and drift (VAN-5048 point 4): every connector as a square, the one that fails longest open; drift and the catalog; publications. The old address opens it.
  app.get('/connectors', async (c) => {
    const p = reads(c, 'connectors');
    const tab = CONNECTORS_TABS.find((t) => t === c.req.query('tab')) ?? 'connectors';
    const open = c.req.query('open');
    const footprint = await adminFootprint(ctx.dbRead, p.orgId);
    const [e, since] = await Promise.all([edges(p.orgId, disabled(footprint)), failingSince(ctx.dbRead, p.orgId)]);
    const opened = tab === 'connectors' ? openedConnector(e.connectors, since, open) : undefined;
    const [runs, drift] = await Promise.all([opened ? openRuns(ctx.dbRead, opened.row.id) : Promise.resolve(undefined), tab === 'drift' ? driftFacts(ctx.dbRead, p.orgId, ctx.config) : Promise.resolve(undefined)]);
    const model = connectorsModel({ tab, open, since, connectors: e.connectors, publications: e.publications, policy: await hubPolicy(ctx, p.orgId), ...(runs ? { reads: runs } : {}), ...(drift ? { drift } : {}) });
    return sendAdmin(ctx, c, p, 'connectors', 'Connectors and drift', { kind: 'admin-connectors', ...model });
  });
  app.get('/flows', (c) => {
    reads(c, 'connectors');
    return c.redirect(CONNECTORS_ROOM, 301);
  });

  app.get('/settings', async (c) => {
    const p = reads(c, 'hub');
    const tab = HUB_SETTINGS_TABS.find((t) => t === c.req.query('tab')) ?? 'policy';
    const [footprint, favorites, policy, follows, notices, orgPrefs, writing, empty] = await Promise.all([
      adminFootprint(ctx.dbRead, p.orgId),
      favoritesSetting(ctx.db, p.orgId),
      hubPolicy(ctx, p.orgId),
      followsDeployment(ctx.db, p.orgId),
      noticesSetting(ctx.db, p.orgId),
      readOrgPrefs(ctx.db, p.orgId),
      writingSetting(ctx.dbRead, p.orgId),
      emptyChanges(ctx.dbRead, p.orgId),
    ]);
    const model = adminHubModel({ tab, footprint, config: ctx.config, policy, follows, favorites, notices, orgPrefs, hubPrefs: defaultPrefs(), sprout: chatsOn(await sproutSettings(ctx.db, p.orgId)), writing, custom: !isDefault(writing), empty, ...(tab === 'writing' ? { voice: await orgVoiceModel(ctx, p) } : {}) });
    return sendAdmin(ctx, c, p, 'hub', 'Hub settings', { kind: 'admin-hub', ...model });
  });

  /** The month a request names, this month when it names none or one still to come. */
  const moneyMonth = (c: Context<HubEnv>): Date => {
    const now = monthStart();
    const picked = parseMonth(c.req.query('month') ?? '');
    return picked && picked <= now ? picked : now;
  };

  app.get('/money', async (c) => {
    const p = reads(c, 'money');
    const month = moneyMonth(c);
    if (c.req.query('tab') === 'jobs') {
      const f = await moneyJobsFacts(ctx, p, month);
      return sendAdmin(ctx, c, p, 'money', 'Money', { kind: 'admin-money-jobs', money: moneyHead(f.month, f.now, `/admin/money/jobs.csv?month=${f.month}`), jobs: moneyJobsModel(f) });
    }
    return sendAdmin(ctx, c, p, 'money', 'Money', { kind: 'admin-money', money: moneyModel(await moneyFacts(ctx, p, month)) });
  });

  app.get('/money/jobs.csv', async (c) => {
    const p = reads(c, 'money');
    const f = await moneyJobsFacts(ctx, p, moneyMonth(c));
    return c.body(moneyJobsCsv(f), 200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="vantage-jobs-${f.month}.csv"` });
  });

  app.get('/money/jobs/:job', async (c) => {
    const p = reads(c, 'money');
    const f = await moneyJobsFacts(ctx, p, moneyMonth(c));
    const job = await jobPageModel(ctx, p, f, c.req.param('job'));
    return sendAdmin(ctx, c, p, 'money', job.name, { kind: 'admin-money-job', job });
  });

  app.get('/money.csv', async (c) => {
    const p = reads(c, 'money');
    const month = moneyMonth(c);
    return c.body(moneyCsv(await moneyFacts(ctx, p, month)), 200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="vantage-money-${monthKey(month)}.csv"` });
  });

  // Agent spend and Model use became the Money room; their old addresses still open it.
  const toMoney = (c: Context<HubEnv>, part: string): Response => {
    reads(c, 'money');
    const q = new URLSearchParams();
    const month = c.req.query('month');
    if (month) q.set('month', month);
    return c.redirect(`/admin/money${q.size ? `?${q}` : ''}${part ? `#${part}` : ''}`, 301);
  };
  app.get('/spend', (c) => toMoney(c, ''));
  app.get('/revisions', (c) => toMoney(c, 'limits'));

  app.get('/health', async (c) => {
    const p = reads(c, 'health');
    const hours = windowOf(c.req.query('hours'));
    const zone = ctx.config.TIME_ZONE;
    const kept = await loadCopy(ctx, p.orgId, hours);
    const { view, facts, since } = kept;
    const bars = timeBars(view, zone);
    const bar = pickBar(bars, c.req.query('hour'), since);
    const health = healthModel(facts, view.census, zone);
    return sendAdmin(ctx, c, p, 'health', 'Health', { kind: 'admin-health', ...adminLoadModel(view, zone, health, bars, await flameOf(ctx, kept, flameBy(c.req.query('by')), bar.hour, bar.span)), health });
  });

  // Load became the Health room; its old address and window still open it.
  app.get('/load', (c) => {
    reads(c, 'health');
    const hours = c.req.query('hours');
    return c.redirect(`/admin/health${hours ? `?hours=${encodeURIComponent(hours)}` : ''}`, 301);
  });

  // The Jobs room (VAN-5048 point 4). The old install link (?workspace= with no tab) opens the tab that installs.
  // The hub's friction score, or one team's (VAN-3196): what the hub and its agents cost people in attention.
  app.get('/friction', async (c) => {
    const p = reads(c, 'friction');
    return sendAdmin(ctx, c, p, 'friction', 'Friction', { kind: 'admin-friction', ...(await frictionRoomOf(ctx, p, { team: c.req.query('team'), days: c.req.query('days') })) });
  });

  // One person's score as they see it, for a reader who may see numbers about a person (VAN-3094).
  app.get('/friction/people/:id', async (c) => {
    const p = reads(c, 'friction');
    if (!readsPeople(p)) throw forbidden('numbers about a person open to a Platform admin or an org reader');
    const who = (await ctx.dbRead.query<{ id: string; name: string }>("select id, coalesce(nullif(display_name, ''), email, subject) as name from users where org_id = $1 and id = $2", [p.orgId, c.req.param('id')]))[0];
    if (!who) throw notFound('nobody here has that id');
    const s = await scoreOf(ctx.dbRead, p.orgId, who.id);
    const friction = frictionModel(s, await findersOf(ctx, p), await pagePoints(ctx, p.orgId, s.days, false));
    return sendAdmin(ctx, c, p, 'friction', who.name, { kind: 'admin-friction-person', name: who.name, friction }, [{ label: who.name }]);
  });

  app.get('/jobs', async (c) => {
    const p = reads(c, 'jobs');
    const into = c.req.query('workspace') || undefined;
    const tab = JOBS_TABS.find((t) => t === c.req.query('tab'));
    if (!tab && into) return c.redirect(jobsHref('add', into), 301);
    return sendAdmin(ctx, c, p, 'jobs', 'Jobs', { kind: 'admin-jobs', ...adminJobsPage(await adminJobsData(ctx, p), tab, into) });
  });

  app.get('/sprout', async (c) => {
    const p = reads(c, 'sprout');
    const month = monthKey(parseMonth(c.req.query('month') ?? '') ?? monthStart());
    const [data, settings, versions] = await Promise.all([sproutAdminData(ctx, p, month), sproutThing(ctx, p, 'sprout'), layerVersions(ctx.dbRead, p.orgId, ESTATE, 20)]);
    // The estate's layer is edited as its live text alone; its history and going back are the page's own controls.
    const layer = { address: 'instructions', version: String(versions[0]?.version ?? 0), text: versions.find((l) => l.state === 'live')?.text ?? '' };
    const tab = SPROUT_TABS.find((t) => t === c.req.query('tab')) ?? (c.req.query('month') ? 'use' : 'overview');
    const pages = tab === 'tools' ? { toolsPage: toolsPage(await toolsData(ctx, p)) } : tab === 'agents' ? { agentsPage: agentsPage(await agentsData(ctx, p)) } : {};
    const cards = tab === 'form' ? { cards: { form: await sproutForm(ctx.dbRead, p.orgId), org: (await orgName(ctx.dbRead, p.orgId)) ?? 'your organization' } } : {};
    return sendAdmin(ctx, c, p, 'sprout', 'Sprout', { kind: 'admin-sprout', ...adminSproutModel(data, settings, layer, tab, pages), ...cards });
  });

  // Sprout's tools are a tab of the Sprout room now (VAN-5048 point 4).
  app.get('/tools', (c) => {
    reads(c, 'sprout');
    return c.redirect(sproutHref('tools'), 301);
  });

  app.get('/w/:workspace', async (c) => {
    const p = reads(c, 'workspaces');
    const footprint = await adminFootprint(ctx.dbRead, p.orgId);
    const detail = await adminWorkspaceDetail(ctx.dbRead, footprint, c.req.param('workspace'));
    if (!detail) throw notFound('workspace');
    const e = await edges(p.orgId, disabled(footprint));
    const id = detail.workspace.id;
    const model = adminWorkspaceModel({
      policy: { ...ctx.config, ...(await hubPolicy(ctx, p.orgId)) },
      detail,
      deploymentBytes: footprint.workspaces.reduce((s, w) => s + w.bytes, 0),
      connectors: e.connectors.filter((x) => x.row.workspace_id === id),
      publications: e.publications.filter((x) => x.row.workspace_id === id),
      targets: footprint.workspaces.filter((w) => !w.disabledAt).map((w) => ({ slug: w.slug, name: w.name })),
      kinds: await kindsIn(ctx.dbRead, p.orgId, [id]),
    });
    const [areas, fold] = overrides(p) ? await Promise.all([restrictedAreas(ctx.dbRead, p.orgId, id), foldOffer(ctx.dbRead, p.orgId, id)]) : [undefined, undefined];
    return sendAdmin(ctx, c, p, 'workspaces', model.name, { kind: 'admin-workspace', ...model, ...(areas ? { areas } : {}), ...(fold ? { fold } : {}) }, [{ label: model.name }]);
  });

  app.get('/people/:user', async (c) => {
    const p = reads(c, 'people');
    const footprint = await adminFootprint(ctx.dbRead, p.orgId);
    const person = footprint.people.find((x) => x.id === c.req.param('user'));
    if (!person) throw notFound('user');
    const model = adminPersonModel({ me: p.userId, caller: p.viewAs ? undefined : p.system, granted: ctx.config.TEAM_WORKSPACES === 'granted', person, owned: footprint.workspaces.filter((w) => w.ownerId === person.id), memberships: footprint.memberships.get(person.id) ?? [] });
    return sendAdmin(ctx, c, p, 'people', model.name, { kind: 'admin-person', ...model }, [{ label: model.name }]);
  });

  // Writing is a tab of the Hub settings room now (VAN-5048 point 4).
  app.get('/writing', async (c) => {
    reads(c, 'hub');
    return c.redirect(hubSettingsHref('writing'), 301);
  });

  // The Organization room (VAN-5048 point 7): every system role, and stewards, each a steward to their own scopes (VAN-2034).
  app.get('/organization', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const f = await orgFacts(ctx, p);
    const q = (n: string): string | undefined => c.req.query(n);
    // Approvals moved to Records and standards (VAN-5048 point 7).
    if (q('tab') === 'approvals') return c.redirect(RECORDS_ROOM, 301);
    const room = can(p, 'organization', 'read');
    const tab = ORG_TABS.find((t) => t === q('tab') && (room || t !== 'access')) ?? 'scope';
    const show = ORG_SHOWS.find((s) => s === q('show')) ?? 'all';
    const person = tab === 'access' ? q('person') : undefined;
    const reach = person ? await reachOf(ctx.dbRead, p.orgId, f.access, person) : undefined;
    if (person && !reach) throw notFound('user');
    const view: View = {
      kind: 'admin-organization',
      org: orgCore(f, { tab, show, scope: q('scope'), me: p.userId, admin: can(p, 'organization', 'act') }),
      ...(tab === 'rules' ? { rules: governanceModel(f.view) } : {}),
      ...(tab === 'move' ? { move: orgMove(f) } : {}),
      ...(tab === 'access' ? { access: adminAccessModel(f.access, reach, p.userId) } : {}),
    };
    if (room) return sendAdmin(ctx, c, p, 'organization', 'Organization', view);
    return sendPage(ctx, c, { title: 'Organization', place: { kind: 'home' }, view });
  });

  // The organization's own pages in the guide (VAN-5098).
  app.get('/organization/guide', async (c) => sendAdmin(ctx, c, reads(c, 'organization'), 'organization', 'Your own pages in the guide', { kind: 'admin-guide', ...(await adminGuide(ctx, reads(c, 'organization'))) }, [{ label: 'Guide' }]));

  // The Records and standards room (VAN-5048 point 7): every system role, and stewards narrowed to the scopes they lead (VAN-2034).
  app.get('/records', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const tab = RECORDS_TABS.find((t) => t === c.req.query('tab')) ?? 'rulers';
    const f = await recordsFacts(ctx, p);
    if (tab === 'rulers') for (const x of f.governance.findings) ctx.metrics.governanceFindings.add(1, { kind: x.kind, severity: x.severity });
    const view: View = { kind: 'admin-records', ...recordsRoomModel(f, tab) };
    if (can(p, 'records', 'read')) return sendAdmin(ctx, c, p, 'records', 'Records and standards', view);
    return sendPage(ctx, c, { title: 'Records and standards', place: { kind: 'home' }, view });
  });

  // Access is the Organization room's tab, and Governance is Records and standards now.
  app.get('/access', (c) => {
    reads(c, 'organization');
    return c.redirect(orgHref({ tab: 'access', person: c.req.query('person') }), 301);
  });
  app.get('/governance', (c) => {
    reads(c, 'records');
    return c.redirect(RECORDS_ROOM, 301);
  });

  app.get('/changes', async (c) => {
    const p = reads(c, 'changes');
    return sendAdmin(ctx, c, p, 'changes', 'Changes', { kind: 'admin-changes', ...(await changesModel(ctx, p.orgId, p.userId, overrides(p), changesFilter((n) => c.req.query(n)))) });
  });

  return app;
}
