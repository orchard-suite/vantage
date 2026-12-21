/**
 * Settings, under its one nav (settings-model.ts): the home that lists every
 * page, the reader's Preferences, Notifications, and Tokens and
 * connections, and each space's settings. The old addresses answer here:
 * /account sends to Tokens and connections.
 */
import { hostsOf } from '../sprout/hosts.ts';
import { holding } from '../toolshed/packs.ts';
import { readDeskCount } from './rail-badges.ts';
import { spaceCode } from '../tracking/codes.ts';
import { codeFixed } from '../tracking/code-rename.ts';
import { Hono, type Context } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import type { Principal } from '../auth/principal.ts';
import { isWorkspaceOwner, memberWorkspaces, requireWorkspace } from '../authz.ts';
import { unauthorized } from '../http.ts';
import { readLayered, readOrgPrefs, type PrefSource } from '../prefs/repo.ts';
import { defaultPrefs, PREF_NAMES, type PrefName } from '../prefs/model.ts';
import { dayOf, timeZone } from '../day.ts';
import { readerTheme } from '../theme.ts';
import { find } from '../tracking/read.ts';
import { channels } from '../notify/notify.ts';
import { listTokens } from '../auth/tokens.ts';
import { listGrants } from '../auth/oauth.ts';
import { listAgents } from '../auth/agents.ts';
import { machinesOf } from '../sprout/hosts.ts';
import { delegationRows } from './account-delegations.ts';
import { grantsModel } from '../grants/model.ts';
import { kindsIn } from '../tracking/kinds.ts';
import { kindSetup } from './work-routes.ts';
import { workspaceActivity, workspaceInvites, workspaceMembers, workspacePublications, workspaceSources } from './workspace-data.ts';
import { workspaceAuthority } from '../governance/workspace-authority.ts';
import { workspaceScope } from '../scopes/outline.ts';
import { mirrorView } from '../workspace-mirror.ts';
import { scopesState } from '../scopes/text.ts';
import { maybe } from '../db/db.ts';
import { prefsModel, prefsSections } from './settings-prefs.ts';
import { ownSaved } from '../tracking/saved-query.ts';
import { sproutConfigured } from '../sprout/credential.ts';
import { notifyModel } from './settings-notify.ts';
import { tokensModel } from './settings-tokens.ts';
import { jobsPage } from './jobs.ts';
import { ownedTeamSpaces, sendSettings } from './settings-send.ts';
import { jobsData } from './jobs-data.ts';
import { jobActsIn } from '../jobs/triage.ts';
import { levelsOf, spaceSteps } from '../tracking/steps.ts';
import { spaceSections, spaceSettingsModel } from './space-settings.ts';
import { layerVersions, workspaceLayer } from '../sprout/layers.ts';
import { sproutSettings } from '../sprout/settings.ts';
import { openPersonas } from '../sprout/persona-follow.ts';
import { hubPolicy } from '../hub-settings.ts';
import { can, overrides } from '../roles.ts';

