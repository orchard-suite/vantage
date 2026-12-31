/**
 * Approvals both ways. The catalog's approvals inbox calls the hub to decide
 * one of Vantage's approvals (VAN-3021): as the person who acted, signed in
 * with the token the catalog got in their name, through the same code the
 * hub's own pages and verbs take. And a person on the hub's Desk decides one
 * of another system's (VAN-5013) by running its row action through the
 * catalog, which judges them as itself would. A person who reads one, here
 * or on the page of the system that owns it, asks Sprout to explain it.
 */
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal } from './common.ts';
import { decideApproval } from '../catalog/approvals.ts';
import { Picture } from '../page-comments/picture.ts';
import { PICTURES_PER_ANSWER } from '../tracking/answer-pictures.ts';
import { explainApproval, explainAsked } from '../desk/approval-explain.ts';
import { decide } from '../desk/approval-card.ts';
import { actOn } from '../catalog/ask.ts';
import { PlannedSchema } from '../catalog/reason-parts.ts';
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

/** The most a change told from another system weighs: the longest plan it keeps, without each thing's own text. */
const CHANGE_MAX = 4 * 1024 * 1024;
const ExplainBody = z
  .object({
    key: z.string().min(1).max(500),
    press: z.boolean().default(true),
    page: z.string().url().max(2_000).optional(),
    change: z.object({ title: z.string().min(1).max(500), why: z.string().max(2_000).optional(), asker: z.string().max(300).optional(), work: z.array(z.string().min(1).max(500)).max(20).default([]), planned: PlannedSchema.refine((p) => p.items.length <= 2_000, 'a plan of at most 2,000 things') }).strict().optional(),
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
  reg.add({
    method: 'post',
    path: '/approvals/explain',
    summary: "Explain with Sprout, on an approval that carries a plan: what the change does, what goes away, and why it was asked, then what a yes and a no each lead to. The hub's own page names the approval alone. The system that owns it asks as the person signed in there and tells the change as its page shows it to them; the hub adds the story of the work behind it, as that person may see it. While the facts hold, everyone who sees the same ones gets the same words, with no model call. Else Sprout writes them in a few seconds, metered to the person, and GET with the ask reads them. With press: false it never calls a model, and says only whether words that still hold are kept. A person's press only",
    tag: 'approvals',
    body: { key: "the record's key in the estate's approvals inbox", press: 'optional: false reads what is kept and writes nothing', page: 'with change: the address of its page there, for Ask Sprout more', change: "from the system that owns it: { title, why?, asker?, work?: [the names whoever asked gave the work], planned: what the run will do, as the record's own plan says it }; left out, the hub reads its own copy of what waits on the caller" },
    auth: 'user',
    responses: { '200': 'said and at, or ask: the write to wait on, or neither with press: false; and more, where the reader asks Sprout more', '403': 'asked by an agent, or an admin turned Sprout off for this person', '404': 'this hub has no Sprout, or no such change waits on the caller' },
  });
  app.post('/approvals/explain', bodyLimit({ maxSize: CHANGE_MAX }), async (c) => {
    const b = await body(c, ExplainBody);
    return c.json(await explainApproval(ctx, principal(c), b.key, { press: b.press, ...(b.page ? { page: b.page } : {}), ...(b.change ? { change: { key: b.key, ...b.change } } : {}) }));
  });
  reg.add({ method: 'get', path: '/approvals/explain/:ask', summary: 'How one write of an approval explanation stands, by the ask the press answered. It never calls a model', tag: 'approvals', params: ['ask'], auth: 'user', responses: { '200': 'said and at, or ask while it is written, or failed' } });
  app.get('/approvals/explain/:ask', async (c) => c.json(await explainAsked(ctx, principal(c), c.req.param('ask'))));
  const CardBody = z.object({ question: z.string().min(1).max(600), option: z.string().min(1).max(200), text: z.string().max(4_000).optional(), pictures: z.array(Picture).max(PICTURES_PER_ANSWER).optional() }).strict();
  reg.add({ method: 'post', path: '/approvals/card/:item', summary: 'Answer an approval card on an item (VAN-0014 point 11): the choice picked is the approval itself. It makes the move the choice names, or runs the owning system\'s own action for the reader; text goes with the choice as its note', tag: 'approvals', params: ['item'], body: { question: 'the card, by its id', option: 'the choice, by its label', text: 'words that go with the choice', pictures: 'optional, on a card that says it takes them: pictures that go with the choice, each as POST /me/comments/pictures answered it; they land on the item' } });
  app.post('/approvals/card/:item', async (c) => c.json(await decide(ctx, principal(c), c.req.param('item'), await body(c, CardBody), c.req.header('idempotency-key'))));
  return app;
}
