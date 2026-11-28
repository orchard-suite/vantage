/**
 * The catalog's approvals inbox calls this to decide one of Vantage's
 * approvals (VAN-3021): as the person who acted, signed in with the token
 * the catalog got in their name, through the same code the hub's own pages
 * and verbs take.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal } from './common.ts';
import { decideApproval } from '../catalog/approvals.ts';

const DecideBody = z
  .object({
    key: z.string().min(1).max(300),
    decision: z.enum(['approve', 'decline']),
    note: z.string().max(2_000).optional(),
    ruling: z.string().max(40).optional(),
  })
  .strict();

export function approvalRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  reg.add({ method: 'post', path: '/approvals/decide', summary: "Decide one of Vantage's approvals from the catalog's inbox, as the person who acted: accept or decline a proposal, grant or refuse an exception, rule on a conflict (approve with a ruling and a note), publish an edition, or pass a review", tag: 'approvals', body: { key: 'vantage/<organization>/<proposal|exception|conflict|edition|review>/<ref>', decision: 'approve or decline', note: 'why; a decline and a ruling need one', ruling: 'for a conflict: change, narrow, or exception' }, auth: 'user', responses: { '200': '{ message }', '400': 'not one of this organization, or the act refuses it', '403': 'not one who may decide it' } });
  app.post('/approvals/decide', async (c) => {
    const b = await body(c, DecideBody);
    // The catalog renders an empty input as an empty string.
    const message = await decideApproval(ctx, principal(c), b.key, { decision: b.decision, note: b.note || undefined, ruling: b.ruling || undefined });
    return c.json({ message });
  });
  return app;
}