/** The workspace tabs whose content is a space's settings now, and the section each one opens. */
export const SETTINGS_TABS: Readonly<Record<string, string>> = { members: 'sp-members', connectors: 'sp-connectors', publications: 'sp-pubs', settings: 'sp-general', activity: 'sp-activity' };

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
    const [workspaces, layered, orgPrefs, sample, saved, deputies, desk] = await Promise.all([
      memberWorkspaces(ctx.db, p),
      readLayered(ctx.dbRead, p.userId),
      org ? readOrgPrefs(ctx.dbRead, p.orgId) : Promise.resolve({}),
      find(ctx, p, { open: true, limit: 2 }),
      org ? Promise.resolve([]) : ownSaved(ctx, p),
      ctx.dbRead.query<{ deputy: string; until: string }>(
        "select coalesce(lower(u.email), u.subject) as deputy, to_char(d.until, 'YYYY-MM-DD') as until from deputies d join users u on u.id = d.deputy_id where d.user_id = $1 and d.until >= current_date order by 1",
        [p.userId],
      ),
      org ? Promise.resolve(undefined) : readDeskCount(ctx, p),
    ]);
    const spaces = workspaces.map((w) => ({ slug: w.slug, name: w.name })).sort((a, b) => a.name.localeCompare(b.name));
    const tier = org
      ? { prefs: { ...defaultPrefs(), ...orgPrefs }, sources: Object.fromEntries(PREF_NAMES.map((n) => [n, n in orgPrefs ? 'organization' : 'default'])) as Record<PrefName, PrefSource> }
      : layered;
    const sprout = await sproutSettings(ctx.db, p.orgId);
    const email = org ? undefined : (await ctx.dbRead.query<{ email: string | null }>('select email from users where id = $1', [p.userId]))[0]?.email?.toLowerCase();
    const set = email ? sprout.people.get(email) : undefined;
    const packs = email ? await holding(ctx.config, email) : undefined;
    const machines = org ? [] : (await hostsOf(ctx.db, { orgId: p.orgId, userId: p.userId })).map((h) => h.machine);
    const view = prefsModel({ machines, model: { ...(set ? { admin: set.model } : {}), locked: set?.lock ?? false }, ...(packs ? { packs } : {}), org, admin: can(p, 'hub', 'act'), prefs: tier.prefs, sources: tier.sources, hubZone: timeZone(), theme: readerTheme(p), spaces, rows: sample.rows, deputies, today: dayOf(), now: Date.now(), sprout: sproutConfigured(ctx.config), deskRead: sprout.deskRead.on, personas: { open: org ? [] : (await openPersonas(ctx, p)).names, org: sprout.persona }, saved, ...(desk ? { desk } : {}) });
    const title = org ? 'Default preferences' : 'General';
    return sendSettings(ctx, c, p, { title, on: { account: 'preferences' }, sections: prefsSections({ org, sprout: sproutConfigured(ctx.config), packs: packs !== undefined }), view: { kind: 'prefs', ...view } }, desk);
  });

  app.get('/settings/notifications', async (c) => {
    const p = signedIn(c);
    const email = await maybe<{ email: string | null }>(ctx.dbRead, 'select email from users where id = $1', [p.userId]);
    const view = notifyModel(await channels(ctx, p.userId), email?.email ?? null);
    return sendSettings(ctx, c, p, { title: 'Notifications', on: { account: 'notifications' }, sections: view.groups.map((g) => ({ label: g.title, id: `n-${g.start}` })), view: { kind: 'notify', ...view } });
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
    const [workspaces, sources, publications, members, invites, activity, setup, authority, source, scope, program, ownerPerson, scopes, jobs, layer] = await Promise.all([
      memberWorkspaces(ctx.db, p),
      workspaceSources(ctx, workspace),
      workspacePublications(ctx.db, workspace),
      author ? workspaceMembers(ctx.db, workspace) : Promise.resolve(undefined),
      author ? workspaceInvites(ctx.db, workspace) : Promise.resolve(undefined),
      workspaceActivity(ctx.db, workspace, p.userId),
      kinds.length ? kindSetup(ctx, p, workspace.slug, kinds) : Promise.resolve([]),
      workspace.kind === 'team' ? workspaceAuthority(ctx.dbRead, p, workspace) : Promise.resolve(undefined),
      mirrorView(ctx, workspace),
      workspaceScope(ctx, p.orgId, workspace.scope),
      workspaceScope(ctx, p.orgId, workspace.program),
      workspace.owner_user_id ? maybe<{ name: string; email: string | null }>(ctx.dbRead, 'select coalesce(display_name, email, subject) as name, email from users where id = $1', [workspace.owner_user_id]) : Promise.resolve(undefined),
      owner ? scopesState(ctx, p).then((s) => s.scopes.map((x) => ({ id: x.id, name: x.name, kind: x.kind }))) : Promise.resolve([]),
      jobActsIn(ctx.dbRead, [workspace.id]),
      layerVersions(ctx.dbRead, p.orgId, workspaceLayer(workspace.id), 5).then((rows) => rows.find((r) => r.state === 'live')),
    ]);
    ctx.log.debug('settings.space', { userId: p.userId, workspace: workspace.slug, owner });
    const code = await spaceCode(ctx.dbRead, workspace.id);
    const fixed = code ? await codeFixed(ctx.dbRead, workspace) : undefined;
    const view = spaceSettingsModel({
      workspace,
      ...(code ? { code: { code, ...(fixed ? { fixed } : {}) } } : {}),
      user: { id: p.userId, admin: overrides(p) },
      workspaces,
      sources,
      publications,
      approvalRequired: (await hubPolicy(ctx, p.orgId)).PUBLICATION_APPROVAL,
      connectorApproval: (await hubPolicy(ctx, p.orgId)).CONNECTOR_APPROVAL,
      activity,
      setup,
      source,
      scopes,
      guestLinks: ctx.config.GUEST_LINKS,
      triage: (jobs.get(workspace.id) ?? []).includes('triage'),
      levels: levelsOf(undefined, spaceSteps(workspace.settings)),
      ...(layer ? { sprout: { text: layer.text, version: layer.version, at: layer.created_at, by: layer.author } } : {}),
      ...(ownerPerson ? { ownerPerson } : {}),
      ...(members ? { members } : {}),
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
