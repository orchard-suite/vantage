/**
 * Settings, under its one nav (settings-nav.ts): the home that lists every
 * page, the reader's Preferences, Notifications, and Tokens and
 * connections, and each space's settings. The old addresses answer here:
 * /account sends to Tokens and connections.
 */
import { Hono, type Context } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import type { Principal } from '../auth/principal.ts';
import type { AgentSetup } from '../agents.ts';
import type { HomeUser } from './home.ts';
import { isWorkspaceOwner, memberWorkspaces, requireWorkspace } from '../authz.ts';
import { homeDocuments } from './home-data.ts';
import { unauthorized } from '../http.ts';
import { readLayered, readOrgPrefs, type PrefSource } from '../prefs/repo.ts';
import { defaultPrefs, PREF_NAMES, type PrefName } from '../prefs/model.ts';
import { timeZone } from '../day.ts';
import { readerTheme } from '../theme.ts';
import { find } from '../tracking/read.ts';
import { channels } from '../notify/notify.ts';
import { listTokens } from '../auth/tokens.ts';
import { listGrants } from '../auth/oauth.ts';
import { listAgents } from '../auth/agents.ts';
import { delegationRows } from './account-delegations.ts';
import { kindsIn } from '../tracking/kinds.ts';
import { kindSetup } from './work-routes.ts';
import { workspaceActivity, workspaceInvites, workspaceMembers, workspacePublications, workspaceSources } from './workspace-data.ts';
import { workspaceAuthority } from '../governance/workspace-authority.ts';
import { workspaceScope } from '../scopes/outline.ts';
import { mirrorView } from '../workspace-mirror.ts';
import { scopesState } from '../scopes/text.ts';
import { maybe } from '../db/db.ts';
import type { SettingsFrame } from './settings-nav.ts';
import { settingsHomeHtml } from './settings-home.ts';
import { prefsHtml } from './settings-prefs.ts';
import { notifyHtml } from './settings-notify.ts';
import { tokensHtml } from './settings-tokens.ts';
import { jobsHtml } from './jobs.ts';
import { jobsData } from './jobs-data.ts';
import { consented } from '../jobs/install-write.ts';
import { installById } from '../jobs/install.ts';
import { spaceSettingsHtml } from './space-settings.ts';

/** The workspace tabs whose content is a space's settings now, and the section each one opens. */
export const SETTINGS_TABS: Readonly<Record<string, string>> = { members: 'sp-members', connectors: 'sp-connectors', publications: 'sp-pubs', settings: 'sp-general', activity: 'sp-activity' };

