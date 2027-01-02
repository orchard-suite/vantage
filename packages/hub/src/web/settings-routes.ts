/**
 * Settings, under its one nav (settings-model.ts): the home that lists every
 * page, the reader's Preferences, Notifications, and Tokens and
 * connections, and each space's settings. The old addresses answer here:
 * /account sends to Tokens and connections.
 */
import { spaceCode } from '../tracking/codes.ts';
import { codeFixed } from '../tracking/code-rename.ts';
import { Hono, type Context } from 'hono';
import { dayCalls } from '../day/calls/setting.ts';
import { phonesOf } from '../service-desk/calls.ts';
import { deskPeople } from '../service-desk/roster.ts';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import type { Principal } from '../auth/principal.ts';
import { isWorkspaceOwner, memberWorkspaces, requireWorkspace } from '../authz.ts';
import { unauthorized } from '../http.ts';
import { channels } from '../notify/notify.ts';
import { listTokens } from '../auth/tokens.ts';
import { listGrants } from '../auth/oauth.ts';
import { listAgents } from '../auth/agents.ts';
import { machinesOf } from '../sprout/hosts.ts';
import { delegationRows } from './account-delegations.ts';
import { grantsModel } from '../grants/model.ts';
import { kindsIn } from '../tracking/kinds.ts';
import { kindSetup } from './work-routes.ts';
import { workspaceInvites, workspaceMembers, workspacePublications, workspaceSources } from './workspace-data.ts';
import { workspaceAuthority } from '../governance/workspace-authority.ts';
import { workspaceScope } from '../scopes/outline.ts';
import { moveReportOf } from '../sources/move-report.ts';
import { mirrorView } from '../workspace-mirror.ts';
import { scopesState } from '../scopes/text.ts';
import { maybe } from '../db/db.ts';
import { prefsSections } from './settings-prefs.ts';
import { prefsData } from './settings-prefs-data.ts';
import { notifyModel, type NotifyModel } from './settings-notify.ts';
import { badgeHub } from '../badges/read.ts';
import { readPrefs } from '../prefs/repo.ts';
import { tokensModel } from './settings-tokens.ts';
import { jobsPage } from './jobs.ts';
import { ownedTeamSpaces, sendSettings } from './settings-send.ts';
import { jobsData } from './jobs-data.ts';
import { jobActsIn } from '../jobs/triage.ts';
import { catalogAsk } from '../catalog/setting.ts';
import { takesAnswers } from '../notify/reply-token.ts';
import { helpDocument, pagedDocuments } from '../tracking/help-pages.ts';
import { lanesView } from '../tracking/lanes.ts';
import { levelsOf, spaceSteps } from '../tracking/steps.ts';
import { builderLimits } from './builder-limits.ts';
import { buildersHere, declaredBuilders, namedBuilders } from '../sprout/named-builders.ts';
import { setsLayer } from '../sprout/layers-text.ts';
import { spaceSections, spaceSettingsModel } from './space-settings.ts';
import { layerVersions, workspaceLayer } from '../sprout/layers.ts';
import { hubPolicy } from '../hub-settings.ts';
import { can, overrides } from '../roles.ts';

/** The workspace tabs whose content is a space's settings now, and the section each one opens. */
export const SETTINGS_TABS: Readonly<Record<string, string>> = { members: 'sp-members', connectors: 'sp-connectors', publications: 'sp-pubs', settings: 'sp-general' };

