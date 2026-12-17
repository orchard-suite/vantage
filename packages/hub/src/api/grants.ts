/**
 * Act grants over HTTP: a person lists the acts they granted their agents,
 * with what was done under each, grants one, and revokes one at once. Only
 * the person, signed in by their own hand, grants or revokes (grants/write.ts).
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal } from './common.ts';
import { badRequest } from '../http.ts';
import { GRANT_ACTS, GRANT_WORDS } from '../grants/acts.ts';
import { grantUses, type Grant } from '../grants/store.ts';
import { grantAct, myGrants, revokeGrant } from '../grants/write.ts';

const GrantBody = z.object({ act: z.enum(GRANT_ACTS), agent: z.string().min(1).max(200).optional(), note: z.string().max(500).optional() }).strict();

const json = (g: Grant): Record<string, unknown> => ({ number: g.number, act: g.act, words: GRANT_WORDS[g.act], agent: g.agentId, state: g.revokedAt ? 'revoked' : 'in force', grantedAt: g.grantedAt, revokedAt: g.revokedAt, uses: g.uses, usedAt: g.usedAt });

const number = (raw: string): number => {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) throw badRequest('a grant is named by its number');
  return n;
};

export function grantRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'get', path: '/grants', summary: 'The acts the caller granted their agents, in force first, each with what was last done under it', tag: 'delegations' });
  app.get('/grants', async (c) => {
    const grants = await myGrants(ctx, principal(c));
    return c.json({ grants: await Promise.all(grants.map(async (g) => ({ ...json(g), done: await grantUses(ctx.dbRead, g.id, 5) }))) });
  });

  reg.add({ method: 'post', path: '/grants', summary: `Grant your agents one act the hub keeps for people, once: from then they take it, and each time is written down. Only you, signed in, grant it. Acts: ${GRANT_ACTS.join(', ')}`, tag: 'delegations', body: { act: GRANT_ACTS.join('|'), agent: 'one of your agents, by id or name; absent for every agent acting for you', note: 'why' }, responses: { '201': 'granted', '200': 'it was granted already' } });
  app.post('/grants', async (c) => {
    const r = await grantAct(ctx, principal(c), await body(c, GrantBody));
    return c.json({ ...json(r.grant), changed: r.changed }, r.changed ? 201 : 200);
  });

  reg.add({ method: 'delete', path: '/grants/:grant', summary: 'Revoke a grant now: your agents take the act no more', tag: 'delegations' });
  app.delete('/grants/:grant', async (c) => {
    const r = await revokeGrant(ctx, principal(c), number(c.req.param('grant')));
    return c.json({ ...json(r.grant), changed: r.changed });
  });

  return app;
}
