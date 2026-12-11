/**
 * Standing delegations over HTTP (VAN-2010): list the ones the caller
 * granted or their agents hold, grant one, read one with what was done
 * under it, change its terms, and revoke one at once. The text verbs and Tokens and connections
 * call the same service.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal } from './common.ts';
import { badRequest } from '../http.ts';
import { POLICY_ACTS, standingsFor, standingState, type Standing } from '../tracking/standing.ts';
import { changeStanding, grantStanding, revokeStanding } from '../tracking/standing-write.ts';
import { readStanding, standingActs } from '../tracking/standing-text.ts';
import { can } from '../roles.ts';

const GrantBody = z
  .object({
    agent: z.string().min(1).max(200),
    scope: z.string().min(1).max(200).optional(),
    kind: z.string().min(1).max(12).optional(),
    policy: z.array(z.enum(POLICY_ACTS)).min(1).max(POLICY_ACTS.length),
    never: z.array(z.enum(POLICY_ACTS)).max(POLICY_ACTS.length).optional(),
    ends: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    quiet: z.number().int().min(1).max(365).optional(),
    note: z.string().max(2_000).optional(),
  })
  .strict();

const ChangeBody = z
  .object({
    policy: z.array(z.enum(POLICY_ACTS)).min(1).max(POLICY_ACTS.length),
    never: z.array(z.enum(POLICY_ACTS)).max(POLICY_ACTS.length).optional(),
    ends: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    quiet: z.number().int().min(1).max(365).optional(),
  })
  .strict();

const json = (s: Standing): Record<string, unknown> => ({ number: s.number, id: s.id, agent: s.agentId, for: s.agentUser, grantedBy: s.grantedBy, over: s.over, policy: s.policy, never: s.never, quiet: s.quietDays, ends: s.ends, state: standingState(s), grantedAt: s.grantedAt, revokedAt: s.revokedAt });

const number = (raw: string): number => {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) throw badRequest('a delegation is named by its number');
  return n;
};

export function delegationRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'get', path: '/delegations', summary: 'Standing delegations the caller granted or their agents hold (every one for an admin), newest first', tag: 'delegations', query: ['limit'] });
  app.get('/delegations', async (c) => {
    const p = principal(c);
    const { rows, total } = await standingsFor(ctx.db, p.orgId, p.userId, can(p, 'people', 'read'), Number(c.req.query('limit') ?? 50));
    return c.json({ delegations: rows.map(json), total });
  });

  reg.add({ method: 'post', path: '/delegations', summary: "Grant one agent a standing delegation over a scope (and those under it) or a kind, with a policy of the acts it may take alone, until an end date (VAN-2010); the scope's steward or the kind's owner grants", tag: 'delegations', body: { agent: 'agent id or name', scope: 'scope id', kind: "a kind's address", policy: POLICY_ACTS.join('|'), ends: 'YYYY-MM-DD', quiet: 'days before close', note: 'why' }, responses: { '201': 'granted' } });
  app.post('/delegations', async (c) => {
    const s = await grantStanding(ctx, principal(c), await body(c, GrantBody));
    return c.json(json(s), 201);
  });

  reg.add({ method: 'get', path: '/delegations/:delegation', summary: 'One standing delegation, with its text', tag: 'delegations' });
  app.get('/delegations/:delegation', async (c) => {
    const r = await readStanding(ctx, principal(c), number(c.req.param('delegation')));
    return c.json({ ...json(r.standing), text: r.text });
  });

  reg.add({ method: 'get', path: '/delegations/:delegation/acts', summary: 'What the agent did under a delegation, newest first, a page at a time', tag: 'delegations', query: ['before'] });
  app.get('/delegations/:delegation/acts', async (c) => {
    const before = c.req.query('before');
    return c.json({ acts: await standingActs(ctx, principal(c), number(c.req.param('delegation')), before ? Number(before) : undefined) });
  });

  reg.add({ method: 'patch', path: '/delegations/:delegation', summary: 'Change the terms of a delegation in force: the acts its agent takes alone (policy), the acts it never takes, not even in a proposal (never), its last day, and its quiet days; every other act it asks first', tag: 'delegations', body: { policy: POLICY_ACTS.join('|'), never: POLICY_ACTS.join('|'), ends: 'YYYY-MM-DD', quiet: 'days before close' } });
  app.patch('/delegations/:delegation', async (c) => {
    const r = await changeStanding(ctx, principal(c), number(c.req.param('delegation')), await body(c, ChangeBody));
    return c.json({ ...json(r.standing), changed: r.changed });
  });

  reg.add({ method: 'delete', path: '/delegations/:delegation', summary: 'Revoke a standing delegation now: its agent acts under it no more', tag: 'delegations' });
  app.delete('/delegations/:delegation', async (c) => {
    const r = await revokeStanding(ctx, principal(c), number(c.req.param('delegation')));
    return c.json({ ...json(r.standing), changed: r.changed });
  });

  return app;
}
