/**
 * Organization administration: users, teams, workspace lifecycle,
 * publications and connectors across every workspace, retention, jobs,
 * restores. Each path belongs to a room of the roles table (VAN-2034): a
 * read takes whoever reads that room, a change whoever acts in it, and a
 * path no room names is a Platform admin's.
 */
import { adminOffReason, switchedOff, switchOff, turnOn } from '../insights/score.ts';
import { DETECTORS } from '../insights/detectors/index.ts';
import { emptyChanges, emptyFor, writeEmpty } from '../widgets/empty-settings.ts';
import { emptyWords } from '../widgets/empty.ts';
import { feedLags } from '../models/models.ts';
import { renameFor } from '../tracking/roster.ts';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { slug as slugOf } from '@vantage/model';
import type { AppContext } from '../context.ts';
import { importedNames } from '../web/admin-pane/counted.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, Name, principal, Slug, who } from './common.ts';
import { changesPerson, grants, overrides, requirePlatform, requireRoom, ROLE_WORDS, SYSTEM_ROLES, type Room, type SystemRole } from '../roles.ts';
import { deleteWorkspace, restoreWorkspace } from '../workspace-lifecycle.ts';
import { audit } from '../audit.ts';
import { randomId } from '../crypto.ts';
import { badRequest, conflict, forbidden, notFound } from '../http.ts';
import { queueReconcile } from '../indexing/reconcile.ts';
import { maybe } from '../db/db.ts';
import { enqueue, listJobs } from '../worker/jobs.ts';
import { blockedReason, orgPublications, publicationById, setApproval } from '../publishing/repo.ts';
import { publicationJson } from './publications.ts';
import { orgConnectors, setConnectorApproval, sourceById } from '../sources/repo.ts';
import { sourceJson } from './sources.ts';
import { listRestores } from '../restore/restore.ts';
import { addressesOf, personByAddress } from '../auth/people.ts';
import { normalAddress } from '../auth/address.ts';
import { learnAddresses } from '../auth/identity.ts';
import { queueCensus } from '../worker/schedule.ts';
import { windowOf } from '../load/view.ts';
import { flameOf, loadCopy, openingHour } from '../load/kept.ts';
import { loadSignals } from '../load/signals.ts';
import { tally } from '../load/checks.ts';
import { flameBy } from '../load/flame.ts';
import { oneForm } from '../documents/one-form.ts';
import { creditWork } from '../documents/credit.ts';
import { followAdmins, setReportsTo } from '../admin-desk/desk.ts';
import { NoticesSettingSchema, noticesSetting, setNoticesSetting } from '../notify/reach.ts';
import { inSession, setArea } from '../areas/area.ts';
import { rekeyCheck, rekeyDryRun, rekeyPending } from '../tracking/rekey.ts';
import { DEFAULT_WRITING, isDefault, writeWriting, writingSetting } from '../writing/settings.ts';
import { followsDeployment, hubPolicy, HubSettingsSchema, POLICY_KEYS, policyOf, settingsOf } from '../hub-settings.ts';
import { hubSettingsTouches } from '../hub-settings-touches.ts';
import { saveHubSettingsAs } from '../hub-settings-text.ts';

const CHANGED_SINCE = 'it changed since you read it; read it again before you decide';

/** The mark of what the admin read, when their press names one; the body is optional. */
async function readMark(c: Context<HubEnv>): Promise<string | undefined> {
  const sent = z.object({ mark: z.string().max(100).optional() }).safeParse(await c.req.json().catch(() => ({})));
  return sent.success ? sent.data.mark : undefined;
}

