/** Personal and automation tokens for the caller, the apps they connected by signing in, and the agents acting for them. */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal, who } from './common.ts';
import { createToken, listTokens, publicToken, revokeToken } from '../auth/tokens.ts';
import { mayCreateTeamWorkspace, memberWorkspaces, readsEstate, requireWorkspace } from '../authz.ts';
import { audit } from '../audit.ts';
import { listGrants, revokeGrant } from '../auth/oauth.ts';
import { agentLabel, createAgent, keepAgent, listAgents, renameAgent, revokeAgent } from '../auth/agents.ts';
import { forbidden, notFound } from '../http.ts';
import { can, requireRoom } from '../roles.ts';
import { endsPlan, setTokenEnd, setTokenEnds, tokenEnds } from '../auth/token-ends.ts';
import type { Principal, TokenScope } from '../auth/principal.ts';
import { areaOf } from '../areas/area.ts';
import { READER_THEMES, readerTheme, setReaderTheme } from '../theme.ts';
import { CHANNELS, DEFAULT_CHANNEL, NOTIFICATION_KINDS, channels, setChannels } from '../notify/notify.ts';
import { overrides } from '../roles.ts';

/** The workspace an automation token names to reach every workspace its maker is a member of (VAN-2014). */
const EVERY_WORKSPACE = '*';
/** The workspace a Platform admin's or an org reader's viewer token names to read every workspace in the organization, at org reader reach (VAN-3081). */
const ESTATE = 'estate';
/** The workspace a Platform admin's token for a job template's agent names to reach every workspace that template is installed in (VAN-3106). */
const INSTALLS = 'installs';
/** The most workspaces one token names; past this, every workspace (*) is the scope. */
const MAX_WORKSPACES = 50;

/** The caller's own restricted area, by slug, when they have one: a person's alone, never a machine's or a view as another's. */
async function ownArea(ctx: AppContext, p: Principal): Promise<{ area?: string }> {
  if (p.token?.kind === 'automation' || p.connector || p.viewAs) return {};
  const area = await areaOf(ctx.db, p.orgId, p.userId);
  return area && !area.disabled_at ? { area: area.slug } : {};
}