export function settingsRoutes(ctx: AppContext, frameUser: (p: Principal) => Promise<HomeUser & { readonly admin: boolean }>, agents: AgentSetup): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  const signedIn = (c: Context<HubEnv>): Principal => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    return p;
  };

  const frame = async (c: Context<HubEnv>, p: Principal): Promise<SettingsFrame> => {
    const workspaces = await memberWorkspaces(ctx.db, p);
    const csrf = c.get('csrf');
    return { nonce: c.get('nonce'), ...(csrf ? { csrf } : {}), user: await frameUser(p), workspaces, documents: await homeDocuments(ctx.dbRead, workspaces, p.userId), agents };
  };

  app.get('/account', (c) => c.redirect('/settings/tokens', 301));

  app.get('/settings', async (c) => {
    const p = signedIn(c);
    return c.html(settingsHomeHtml(await frame(c, p)));
  });

  app.get('/settings/preferences', async (c) => {
    const p = signedIn(c);
    const f = await frame(c, p);
    // An admin may open the organization's defaults instead of their own.
    const org = c.req.query('tier') === 'organization' && p.admin;
    const [layered, orgPrefs, sample, deputies] = await Promise.all([
      readLayered(ctx.dbRead, p.userId),
      org ? readOrgPrefs(ctx.dbRead, p.orgId) : Promise.resolve({}),
      find(ctx, p, { open: true, limit: 2 }),
      ctx.dbRead.query<{ deputy: string; until: string }>(
        "select coalesce(lower(u.email), u.subject) as deputy, to_char(d.until, 'YYYY-MM-DD') as until from deputies d join users u on u.id = d.deputy_id where d.user_id = $1 and d.until >= current_date order by 1",
        [p.userId],
      ),
    ]);
    const spaces = f.workspaces.map((w) => ({ slug: w.slug, name: w.name })).sort((a, b) => a.name.localeCompare(b.name));
    const tier = org
      ? { prefs: { ...defaultPrefs(), ...orgPrefs }, sources: Object.fromEntries(PREF_NAMES.map((n) => [n, n in orgPrefs ? 'organization' : 'default'])) as Record<PrefName, PrefSource> }
      : layered;
    return c.html(prefsHtml({ ...f, tier: org ? 'organization' : 'you', prefs: tier.prefs, sources: tier.sources, hubZone: timeZone(), theme: readerTheme(p), spaces, sample: sample.rows, deputies }));
  });

  app.get('/settings/notifications', async (c) => {
    const p = signedIn(c);
    return c.html(notifyHtml({ ...(await frame(c, p)), channels: await channels(ctx, p.userId) }));
  });

  app.get('/settings/tokens', async (c) => {
    const p = signedIn(c);
    const [f, tokens, connections, actors, delegations] = await Promise.all([frame(c, p), listTokens(ctx.db, p.orgId, p.userId), listGrants(ctx.db, p.userId), listAgents(ctx.db, p.userId), delegationRows(ctx.db, p.orgId, p.userId)]);
    return c.html(tokensHtml({ ...f, subject: p.subject, setup: agents, tokens, connections, actors, delegations }));
  });

  app.get('/settings/jobs', async (c) => {
    const p = signedIn(c);
    const how = c.req.query('graft');
    const consent = how ? { how, reason: c.req.query('reason') ?? '', ...(c.req.query('job') ? { template: c.req.query('job')! } : {}) } : undefined;
    const [f, jobs] = await Promise.all([frame(c, p), jobsData(ctx, p, consent)]);
    return c.html(jobsHtml({ ...f, ...jobs }));
  });

  // The runtime's consent page sends the person back here: granted turns the job on for them, anything else leaves it off and says why.
  app.get('/jobs/:id/consented', async (c) => {
    const p = signedIn(c);
    const id = c.req.param('id');
    const r = await consented(ctx, p, id, c.req.query('seal') ?? '', c.req.query('graft') ?? '', c.req.query('reason') ?? '');
    const template = (await installById(ctx.db, p.orgId, id))?.template ?? '';
    const q = new URLSearchParams({ graft: r.on ? 'granted' : r.how, job: template, ...(r.on ? {} : { reason: r.reason }) });
    return c.redirect(`/settings/jobs?${q.toString()}`, 303);
  });

  app.get('/settings/spaces/:workspace', async (c) => {
    const p = signedIn(c);
    const workspace = await requireWorkspace(ctx.db, p, c.req.param('workspace'), 'viewer');
    const author = workspace.granted === 'author';
    const kinds = await kindsIn(ctx.dbRead, p.orgId, [workspace.id]);
    const owner = isWorkspaceOwner(p, workspace);
    const [f, sources, publications, members, invites, activity, setup, authority, source, scope, program, ownerPerson, scopes] = await Promise.all([
      frame(c, p),
      workspaceSources(ctx, workspace),
      workspacePublications(ctx.db, workspace),
      author ? workspaceMembers(ctx.db, workspace) : Promise.resolve(undefined),
      author ? workspaceInvites(ctx.db, workspace) : Promise.resolve(undefined),
      workspaceActivity(ctx.db, workspace),
      kinds.length ? kindSetup(ctx, p, workspace.slug, kinds) : Promise.resolve([]),
      workspace.kind === 'team' ? workspaceAuthority(ctx.dbRead, p, workspace) : Promise.resolve(undefined),
      mirrorView(ctx, workspace),
      workspaceScope(ctx, p.orgId, workspace.scope),
      workspaceScope(ctx, p.orgId, workspace.program),
      workspace.owner_user_id ? maybe<{ name: string; email: string | null }>(ctx.dbRead, 'select coalesce(display_name, email, subject) as name, email from users where id = $1', [workspace.owner_user_id]) : Promise.resolve(undefined),
      owner ? scopesState(ctx, p).then((s) => s.scopes.map((x) => ({ id: x.id, name: x.name, kind: x.kind }))) : Promise.resolve([]),
    ]);
    ctx.log.debug('settings.space', { userId: p.userId, workspace: workspace.slug, owner });
    return c.html(
      spaceSettingsHtml({
        ...f,
        workspace,
        sources,
        publications,
        approvalRequired: ctx.config.PUBLICATION_APPROVAL,
        connectorApproval: ctx.config.CONNECTOR_APPROVAL,
        activity,
        setup,
        source,
        scopes,
        guestLinks: ctx.config.GUEST_LINKS,
        ...(ownerPerson ? { ownerPerson } : {}),
        ...(members ? { members } : {}),
        ...(invites ? { invites } : {}),
        ...(authority ? { authority } : {}),
        ...(scope ? { scope } : {}),
        ...(program ? { program } : {}),
      }),
    );
  });

  return app;
}
