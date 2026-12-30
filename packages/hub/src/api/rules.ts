/** A person's part in a kind's rules (VAN-3176): pressing one that waits for a press, and turning on again one the hub stopped. The rules themselves are saved with the kind's document. */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal } from './common.ts';
import { requireWorkspaceById } from '../authz.ts';
import { requireLead } from '../leads.ts';
import { HttpError, notFound } from '../http.ts';
import { kindNamed } from '../tracking/kinds.ts';
import { pressRule, restartRule } from '../tracking/rule-pass.ts';

const PressBody = z.object({ rule: z.string().min(1).max(80) }).strict();

export function ruleRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'post', path: '/items/:item/rule', summary: "Press one of the kind's rules on an item (VAN-3176): its acts run at once, as the rule, and the history names who pressed it. 409 says what must hold first, or the act that was refused", tag: 'items', params: ['item'], auth: 'author', body: { rule: 'its id in the kind' } });
  app.post('/items/:item/rule', async (c) => c.json(await pressRule(ctx, principal(c), c.req.param('item'), (await body(c, PressBody)).rule, c.req.header('idempotency-key'))));

  reg.add({ method: 'post', path: '/kinds/:kind/rules/:rule/start', summary: 'Turn on again a rule the hub stopped after it failed again and again (VAN-3176); it runs on what happens from now. Leads of the space only', tag: 'items', params: ['kind', 'rule'], auth: 'author' });
  app.post('/kinds/:kind/rules/:rule/start', async (c) => {
    const p = principal(c);
    const kind = await kindNamed(ctx.db, p.orgId, c.req.param('kind'));
    if (!kind) throw notFound('kind');
    await requireLead(ctx.db, p, await requireWorkspaceById(ctx.db, p, kind.workspace_id, 'author'), 'rules');
    const rule = c.req.param('rule');
    if (!(await restartRule(ctx.db, kind.id, rule))) throw new HttpError(409, `${kind.name} has no stopped rule ${rule}`);
    ctx.log.info('rule.restarted', { kind: kind.address, rule, by: p.userId });
    return c.json({ rule });
  });

  return app;
}
