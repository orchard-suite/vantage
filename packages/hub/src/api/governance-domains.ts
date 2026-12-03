/**
 * The governance the hub keeps over HTTP (VAN-3091): the tree with each
 * topic hand-off and rules_from link and the history of changes; a batch
 * of changes, with a dry run that names the lines and editions it moves;
 * and the undo of one batch. The Governance screen calls the same code.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal } from './common.ts';
import { GovernanceChangeSchema } from '../scopes/governance.ts';
import { changeGovernance, governanceView, undoGovernance } from '../scopes/governance-write.ts';

const ChangesBody = z.object({ changes: z.array(GovernanceChangeSchema).min(1).max(200), dry_run: z.boolean().default(false) }).strict();
const UndoBody = z.object({ batch: z.string().min(1), dry_run: z.boolean().default(false) }).strict();
const ANSWER = '{ status: saved | unchanged | dry run, batch?, changes: [words], moves: [{ scope, edition, added: [ref], removed: [ref] }], editions }';

export function governanceDomainRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'get', path: '/governance/domains', summary: 'The governance the hub keeps: each scope with the topics it hands out (owner, steward, name, applies) and where it takes house lines from (rules_from), every change as a batch, newest first, and the scopes the caller may change. Admins, org readers, and stewards', tag: 'governance', auth: 'user', responses: { '200': '{ scopes: [{ id, name, kind, parent?, rulesFrom?, topics }], history: [{ batch, at, by, changes, undoes? }], governs: [scope] }', '403': 'not an admin, an org reader, or a steward' } });
  app.get('/governance/domains', async (c) => c.json(await governanceView(ctx, principal(c))));

  reg.add({ method: 'post', path: '/governance/domains/changes', summary: 'Change topic hand-offs and rules_from links in one batch. With dry_run, answer the lines that would come into or leave each scope and the editions that would change, and keep nothing. An admin changes any; a steward, their scope and those under it', tag: 'governance', auth: 'user', body: { changes: "[{ what: topic, scope, topic, grant: { owner | workspace, steward?, name?, applies? } | null } | { what: rules_from, scope, from: scope | null }]", dry_run: 'false' }, responses: { '200': ANSWER } });
  app.post('/governance/domains/changes', async (c) => {
    const p = principal(c);
    const input = await body(c, ChangesBody);
    return c.json(await changeGovernance(ctx, p, input.changes, p.surface, { dryRun: input.dry_run }));
  });

  reg.add({ method: 'post', path: '/governance/domains/undo', summary: 'Undo one batch: every setting it touched goes back to what it held before, as a new batch. With dry_run, answer what it would move', tag: 'governance', auth: 'user', body: { batch: 'the batch id', dry_run: 'false' }, responses: { '200': ANSWER, '404': 'no such batch' } });
  app.post('/governance/domains/undo', async (c) => {
    const p = principal(c);
    const input = await body(c, UndoBody);
    return c.json(await undoGovernance(ctx, p, input.batch, p.surface, { dryRun: input.dry_run }));
  });
  return app;
}