export function tokenRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'get', path: '/me', summary: 'The caller: user, role (admin, and reader for an org reader), whether they may make team spaces, teams, surface, the look they picked (system, light, or dark), and the CSRF token for cookie sessions', tag: 'auth' });
  app.get('/me', async (c) => {
    const p = principal(c);
    return c.json({ userId: p.userId, subject: p.subject, admin: overrides(p), ...(p.system ? { system: p.system } : {}), reader: p.reader === true, canCreateWorkspaces: await mayCreateTeamWorkspace(ctx.db, ctx.config.TEAM_WORKSPACES, p), theme: readerTheme(p), teams: p.teamIds, via: p.via, token: p.token ? { id: p.token.id, kind: p.token.kind, scope: p.token.scope } : null, agent: p.agent ?? null, ...(await ownArea(ctx, p)), ...(c.get('csrf') ? { csrf: c.get('csrf') } : {}) });
  });

  reg.add({ method: 'put', path: '/me/theme', summary: 'Pick the look of the hub pages and the viewer for the caller, on every device: system follows their system setting', tag: 'auth', body: { theme: 'system|light|dark' } });
  app.put('/me/theme', async (c) => {
    const p = principal(c);
    if (p.connector || p.token?.kind === 'automation') throw forbidden('only a person has a look');
    const { theme } = await body(c, z.object({ theme: z.enum(READER_THEMES) }));
    await setReaderTheme(ctx.db, p.userId, theme);
    ctx.log.info('me.theme', { userId: p.userId, theme });
    return c.json({ theme });
  });

  reg.add({ method: 'get', path: '/me/notifications', summary: "Each kind of notification's channel for the caller (VAN-6003): email through Dispatch, the inbox alone, or off; and each kind's default, email only for what an admin must handle (VAN-6007)", tag: 'auth' });
  app.get('/me/notifications', async (c) => c.json({ channels: await channels(ctx, principal(c).userId), defaults: DEFAULT_CHANNEL }));

  reg.add({ method: 'put', path: '/me/notifications', summary: 'Change the channel of the kinds named for the caller (VAN-6003); a kind left out keeps its channel, and a space still chooses its own kinds and routes', tag: 'auth', body: { channels: `{ <kind>: ${CHANNELS.join(' | ')} }, kinds ${NOTIFICATION_KINDS.join(', ')}` } });
  app.put('/me/notifications', async (c) => {
    const p = principal(c);
    if (p.connector || p.token?.kind === 'automation' || p.module) throw forbidden('only a person picks what they hear');
    const { channels: picks } = await body(c, z.object({ channels: z.partialRecord(z.enum(NOTIFICATION_KINDS), z.enum(CHANNELS)) }).strict());
    const set = await setChannels(ctx, p.userId, picks);
    ctx.log.info('me.notifications', { userId: p.userId, changed: Object.keys(picks).length });
    return c.json({ channels: set });
  });

  reg.add({ method: 'get', path: '/tokens', summary: 'Tokens the caller owns (admins: every token in the org with ?all=true)', tag: 'tokens', query: ['all'] });
  app.get('/tokens', async (c) => {
    const p = principal(c);
    const all = c.req.query('all') === 'true' && can(p, 'keys', 'read');
    return c.json({ tokens: (await listTokens(ctx.db, p.orgId, all ? null : p.userId)).map(publicToken) });
  });

  reg.add({ method: 'post', path: '/tokens', summary: 'Create a personal token, or an automation token scoped to one space (space), a set (spaces), or every space the caller may open (space *; for an org reader, every space in the org), or for a Platform admin or an org reader a viewer token over the whole estate at org reader reach (space estate), or for a Platform admin a token for a job template\'s agent that reaches every space the template is installed in (space installs, with agent the template\'s name; VAN-3106), at one role that never passes the caller\'s own there; a viewer token for more than one space never writes (VAN-2014); with agent, the automation token signs in a new agent acting for the caller (VAN-2009), so what it does reads as that agent; the secret is returned once', tag: 'tokens', body: { name: 'label', kind: 'personal|automation', workspace: "slug, * for every space the caller is a member of, estate for every space as a viewer (automation; Platform admins and org readers), or installs for every space the agent's job template is installed in (automation with agent; Platform admins)", workspaces: 'slugs, in place of space (automation)', role: 'viewer|author (automation)', agent: "optional (automation): the name of the agent it signs in, such as a service's own name", expiresInDays: 'optional' }, responses: { '201': 'created with token' } });
  app.post('/tokens', async (c) => {
    const p = principal(c);
    if (p.via === 'token' && p.token?.kind !== 'personal') throw forbidden('only a person or a personal token may mint tokens');
    const input = await body(c, z.object({ name: z.string().min(1).max(100), kind: z.enum(['personal', 'automation']).default('personal'), workspace: z.string().optional(), workspaces: z.array(z.string().min(1)).min(1).max(MAX_WORKSPACES).optional(), role: z.enum(['viewer', 'author']).optional(), agent: z.string().min(1).max(120).optional(), expiresInDays: z.number().int().min(1).max(3650).optional() }));
    // No end named takes the hub's default end, when it has one.
    const expiresAt = input.expiresInDays ? new Date(Date.now() + input.expiresInDays * 86_400_000) : undefined;
    let scope: TokenScope = {};
    if (input.kind === 'automation') {
      if (!input.role || (input.workspace === undefined) === (input.workspaces === undefined)) throw forbidden('automation tokens need a role and either space (a slug, or * for every space you are a member of) or spaces');
      const role = input.role;
      if (input.workspaces) {
        // Checked against the maker's own library, the same reach the token is held to when it calls.
        const mine = new Map((await memberWorkspaces(ctx.db, p)).map((w) => [w.slug, w]));
        const ids = [...new Set(input.workspaces)].map((slug) => {
          const ws = mine.get(slug);
          if (!ws) throw notFound(`space ${slug}`);
          if (role === 'author' && ws.role !== 'author') throw forbidden(`author role required in ${slug}`);
          return ws.id;
        });
        scope = { workspaceIds: ids, role };
      } else if (input.workspace === EVERY_WORKSPACE) {
        scope = { reach: 'maker', role };
      } else if (input.workspace === INSTALLS) {
        if (!overrides(p)) throw forbidden("a token over a job template's installs is for Platform admins");
        if (input.agent === undefined) throw forbidden("a token over a job template's installs signs in that template's agent: name it as agent, the template's name");
        scope = { reach: 'installs', role };
      } else if (input.workspace === ESTATE) {
        if (!readsEstate(p)) throw forbidden('a token over the whole estate is for Platform admins and org readers; * reaches every space you are a member of');
        if (role !== 'viewer') throw forbidden('a token over the whole estate reads and never writes; make it a viewer');
        scope = { reach: 'estate', role };
      } else {
        scope = { workspaceId: (await requireWorkspace(ctx.db, p, input.workspace!, role)).id, role };
      }
    }
    // An agent is signed in only by an automation token, so a service's own agent reaches no further than the workspaces and role its job names.
    if (input.agent !== undefined && input.kind !== 'automation') throw forbidden('only an automation token signs in an agent; name its space and role');
    const agent = input.agent !== undefined ? await createAgent(ctx.db, { orgId: p.orgId, userId: p.userId, name: input.agent, client: 'token' }) : undefined;
    const { row, plaintext } = await createToken(ctx.db, { orgId: p.orgId, userId: p.userId, kind: input.kind, scope, name: input.name, ...(expiresAt ? { expiresAt } : {}), agentId: agent?.id ?? null });
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'token.create', surface: p.surface, target: `user:${p.userId}`, details: { tokenId: row.id, kind: input.kind, scope, ...(agent ? { agentId: agent.id } : {}) } });
    return c.json({ ...publicToken(row), token: plaintext }, 201);
  });

  reg.add({ method: 'delete', path: '/tokens/:token', summary: 'Revoke a token', tag: 'tokens', params: ['token'], responses: { '204': 'revoked' } });
  app.delete('/tokens/:token', async (c) => {
    const p = principal(c);
    const ok = await revokeToken(ctx.db, p.orgId, c.req.param('token'), overrides(p) ? null : p.userId);
    if (!ok) throw notFound('token');
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'token.revoke', surface: p.surface, target: `user:${p.userId}`, details: { tokenId: c.req.param('token') } });
    return c.body(null, 204);
  });

  reg.add({ method: 'patch', path: '/tokens/:token', summary: "Set or clear a token's end date; its maker, or an admin, whose change the maker is told of", tag: 'tokens', params: ['token'], body: { ends: 'YYYY-MM-DD, or null for never' }, responses: { '200': '{ id, name, ends, told }' } });
  app.patch('/tokens/:token', async (c) => {
    const input = await body(c, z.object({ ends: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable() }));
    const r = await setTokenEnd(ctx, principal(c), c.req.param('token'), input.ends);
    if (!r) throw notFound('token');
    return c.json(r);
  });

  reg.add({ method: 'get', path: '/admin/token-ends', summary: 'How long a new token lives on this hub, in days (null for never), and whether job tokens keep no end', tag: 'tokens', auth: 'admin' });
  app.get('/admin/token-ends', async (c) => c.json(await tokenEnds(ctx.db, requireRoom(principal(c), 'keys', 'read').orgId)));

  reg.add({ method: 'post', path: '/admin/token-ends', summary: "Set how long a new token lives; every live token that never ends takes that end too, and each maker is told. A dry run (the default) answers which tokens take the date and which makers are told, and changes nothing", tag: 'tokens', body: { days: 'days, or null for never', keepJobs: "true to leave a job's tokens with no end", dryRun: 'default true' }, auth: 'admin', responses: { '200': '{ days, ends, tokens, makers, kept }' } });
  app.post('/admin/token-ends', async (c) => {
    const p = requireRoom(principal(c), 'keys', 'act');
    const input = await body(c, z.object({ days: z.number().int().min(1).max(3650).nullable(), keepJobs: z.boolean().default(false), dryRun: z.boolean().default(true) }));
    const ask = { days: input.days, keepJobs: input.keepJobs };
    return c.json({ dryRun: input.dryRun, ...(input.dryRun ? await endsPlan(ctx.db, p.orgId, p.userId, ask) : await setTokenEnds(ctx, p, ask)) });
  });

  reg.add({ method: 'get', path: '/connections', summary: 'Apps the caller connected by signing in through the hub (an agent such as Claude), with when each was last used', tag: 'tokens' });
  app.get('/connections', async (c) => {
    const p = principal(c);
    return c.json({ connections: (await listGrants(ctx.db, p.userId)).map((g) => ({ id: g.id, name: g.client_name, createdAt: g.created_at, lastUsedAt: g.last_used_at })) });
  });

  reg.add({ method: 'delete', path: '/connections/:connection', summary: 'Disconnect an app: its access ends now and it must ask again', tag: 'tokens', params: ['connection'], responses: { '204': 'disconnected' } });
  app.delete('/connections/:connection', async (c) => {
    const p = principal(c);
    const ok = await revokeGrant(ctx.db, p.orgId, c.req.param('connection'), overrides(p) ? null : p.userId);
    if (!ok) throw notFound('connection');
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'connection.revoke', surface: p.surface, target: `user:${p.userId}`, details: { grantId: c.req.param('connection') } });
    return c.body(null, 204);
  });

  reg.add({ method: 'get', path: '/agents', summary: 'The agents acting for the caller (VAN-2009): each with its name, client, host, when it connected, and when it last called the hub', tag: 'tokens' });
  app.get('/agents', async (c) => {
    const p = principal(c);
    return c.json({ agents: (await listAgents(ctx.db, p.userId)).map((a) => ({ id: a.id, name: a.name, label: agentLabel(a), client: a.client, host: a.host, createdAt: a.created_at, lastUsedAt: a.last_used_at })) });
  });

  reg.add({ method: 'patch', path: '/agents/:agent', summary: 'Rename an agent, so people read a name and not an app id (its person or an admin), or keep one the Agents page offers to remove (its person)', tag: 'tokens', params: ['agent'], body: { name: 'the name people read', keep: 'true, in place of a name: the page offers to remove it no more' }, responses: { '200': '{ id, name, label }, or { id, kept } for keep' } });
  app.patch('/agents/:agent', async (c) => {
    const p = principal(c);
    const input = await body(c, z.union([z.object({ keep: z.literal(true) }).strict(), z.object({ name: z.string().trim().min(1).max(120) })]));
    if ('keep' in input) {
      const id = c.req.param('agent');
      if (!(await keepAgent(ctx.db, p.orgId, id, p.userId))) throw notFound('agent');
      await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'agent.keep', surface: p.surface, target: `agent:${id}` });
      return c.json({ id, kept: true });
    }
    const a = await renameAgent(ctx.db, p.orgId, c.req.param('agent'), input.name, overrides(p) ? null : p.userId);
    if (!a) throw notFound('agent');
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'agent.rename', surface: p.surface, target: `agent:${a.id}`, details: { name: a.name } });
    return c.json({ id: a.id, name: a.name, label: agentLabel(a) });
  });

  reg.add({ method: 'delete', path: '/agents/:agent', summary: 'Disconnect an agent: its tokens and grants end now, and it must sign in again', tag: 'tokens', params: ['agent'], responses: { '204': 'disconnected' } });
  app.delete('/agents/:agent', async (c) => {
    const p = principal(c);
    const ok = await revokeAgent(ctx.db, p.orgId, c.req.param('agent'), overrides(p) ? null : p.userId);
    if (!ok) throw notFound('agent');
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'agent.revoke', surface: p.surface, target: `user:${p.userId}`, details: { agentId: c.req.param('agent') } });
    return c.body(null, 204);
  });

  return app;
}