export function adminRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  app.use('/admin/*', async (c, next) => {
    const p = c.get('principal');
    const room = roomOf(c.req.path);
    // A person's and a tool's sheet open to whoever looks after a team too, as that team: their own door judges it (admin-pane/open.ts).
    if (c.req.method === 'GET' && /\/admin\/pane\/(person|tool)\/[^/]+$/.test(c.req.path)) principal(c);
    else if (room) requireRoom(p, room, c.req.method === 'GET' ? 'read' : 'act');
    else requirePlatform(p);
    await next();
  });

  reg.add({ method: 'get', path: '/admin/users', summary: "Every person the admin area counts, as users; and as imported, the names that are here only because an issue tracker's import mentioned them", tag: 'admin', auth: 'admin' });
  app.get('/admin/users', async (c) => {
    const p = principal(c);
    const rows = await ctx.db.query('select u.id, u.subject, u.email, u.display_name, u.system_role, u.is_reader, u.can_create_workspaces, u.listener_off, u.disabled_at, u.pending_since, u.created_at, (select a.slug from workspaces a join workspaces h on h.id = a.area_of where h.owner_user_id = u.id and a.disabled_at is null limit 1) as area, coalesce((select array_agg(a.address order by a.learned_at, a.address) from person_addresses a where a.user_id = u.id), array[]::text[]) as addresses from users u where u.org_id = $1 and u.merged_into is null and not u.outside order by u.created_at', [p.orgId]);
    // Whether a person has a restricted area shows to a Platform admin alone (VAN-2039).
    const [shown, out] = [overrides(p) ? rows : rows.map(({ area: _, ...r }) => r), await importedNames(ctx, p.orgId)];
    return c.json({ users: shown.filter((r) => !out.has(String(r['id']))), imported: shown.filter((r) => out.has(String(r['id']))) });
  });

  reg.add({ method: 'patch', path: '/admin/users/:user', summary: 'Disable or enable a user, set their system role (VAN-2034: System reader, System admin, or Platform admin; a System admin grants only System reader and never changes a System admin or a Platform admin), set org reader as a Platform admin (every space opens to them as a viewer, VAN-3081), let them make team spaces, turn their restricted area on or off (VAN-2023: a hidden space only they open, which estate reach never shows), turn the listener on their machines off or on again (ORC-0076: only an admin turns it off), or add addresses they are known by (VAN-3024; an address a pending person holds brings that person in). Disabling expires their guest links; a Platform admin who disables also takes their personal space, and a System admin leaves it for one', tag: 'admin', params: ['user'], body: { disabled: 'true|false', system: 'reader|admin|platform|null', reader: 'true|false', workspaceCreator: 'true|false', area: 'true|false', listener: 'true|false', addresses: '["user@example.com"]' }, auth: 'admin' });
  app.patch('/admin/users/:user', async (c) => {
    const p = principal(c);
    const input = await body(c, z.object({ disabled: z.boolean().optional(), system: z.enum(SYSTEM_ROLES).nullable().optional(), reader: z.boolean().optional(), workspaceCreator: z.boolean().optional(), area: z.boolean().optional(), listener: z.boolean().optional(), addresses: z.array(z.string().refine((a) => normalAddress(a) !== undefined, 'an address is name@domain')).max(20).optional() }));
    const id = c.req.param('user');
    const user = await maybe<{ id: string; system_role: SystemRole | null }>(ctx.db, 'select id, system_role from users where id = $1 and org_id = $2', [id, p.orgId]);
    if (!user) throw notFound('user');
    if (!changesPerson(p, user.system_role)) throw forbidden('only a Platform admin changes a System admin or a Platform admin');
    const may = grants(p);
    const giving = input.system === undefined ? undefined : (input.system ?? user.system_role);
    if (giving && !may.system.includes(giving)) throw forbidden(`a ${ROLE_WORDS[p.system ?? 'reader']} grants only ${may.system.map((r) => ROLE_WORDS[r]).join(', ') || 'no role'}`);
    if ((input.reader !== undefined || input.area !== undefined) && !overrides(p)) throw forbidden('org reader and a restricted area reach content; only a Platform admin grants them');
    await ctx.db.transaction(async (tx) => {
      if (input.system !== undefined) await tx.query('update users set system_role = $2 where id = $1', [id, input.system]);
      if (input.reader !== undefined) await tx.query('update users set is_reader = $2 where id = $1', [id, input.reader]);
      if (input.workspaceCreator !== undefined) await tx.query('update users set can_create_workspaces = $2 where id = $1', [id, input.workspaceCreator]);
      if (input.listener !== undefined) await tx.query('update users set listener_off = $2 where id = $1', [id, !input.listener]);
      if (input.disabled === true) {
        await tx.query('update users set disabled_at = now() where id = $1 and disabled_at is null', [id]);
        await tx.query('update tokens set revoked_at = now() where user_id = $1 and revoked_at is null', [id]);
        const links = await tx.query('update guest_links set revoked_at = now() where created_by = $1 and revoked_at is null returning id', [id]);
        const moved = overrides(p) ? await tx.query("update workspaces set owner_user_id = $2 where owner_user_id = $1 and kind = 'personal' returning id", [id, p.userId]) : [];
        ctx.log.info('admin.user.disabled', { userId: id, guestLinksRevoked: links.length, workspacesTransferred: moved.length, to: p.userId });
      }
      if (input.disabled === false) await tx.query('update users set disabled_at = null where id = $1', [id]);
      if (input.area !== undefined) await setArea(tx, ctx.log, p.orgId, id, input.area);
      if (input.addresses?.length) {
        const learned = await learnAddresses(tx, ctx.log, p.orgId, id, input.addresses, 'admin');
        for (const email of learned) await renameFor(tx, p.orgId, { email });
      }
      // The admins of the hub run its own desk, so a change of who they are reaches it in the same act (VAN-3225).
      if (input.system !== undefined || input.disabled !== undefined) await followAdmins(tx, p.orgId);
      await audit(tx, ctx.log, { orgId: p.orgId, who: who(p), what: 'user.update', surface: p.surface, target: `user:${id}`, details: { ...input } });
    });
    const row = await maybe<Record<string, unknown>>(ctx.db, 'select u.id, u.subject, u.email, u.display_name, u.system_role, u.is_reader, u.can_create_workspaces, u.listener_off, u.disabled_at, u.pending_since, (select a.slug from workspaces a join workspaces h on h.id = a.area_of where h.owner_user_id = u.id and a.disabled_at is null limit 1) as area from users u where u.id = $1', [id]);
    const { area, ...rest } = row ?? {};
    return c.json({ ...rest, ...(overrides(p) ? { area } : {}), addresses: await addressesOf(ctx.db, id) });
  });

  reg.add({ method: 'get', path: '/admin/notices', summary: "Who the organization's notices reach (VAN-6004): only the people named, by address, or everyone when only is null", tag: 'admin', auth: 'admin' });
  app.get('/admin/notices', async (c) => c.json(await noticesSetting(ctx.db, principal(c).orgId)));

  reg.add({ method: 'put', path: '/admin/notices', summary: "Name who the organization's notices reach while it rolls the hub out (VAN-6004): anyone else is neither told in their inbox nor sent anything, and a space's list reaches only its people on this one. only: null reaches everyone again; nothing held back is sent later", tag: 'admin', body: { only: '["person@example.com"] or null' }, auth: 'admin' });
  app.put('/admin/notices', async (c) => {
    const p = principal(c);
    const input = await body(c, NoticesSettingSchema);
    await setNoticesSetting(ctx.db, p.orgId, input);
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'notices.reach', surface: p.surface, target: `org:${p.orgId}`, details: { only: input.only } });
    ctx.log.info('admin.notices.reach', { orgId: p.orgId, limited: input.only !== null, people: input.only?.length ?? 0 });
    return c.json(await noticesSetting(ctx.db, p.orgId));
  });

  reg.add({ method: 'put', path: '/admin/reports', summary: 'Name the space that takes what people report with Tell an admin (VAN-3225): a shared space with a request list that the whole organization may ask in', tag: 'admin', body: { space: 'slug' }, auth: 'admin' });
  app.put('/admin/reports', async (c) => {
    const p = principal(c);
    const { space } = await body(c, z.object({ space: z.string().min(1).max(200) }).strict());
    const now = await setReportsTo(ctx.db, p.orgId, space);
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'reports.to', surface: p.surface, target: `org:${p.orgId}`, details: { space } });
    return c.json(now);
  });

  reg.add({ method: 'get', path: '/admin/teams', summary: 'Teams with their members', tag: 'admin', auth: 'admin' });
  app.get('/admin/teams', async (c) => {
    const p = principal(c);
    const teams = await ctx.db.query<{ id: string }>('select id, name, slug, external_group, created_at from teams where org_id = $1 order by name', [p.orgId]);
    const members = await ctx.db.query<{ team_id: string; user_id: string }>('select team_id, user_id from team_members where org_id = $1', [p.orgId]);
    return c.json({ teams: teams.map((t) => ({ ...t, members: members.filter((m) => m.team_id === t.id).map((m) => m.user_id) })) });
  });

  reg.add({ method: 'post', path: '/admin/teams', summary: 'Create a hub-managed team', tag: 'admin', body: { name: 'display name', slug: 'optional' }, auth: 'admin', responses: { '201': 'created' } });
  app.post('/admin/teams', async (c) => {
    const p = principal(c);
    const input = await body(c, z.object({ name: Name, slug: Slug.optional() }));
    const slug = input.slug ?? slugOf(input.name);
    if (await maybe(ctx.db, 'select id from teams where org_id = $1 and slug = $2', [p.orgId, slug])) throw badRequest(`team slug ${slug} is taken`);
    const id = randomId();
    await ctx.db.transaction(async (tx) => {
      await tx.query('insert into teams (id, org_id, name, slug) values ($1, $2, $3, $4)', [id, p.orgId, input.name, slug]);
      await renameFor(tx, p.orgId, { team: slug });
    });
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'team.create', surface: p.surface, target: `team:${id}`, details: { slug } });
    return c.json({ id, name: input.name, slug, members: [] }, 201);
  });

  reg.add({ method: 'put', path: '/admin/teams/:team/members/:user', summary: 'Add a user to a team', tag: 'admin', params: ['team', 'user'], auth: 'admin', responses: { '204': 'added' } });
  app.put('/admin/teams/:team/members/:user', async (c) => {
    const p = principal(c);
    const team = await maybe(ctx.db, 'select id from teams where id = $1 and org_id = $2', [c.req.param('team'), p.orgId]);
    const user = await maybe(ctx.db, 'select id from users where id = $1 and org_id = $2', [c.req.param('user'), p.orgId]);
    if (!team || !user) throw notFound(team ? 'user' : 'team');
    await ctx.db.query('insert into team_members (org_id, team_id, user_id) values ($1, $2, $3) on conflict do nothing', [p.orgId, c.req.param('team'), c.req.param('user')]);
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'team.member.add', surface: p.surface, target: `team:${c.req.param('team')}`, details: { userId: c.req.param('user') } });
    return c.body(null, 204);
  });

  reg.add({ method: 'delete', path: '/admin/teams/:team/members/:user', summary: 'Remove a user from a team', tag: 'admin', params: ['team', 'user'], auth: 'admin', responses: { '204': 'removed' } });
  app.delete('/admin/teams/:team/members/:user', async (c) => {
    const p = principal(c);
    const rows = await ctx.db.query('delete from team_members where team_id = $1 and user_id = $2 and org_id = $3 returning user_id', [c.req.param('team'), c.req.param('user'), p.orgId]);
    if (!rows.length) throw notFound('membership');
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'team.member.remove', surface: p.surface, target: `team:${c.req.param('team')}`, details: { userId: c.req.param('user') } });
    return c.body(null, 204);
  });

  reg.add({ method: 'post', path: '/admin/workspaces/:workspace/disable', summary: 'Delete a space: out of service now, purged after the grace period unless an admin restores it', tag: 'admin', params: ['workspace'], auth: 'admin' });
  app.post('/admin/workspaces/:workspace/disable', async (c) => {
    const p = principal(c);
    const done = await deleteWorkspace(ctx, p, who(p), c.req.param('workspace'));
    return c.json({ id: done.id, slug: done.slug, status: done.status, disabled: true, purgeAfter: done.purgeAfter });
  });

  reg.add({ method: 'post', path: '/admin/workspaces/:workspace/restore', summary: 'Restore an archived or deleted space as it was: its content, members, grants, and settings, with any purge cancelled (VAN-3077)', tag: 'admin', params: ['workspace'], auth: 'admin' });
  app.post('/admin/workspaces/:workspace/restore', async (c) => {
    const p = principal(c);
    const done = await restoreWorkspace(ctx, p, who(p), c.req.param('workspace'));
    return c.json({ id: done.id, slug: done.slug, status: done.status, disabled: false });
  });

  reg.add({ method: 'get', path: '/admin/publications', summary: 'Every publication in the org, waiting ones first, with its space, document, who set it up, and whether it may run', tag: 'admin', auth: 'admin' });
  app.get('/admin/publications', async (c) => {
    const p = principal(c);
    const [rows, pol] = await Promise.all([orgPublications(ctx.db, p.orgId), hubPolicy(ctx, p.orgId)]);
    return c.json({
      approvalRequired: pol.PUBLICATION_APPROVAL,
      publications: rows.map((r) => ({ ...publicationJson(r, r.source_slug), workspace: r.workspace_slug, workspaceName: r.workspace_name, documentName: r.source_name, createdByName: r.created_by_name, approvalBy: r.approval_by, blocked: blockedReason(r, pol.PUBLICATION_APPROVAL) ?? null })),
    });
  });

  for (const [action, approval] of [['approve', 'approved'], ['stop', 'stopped']] as const) {
    reg.add({ method: 'post', path: `/admin/publications/:publication/${action}`, summary: action === 'approve' ? 'Approve a publication so it may run; also lets a stopped one run again' : 'Stop a publication; it does not run again until an admin approves it', tag: 'admin', params: ['publication'], body: { mark: 'optional: the mark of the publication you read; one that changed since answers 409' }, auth: 'admin' });
    app.post(`/admin/publications/:publication/${action}`, async (c) => {
      const p = principal(c);
      const pub = await publicationById(ctx.db, c.req.param('publication'));
      if (!pub || pub.org_id !== p.orgId) throw notFound('publication');
      if (!(await setApproval(ctx.db, pub.id, approval, p.userId, await readMark(c)))) throw conflict(CHANGED_SINCE);
      await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: `publication.${action}`, surface: p.surface, target: `publication:${pub.id}`, details: { before: pub.approval, target: pub.target, audience: pub.audience } });
      ctx.log.info(`admin.publication.${approval}`, { publicationId: pub.id, before: pub.approval });
      return c.json(publicationJson((await publicationById(ctx.db, pub.id))!));
    });
  }

  reg.add({ method: 'get', path: '/admin/connectors', summary: 'Every connector in the org, waiting ones first, with its space, its OAuth client, who added it, and whether it may push', tag: 'admin', auth: 'admin' });
  app.get('/admin/connectors', async (c) => {
    const p = principal(c);
    const rows = await orgConnectors(ctx.db, p.orgId);
    const on = (await hubPolicy(ctx, p.orgId)).CONNECTOR_APPROVAL;
    return c.json({ approvalRequired: on, connectors: rows.map((r) => ({ ...sourceJson(r, on), workspace: r.workspace_slug, workspaceName: r.workspace_name, createdByName: r.created_by_name, approvalBy: r.approval_by })) });
  });

  for (const [action, approval] of [['approve', 'approved'], ['stop', 'stopped']] as const) {
    reg.add({ method: 'post', path: `/admin/connectors/:connector/${action}`, summary: action === 'approve' ? 'Approve a connector so it may push; also lets a stopped one push again' : 'Stop a connector; it may not push until an admin approves it', tag: 'admin', params: ['connector'], body: { mark: 'optional: the mark of the connector you read; one that changed since answers 409' }, auth: 'admin' });
    app.post(`/admin/connectors/:connector/${action}`, async (c) => {
      const p = principal(c);
      const s = await sourceById(ctx.db, c.req.param('connector'));
      if (!s || s.org_id !== p.orgId) throw notFound('connector');
      if (!(await setConnectorApproval(ctx.db, s.id, approval, p.userId, await readMark(c)))) throw conflict(CHANGED_SINCE);
      await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: `connector.${action}`, surface: p.surface, target: `connector:${s.id}`, details: { before: s.approval, connector: s.connector, clientId: s.client_id, workspaceId: s.workspace_id } });
      ctx.log.info(`admin.connector.${approval}`, { connectorId: s.id, before: s.approval });
      return c.json(sourceJson((await sourceById(ctx.db, s.id))!, (await hubPolicy(ctx, p.orgId)).CONNECTOR_APPROVAL));
    });
  }

  reg.add({ method: 'get', path: '/admin/retention', summary: 'Retention defaults and per-space overrides', tag: 'admin', auth: 'admin' });
  app.get('/admin/retention', async (c) => {
    const p = principal(c);
    const rows = await ctx.db.query<{ slug: string; settings: Record<string, unknown> }>('select slug, settings from workspaces where org_id = $1 order by slug', [p.orgId]);
    const pol = await hubPolicy(ctx, p.orgId);
    return c.json({ defaults: { retentionVersions: pol.RETENTION_VERSIONS, purgeGraceDays: pol.PURGE_GRACE_DAYS, freshnessDays: ctx.config.FRESHNESS_DAYS }, workspaces: rows.map((r) => ({ slug: r.slug, retentionVersions: r.settings['retentionVersions'] ?? null })) });
  });

  reg.add({ method: 'post', path: '/admin/retention/run', summary: 'Queue the cleanup (gc) and the purge now, or only one of them; the Data lifecycle room shows what each would free first', tag: 'admin', body: { what: 'optional: cleanup or purge; both when absent' }, auth: 'admin', responses: { '202': 'queued' } });
  app.post('/admin/retention/run', async (c) => {
    const p = principal(c);
    const { what } = await body(c, z.object({ what: z.enum(['cleanup', 'purge']).optional() }).default({}));
    const gc = what !== 'purge' ? await enqueue(ctx.db, { orgId: p.orgId, kind: 'gc', payload: {} }) : null;
    const purge = what !== 'cleanup' ? await enqueue(ctx.db, { orgId: p.orgId, kind: 'purge', payload: {} }) : null;
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'retention.run', surface: p.surface, target: `org:${p.orgId}`, details: { gc, purge } });
    return c.json({ jobs: { gc, purge } }, 202);
  });

  reg.add({ method: 'post', path: '/admin/insights/run', summary: 'Queue a run of every insight detector now, as the nightly net runs them (VAN-3032): it raises what they find and ends what they no longer find; read its log at /admin/jobs', tag: 'admin', auth: 'admin', responses: { '202': 'queued' } });
  app.post('/admin/insights/run', async (c) => {
    const p = principal(c);
    const job = await enqueue(ctx.db, { orgId: p.orgId, kind: 'insights', payload: { by: 'net' } });
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'insights.run', surface: p.surface, target: `org:${p.orgId}`, details: { job } });
    return c.json({ job }, 202);
  });

  reg.add({ method: 'post', path: '/admin/finders/:finder/on', summary: 'Turn a finder the hub turned off on again (VAN-3195): its score starts over from now', tag: 'admin', params: ['finder'], auth: 'admin', responses: { '404': 'no finder by that id is off' } });
  app.post('/admin/finders/:finder/on', async (c) => {
    const p = principal(c);
    const finder = c.req.param('finder');
    if (!(await turnOn(ctx.db, p.orgId, finder))) throw notFound(`no finder ${finder} is off; GET /insights/finders lists each with its score`);
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'insights.finder.on', surface: p.surface, target: `org:${p.orgId}`, details: { finder } });
    return c.json({ line: `${finder} is on again; its score starts over from now` });
  });

  reg.add({ method: 'post', path: '/admin/finders/:finder/off', summary: 'Turn a finder off (VAN-3195): it raises nothing more, its open findings are dismissed with the reason, and each person who held one is told once; `why` is one sentence the reason carries', tag: 'admin', params: ['finder'], auth: 'admin', responses: { '404': 'no finder by that id runs' } });
  app.post('/admin/finders/:finder/off', async (c) => {
    const p = principal(c);
    const finder = c.req.param('finder');
    const { why } = await body(c, z.object({ why: z.string().trim().max(300).optional() }).default({}));
    const d = DETECTORS.find((x) => x.id === finder);
    if (!d || (await switchedOff(ctx.db, p.orgId)).has(finder)) throw notFound(`no finder ${finder} runs; GET /insights/finders lists each with its score`);
    const closed = await switchOff(ctx, p.orgId, d, adminOffReason(d.about, why));
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'insights.finder.off', surface: p.surface, target: `org:${p.orgId}`, details: { finder, why, closed } });
    return c.json({ line: `${finder} is off; it closed ${closed} open finding${closed === 1 ? '' : 's'}. POST /admin/finders/${finder}/on turns it on again`, closed });
  });

  reg.add({ method: 'get', path: '/admin/jobs', summary: 'Recent jobs with their run logs', tag: 'admin', query: ['limit'], auth: 'admin' });
  app.get('/admin/jobs', async (c) => {
    const p = principal(c);
    return c.json({ jobs: await listJobs(ctx.db, p.orgId, Number(c.req.query('limit') ?? 100)) });
  });

  reg.add({ method: 'get', path: '/admin/load', summary: 'What the hub spent its time on over a window of 24, 168, or 720 hours, and what it holds, with how many checks stand each way and each one that needs a look (VAN-3107); `flame` is one hour of work split down to the statement, the fullest unless `hour` names one, by database time unless `by` is hub or statements. The Health room reads the same', tag: 'admin', query: ['hours', 'hour', 'by'], auth: 'admin' });
  app.get('/admin/load', async (c) => {
    const p = principal(c);
    const [kept, models] = await Promise.all([loadCopy(ctx, p.orgId, windowOf(c.req.query('hours'))), feedLags(ctx.db)]);
    const { checks, ...view } = kept.view;
    const asked = Date.parse(c.req.query('hour') ?? '');
    const hour = Number.isFinite(asked) ? new Date(Math.floor(asked / 3_600_000) * 3_600_000).toISOString() : openingHour(kept);
    // Every check is in the Health room and in the `load` text; this answer holds how they stand and the ones not fine.
    return c.json({ view, checks: tally(checks), signals: loadSignals({ checks }), flame: await flameOf(ctx, kept, flameBy(c.req.query('by')), hour), models });
  });

  reg.add({ method: 'post', path: '/admin/index/reconcile', summary: 'Queue the pass over the search index now (VAN-3084): it counts what the index holds against the database and pushes what is missing or gone. A pass that already waits stands for this one', tag: 'admin', auth: 'admin', responses: { '202': 'the job queued, or null when a pass already waits', '409': 'this hub keeps no search index' } });
  app.post('/admin/index/reconcile', async (c) => {
    const p = principal(c);
    if (!ctx.config.INDEX_TARGET) throw conflict('this hub keeps no search index (INDEX_TARGET is not set)');
    const jobId = await queueReconcile(ctx, p.orgId, { who: who(p) });
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'index.reconcile.queue', surface: p.surface, target: `org:${p.orgId}`, details: { jobId: jobId ?? null } });
    return c.json({ job: jobId ?? null }, 202);
  });

  reg.add({ method: 'put', path: '/admin/load/budgets', summary: 'Set every load budget at once (VAN-3107): calls a caller makes in an hour, item events a source writes in an hour, and items a space holds, each by name or * for every name, with a warn and a limit. Past warn the Health room raises a look; at the limit the hub refuses until the hour turns. A person in the browser is never refused', tag: 'admin', body: { calls: '{"token:abc": {"warn": 5000, "limit": 20000}}', changes: '{"*": {"warn": 10000}}', items: '{"a-workspace": {"limit": 200000}}' }, auth: 'admin' });
  app.put('/admin/load/budgets', async (c) => {
    const p = principal(c);
    const set = await ctx.load.budgets.save(p.orgId, await c.req.json().catch(() => null));
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'load.budgets', surface: p.surface, target: `org:${p.orgId}`, details: { budgets: set } });
    return c.json({ budgets: set });
  });

  reg.add({ method: 'get', path: '/admin/hub-settings', summary: "The hub's own settings (VAN-5048 point 4): whether connectors and publications wait for an admin, how many versions each document keeps, a deleted space's purge grace, and Sprout's caps per turn; follows names the values that still follow the deployment", tag: 'admin', auth: 'admin', responses: { '200': '{ settings, follows }' } });
  app.get('/admin/hub-settings', async (c) => {
    const p = principal(c);
    const [pol, follows] = await Promise.all([hubPolicy(ctx, p.orgId), followsDeployment(ctx.dbRead, p.orgId)]);
    return c.json({ settings: settingsOf(pol), follows });
  });

  reg.add({ method: 'put', path: '/admin/hub-settings', summary: "Set the hub's own settings, every value in place. dry: true saves nothing and answers who the change touches: connectors and publications that stop or start, versions the next cleanup lets go, people Sprout's caps reach. Audited with each value before", tag: 'admin', body: { settings: '{"approvals": {...}, "keeping": {...}, "sprout": {...}} as hub/settings holds it', dry: 'true to see what it touches and save nothing' }, auth: 'admin', responses: { '200': '{ touches: [{ what, line }], changed, message? }' } });
  app.put('/admin/hub-settings', async (c) => {
    const p = principal(c);
    const input = await body(c, z.object({ settings: HubSettingsSchema, dry: z.boolean().optional() }).strict());
    const before = await hubPolicy(ctx, p.orgId);
    const after = { ...before, ...policyOf(input.settings) };
    const touches = await hubSettingsTouches(ctx.dbRead, p.orgId, before, after);
    if (input.dry) return c.json({ touches, changed: POLICY_KEYS.filter((k) => before[k] !== after[k]) });
    const r = await saveHubSettingsAs(ctx, p, input.settings);
    return c.json({ touches, changed: r.changed, message: r.message });
  });

  reg.add({ method: 'get', path: '/admin/writing', summary: "How the organization's work items are written (VAN-3150): the section names, the limits a write is warned past, the rules, and the examples; the guide topic writing-an-item is drawn from them. The house defaults until an admin changes them", tag: 'admin', auth: 'admin' });
  app.get('/admin/writing', async (c) => {
    const w = await writingSetting(ctx.db, principal(c).orgId);
    return c.json({ writing: w, defaults: DEFAULT_WRITING, custom: !isDefault(w) });
  });

  reg.add({ method: 'put', path: '/admin/writing', summary: 'Set how work items are written, all at once (VAN-3150); reset: true goes back to the house defaults. Every write is audited', tag: 'admin', body: { warn: 'true: a write past a limit hears what reads hard', limits: '{"title": 65, "opening": 160, "line": 25}', sections: '{"why": "Why", "out": "Not in this", "agent": "For the agent"}', rules: '["Write for someone outside the team."]', examples: '[{"name": "A small item", "text": "---\\ntitle: ..."}]', reset: 'true for the defaults' }, auth: 'admin' });
  app.put('/admin/writing', async (c) => {
    const p = principal(c);
    return c.json(await writeWriting(ctx, p, await c.req.json().catch(() => null), p.surface));
  });

  reg.add({ method: 'get', path: '/admin/empty', summary: "What each empty spot says (VAN-5066): for every widget kind and home page, what would be there, how it fills, one act, and what a failed read says; the hub's own words with what this estate changed laid over them", tag: 'admin', auth: 'admin' });
  app.get('/admin/empty', async (c) => {
    const orgId = principal(c).orgId;
    return c.json({ words: await emptyFor(ctx.db, orgId), changes: await emptyChanges(ctx.db, orgId), defaults: emptyWords({}) });
  });

  reg.add({ method: 'put', path: '/admin/empty', summary: 'Set what empty spots say, all at once (VAN-5066): each spot names only the words it changes; {} goes back to the hub\'s words. Live at once, and audited', tag: 'admin', body: { goals: '{"what": "Our goals for the year.", "act": {"label": "Ask Sprout", "ask": "Help me set a goal."}}' }, auth: 'admin' });
  app.put('/admin/empty', async (c) => {
    const p = principal(c);
    return c.json(await writeEmpty(ctx, p, await c.req.json().catch(() => null), p.surface));
  });

  reg.add({ method: 'post', path: '/admin/load/census', summary: 'Count what the hub holds now, as it does each night (VAN-3107): the database and its tables, data by space and source, the file store, and cleanup; the Health room reads it once the job ends', tag: 'admin', auth: 'admin', responses: { '202': 'queued' } });
  app.post('/admin/load/census', async (c) => {
    const p = principal(c);
    const job = await queueCensus(ctx, `now:${new Date().toISOString().slice(0, 16)}`);
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'load.census', surface: p.surface, target: `org:${p.orgId}`, details: { job } });
    return c.json({ job }, 202);
  });

  reg.add({ method: 'post', path: '/admin/one-form', summary: 'Move every document that still mixes forms to one form each (VAN-3110): each page and each deck a diagram carries becomes a document of its own beside it, and old links, comments, and guest links follow. A dry run, the default, only lists what would move', tag: 'admin', body: { dryRun: 'default true; false moves them', workspace: 'optional: only this space' }, auth: 'admin', responses: { '200': 'each mixed document with the documents its pages and decks become; one whose move failed says why and is left as it was' } });
  app.post('/admin/one-form', async (c) => {
    const p = principal(c);
    const input = await body(c, z.object({ dryRun: z.boolean().default(true), workspace: z.string().min(1).optional() }));
    return c.json(await oneForm(ctx, { orgId: p.orgId, userId: p.userId, who: who(p), surface: p.surface, inSession: inSession(p), principal: p }, input));
  });

  reg.add({ method: 'post', path: '/admin/credit', summary: "Credit cleaned-up work to its author (VAN-3185): every save one person ran on a space's documents, and each document they made, is credited to the person whose work it is. Who ran each save stays in its history and the audit log. A dry run, the default, only lists what would change", tag: 'admin', body: { workspace: 'the space, by slug', documents: 'optional: only these documents, by slug', from: 'optional: whose saves move, by address; the caller when left out', to: "whose work it is, by address", dryRun: 'default true; false credits them' }, auth: 'admin', responses: { '200': 'each document that changes, with how many saves and whether it was made by the one credited away' } });
  app.post('/admin/credit', async (c) => {
    const p = principal(c);
    requirePlatform(p);
    const input = await body(c, z.object({ workspace: z.string().min(1), documents: z.array(z.string().min(1)).max(500).optional(), from: z.string().min(1).optional(), to: z.string().min(1), dryRun: z.boolean().default(true) }));
    const from = input.from ? await personByAddress(ctx.db, p.orgId, input.from) : p.userId;
    const to = await personByAddress(ctx.db, p.orgId, input.to);
    if (!from) throw notFound(`nobody here is ${input.from}`);
    if (!to) throw notFound(`nobody here is ${input.to}`);
    if (from === to) throw badRequest('from and to are the same person');
    return c.json({ dryRun: input.dryRun, credited: await creditWork(ctx, p, who(p), p.surface, { workspace: input.workspace, documents: input.documents, from, to, dryRun: input.dryRun }) });
  });

  reg.add({ method: 'post', path: '/admin/rekey', summary: "Move every item to its space's key code (VAN-3144): a kind that kept numbers of its own gives its items to its space's series, each old key still finds its item, and a space that mirrors a tracker is left alone; a dry run (the default) lists, per space, the code it takes and each old key beside its new one, and moves nothing; a real run queues one job per space", tag: 'admin', body: { dryRun: 'true (default) to list what would move' }, auth: 'admin' });
  app.post('/admin/rekey', async (c) => {
    const p = principal(c);
    const input = await body(c, z.object({ dryRun: z.boolean().default(true) }));
    if (input.dryRun) return c.json({ dryRun: true, ...(await rekeyDryRun(ctx.db, p.orgId)) });
    const spaces = await rekeyPending(ctx.db, p.orgId);
    for (const workspace of spaces) await enqueue(ctx.db, { orgId: p.orgId, kind: 'rekey', payload: { workspace }, dedupeKey: `rekey:${workspace}` });
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'items.rekey', surface: p.surface, target: `org:${p.orgId}`, details: { spaces: spaces.length } });
    return c.json({ dryRun: false, queued: spaces.length }, 202);
  });

  reg.add({ method: 'get', path: '/admin/rekey', summary: "Check the move to space key codes (VAN-3144): how many items there are, how many keys items gave up, each old key that no longer finds its item (wrong), old keys a rename ended on purpose by taking their code again (ended), keys two items share (twice), and the spaces still to move (pending)", tag: 'admin', auth: 'admin' });
  app.get('/admin/rekey', async (c) => c.json(await rekeyCheck(ctx.db, principal(c).orgId)));

  reg.add({ method: 'get', path: '/admin/restores', summary: 'Every restore this hub has been through, newest first: the backup, its tables and rows, and whether the database held the same rows once loaded', tag: 'admin', auth: 'admin' });
  app.get('/admin/restores', async (c) => c.json(await listRestores(ctx.dbRead)));

  return app;
}

/** Each admin path's room, by its first segment past /admin; a path none names is a Platform admin's. */
const ROOM_OF: Readonly<Record<string, Room>> = {
  users: 'people',
  workspaces: 'workspaces',
  publications: 'connectors',
  connectors: 'connectors',
  retention: 'data',
  restores: 'data',
  pane: 'people',
  insights: 'health',
  finders: 'friction',
  jobs: 'health',
  load: 'health',
  index: 'health',
  'hub-settings': 'hub',
  writing: 'hub',
  notices: 'hub',
  sprout: 'sprout',
  'sprout-settings': 'sprout',
  'sprout-use.csv': 'sprout',
};

function roomOf(path: string): Room | undefined {
  const rest = path.slice(path.indexOf('/admin/') + '/admin/'.length).split('/');
  if (rest[0] === 'load' && rest[1] === 'budgets') return 'money';
  return ROOM_OF[rest[0] ?? ''];
}
