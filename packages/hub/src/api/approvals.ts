/**
 * Approvals both ways. The catalog's approvals inbox calls the hub to decide
 * one of Vantage's approvals (VAN-3021): as the person who acted, signed in
 * with the token the catalog got in their name, through the same code the
 * hub's own pages and verbs take. And a person on the hub's Desk decides one
 * of another system's (VAN-5013) by running its row action through the
 * catalog, which judges them as itself would.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal } from './common.ts';
import { decideApproval } from '../catalog/approvals.ts';
import { Picture } from '../page-comments/picture.ts';
import { PICTURES_PER_ANSWER } from '../tracking/answer-pictures.ts';
import { decide } from '../desk/approval-card.ts';
import { actOn } from '../catalog/ask.ts';
import { actedOn } from '../catalog/waits.ts';
import { HttpError } from '../http.ts';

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
  const ActBody = z.object({ key: z.string().min(1).max(500), action: z.string().min(1).max(200), inputs: z.record(z.string(), z.union([z.string().max(2_000), z.boolean()])).default({}) }).strict();
  reg.add({ method: 'post', path: '/approvals/act', summary: "Decide an approval that waits on you in another system, from the Inbox (VAN-5013): run one of the row actions the catalog opens to you on its record, for you. A person in the hub's own pages only; an agent names it to its person instead", tag: 'approvals', body: { key: "the record's key in the estate's approvals inbox", action: 'the id of one of its row actions, as the Inbox lists them', inputs: 'the inputs that action asks' }, auth: 'user', responses: { '200': '{ state, message, link? }: failed carries the owning system\'s reason', '403': 'not open to you, or asked by an agent', '404': 'it no longer waits on you' } });
  app.post('/approvals/act', async (c) => {
    const p = principal(c);
    // Only a person decides an approval (VAN-5013): a browser session or the front door, never a token an agent holds.
    if (p.via !== 'session' && p.via !== 'proxy') throw new HttpError(403, 'only your person decides an approval, in the Inbox');
    const b = await body(c, ActBody);
    const acted = await actOn(ctx, p, b.key, b.action, b.inputs);
    // It no longer waits on them: it leaves the copy their pages draw before the answer.
    if (acted.state !== 'failed') await actedOn(ctx, p.orgId, p.userId, b.key);
    return c.json(acted);
  });
  const CardBody = z.object({ question: z.string().min(1).max(600), option: z.string().min(1).max(200), text: z.string().max(4_000).optional(), pictures: z.array(Picture).max(PICTURES_PER_ANSWER).optional() }).strict();
  reg.add({ method: 'post', path: '/approvals/card/:item', summary: 'Answer an approval card on an item (VAN-0014 point 11): the choice picked is the approval itself. It makes the move the choice names, or runs the owning system\'s own action for the reader; text goes with the choice as its note', tag: 'approvals', params: ['item'], body: { question: 'the card, by its id', option: 'the choice, by its label', text: 'words that go with the choice', pictures: 'optional, on a card that says it takes them: pictures that go with the choice, each as POST /me/comments/pictures answered it; they land on the item' } });
  app.post('/approvals/card/:item', async (c) => c.json(await decide(ctx, principal(c), c.req.param('item'), await body(c, CardBody), c.req.header('idempotency-key'))));
  return app;
}