export function settingsRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  const signedIn = (c: Context<HubEnv>): Principal => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    return p;
  };

  app.get('/account', (c) => c.redirect('/settings/tokens', 301));

  app.get('/settings', async (c) => {
    const p = signedIn(c);
    const owned = ownedTeamSpaces(await memberWorkspaces(ctx.db, p), p.userId).map((w) => ({ slug: w.slug, name: w.name }));
    return sendSettings(ctx, c, p, { title: 'Preferences', on: { account: 'menu' }, view: { kind: 'settings-home', owned } });
  });

  app.get('/settings/preferences', async (c) => {
    const p = signedIn(c);
    // An admin may open the organization's defaults instead of their own.
    const org = c.req.query('tier') === 'organization' && can(p, 'hub', 'act');
    const { view, desk, sprout } = await prefsData(ctx, p, org);
    const title = org ? 'Default preferences' : 'General';
    return sendSettings(ctx, c, p, { title, on: { account: 'preferences' }, sections: prefsSections({ org, sprout, packs: view.packs !== undefined }), view: { kind: 'prefs', ...view } }, desk);
  });

  app.get('/settings/notifications', async (c) => {
    const p = signedIn(c);
    const email = await maybe<{ email: string | null }>(ctx.dbRead, 'select email from users where id = $1', [p.userId]);
    const [picked, badges] = await Promise.all([channels(ctx, p.userId), badgeHub(ctx.dbRead, p.orgId)]);
    const view: NotifyModel = { ...notifyModel(picked, email?.email ?? null), ...(badges.state === 'on' ? { badges: (await readPrefs(ctx.dbRead, p.userId))['badges.show'] } : {}) };
    return sendSettings(ctx, c, p, { title: 'Notifications', on: { account: 'notifications' }, sections: [...view.groups.map((g) => ({ label: g.title, id: `n-${g.start}` })), ...(view.badges ? [{ label: 'New badges', id: 'n-badges' }] : [])], view: { kind: 'notify', ...view } });
  });

  app.get('/settings/tokens', async (c) => {
    const p = signedIn(c);
    const [tokens, connections, actors, delegations, grants, machines] = await Promise.all([listTokens(ctx.db, p.orgId, p.userId), listGrants(ctx.db, p.userId), listAgents(ctx.db, p.userId), delegationRows(ctx.db, p.orgId, p.userId), grantsModel(ctx.dbRead, p.orgId, p.userId), machinesOf(ctx.db, { orgId: p.orgId, userId: p.userId })]);
    const view = tokensModel({ subject: p.subject, tokens, connections, actors, delegations, grants, machines });
    return sendSettings(ctx, c, p, {
      title: 'Tokens and connections',
      on: { account: 'tokens' },
      sections: [
        { label: 'Agents', id: 'agents' },
        { label: 'Acts they take for you', id: 'grants' },
        { label: 'Delegations', id: 'delegations' },
        { label: 'Tokens', id: 'tokens' },
        ...(machines ? [{ label: 'Your machines', id: 'machines' }] : []),
        { label: 'Connect an agent', id: 'connect' },
      ],
      actions: [{ label: 'Connect an agent', icon: 'plus', href: '#connect', primary: true }],
      view: { kind: 'tokens', ...view },
    });
  });

  app.get('/settings/jobs', async (c) => {
    const p = signedIn(c);
    const view = jobsPage(await jobsData(ctx, p));
    return sendSettings(ctx, c, p, { title: 'Your jobs', on: { account: 'jobs' }, wide: true, sections: [{ label: 'Jobs for you', id: 'for-you' }, { label: 'Jobs in your spaces', id: 'spaces' }], view: { kind: 'jobs', ...view } });
  });

  app.get('/settings/spaces/:workspace', async (c) => {
    const p = signedIn(c);
    const workspace = await requireWorkspace(ctx.db, p, c.req.param('workspace'), 'viewer');
    const author = workspace.granted === 'author';
    const kinds = await kindsIn(ctx.dbRead, p.orgId, [workspace.id]);
    const owner = isWorkspaceOwner(p, workspace);
    const [workspaces, sources, publications, members, invites, setup, authority, source, scope, program, ownerPerson, scopes, jobs, layer, builders, move] = await Promise.all([
      memberWorkspaces(ctx.db, p),
      workspaceSources(ctx, workspace),
      workspacePublications(ctx.db, workspace),
      author ? workspaceMembers(ctx.db, workspace) : Promise.resolve(undefined),
      author ? workspaceInvites(ctx.db, workspace) : Promise.resolve(undefined),
      kinds.length ? kindSetup(ctx, p, workspace.slug, kinds) : Promise.resolve([]),
      workspace.kind === 'team' ? workspaceAuthority(ctx.dbRead, p, workspace) : Promise.resolve(undefined),
      mirrorView(ctx, workspace),
      workspaceScope(ctx, p.orgId, workspace.scope),
      workspaceScope(ctx, p.orgId, workspace.program),
      workspace.owner_user_id ? maybe<{ name: string; email: string | null }>(ctx.dbRead, 'select coalesce(display_name, email, subject) as name, email from users where id = $1', [workspace.owner_user_id]) : Promise.resolve(undefined),
      owner ? scopesState(ctx, p).then((s) => s.scopes.map((x) => ({ id: x.id, name: x.name, kind: x.kind }))) : Promise.resolve([]),
      jobActsIn(ctx.dbRead, [workspace.id]),
      layerVersions(ctx.dbRead, p.orgId, workspaceLayer(workspace.id), 5).then((rows) => rows.find((r) => r.state === 'live')),
      workspace.kind !== 'area' && (owner || can(p, 'money', 'read')) ? builderLimits(ctx, p, workspace) : Promise.resolve(undefined),
      moveReportOf(ctx.dbRead, workspace.id),
    ]);
    ctx.log.debug('settings.space', { userId: p.userId, workspace: workspace.slug, owner });
    const code = await spaceCode(ctx.dbRead, workspace.id);
    const fixed = code ? await codeFixed(ctx.dbRead, workspace) : undefined;
    const [declared, here, sets] = workspace.kind === 'personal' ? [[], undefined, owner] : await Promise.all([declaredBuilders(ctx, p.orgId), buildersHere(ctx, p.orgId, workspace.id), setsLayer(ctx, p, workspace)]);
    const named = namedBuilders(workspace.settings);
    const desk = workspace.kind === 'team' ? { people: await deskPeople(ctx.dbRead, workspace.id), ...(dayCalls(ctx.config) ? { phones: phonesOf(workspace.settings) } : {}) } : undefined;
    const [lanes, help, paged] = await Promise.all([lanesView(ctx.dbRead, workspace), helpDocument(ctx.dbRead, workspace.id), owner ? pagedDocuments(ctx.dbRead, workspace.id) : Promise.resolve([])]);
    const view = spaceSettingsModel({
      workspace,
      ...(code ? { code: { code, ...(fixed ? { fixed } : {}) } } : {}),
      user: { id: p.userId, admin: overrides(p) },
      workspaces,
      sources,
      publications,
      approvalRequired: (await hubPolicy(ctx, p.orgId)).PUBLICATION_APPROVAL,
      connectorApproval: (await hubPolicy(ctx, p.orgId)).CONNECTOR_APPROVAL,
      setup,
      source,
      ...(move ? { move } : {}),
      scopes,
      guestLinks: ctx.config.GUEST_LINKS,
      triage: (jobs.get(workspace.id) ?? []).includes('triage'),
      lanes,
      ...(help ? { help } : {}),
      paged,
      takesMail: takesAnswers(ctx.config),
      lists: takesAnswers(ctx.config) && catalogAsk(ctx.config) !== undefined,
      levels: levelsOf(undefined, spaceSteps(workspace.settings)),
      ...(layer ? { sprout: { text: layer.text, version: layer.version, at: layer.created_at, by: layer.author } } : {}),
      ...(builders ? { builders } : {}),
      setsSprout: sets,
      ...(declared.length ? { spaceBuilders: { ...(named.builder ? { own: named.builder } : {}), ...(here?.default ? { takes: { name: here.default.name, from: here.from ?? here.default.entry } } : {}), others: named.builders, all: declared.map((b) => b.name) } } : {}),
      ...(ownerPerson ? { ownerPerson } : {}),
      ...(members ? { members } : {}),
      ...(desk ? { desk } : {}),
      ...(invites ? { invites } : {}),
      ...(authority ? { authority } : {}),
      ...(scope ? { scope } : {}),
      ...(program ? { program } : {}),
    });
    const space = { slug: workspace.slug, name: view.name };
    return sendSettings(ctx, c, p, {
      title: `${view.name} settings`,
      on: { space: workspace.slug },
      space,
      crumbs: [{ label: 'Spaces you own', href: '/settings#spaces' }, { label: view.name }],
      sections: spaceSections(view),
      actions: [{ label: 'Open the space', icon: 'enter', href: `/w/${encodeURIComponent(workspace.slug)}` }],
      view: { kind: 'space-settings', ...view },
    });
  });

  return app;
}
