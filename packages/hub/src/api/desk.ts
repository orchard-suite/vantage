/**
 * The Desk over HTTP. What jobs did for a person (VAN-5022): undo or
 * dismiss one act, and say the runs were seen. What is wrong with shipped
 * work (VAN-3135): the plan before a send, and the send. The Desk's
 * buttons and the feedback form call these.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal, who } from './common.ts';
import { badRequest } from '../http.ts';
import { z } from 'zod';
import { feedbackPlan, ROWS_MAX, sendFeedback, type FeedbackRow } from '../desk/feedback.ts';
import { PROBLEM_IDS } from '../desk/feedback-words.ts';
import { dismissAct, look, undoAct } from '../desk/acts.ts';
import { lookAt, undoDelivery, undoPreview } from '../desk/delivery.ts';
import { clearUpkeep, UPKEEP_FORMS } from '../desk/upkeep.ts';
import { randomId } from '../crypto.ts';

/** The rows to clear: every row of the batch, or these alone. A post with no body clears them all. */
const UpkeepBody = z.object({ keys: z.array(z.string().min(1).max(64)).min(1).max(500).optional() }).strict().default({});

export function deskActRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'post', path: '/desk/acts/:act/undo', summary: 'Undo a move or the ticks a job made for you, as your own act: the thing goes back where it came from, the lines open again, or the dropped task stands where it stood (VAN-5022, VAN-3129)', tag: 'jobs', params: ['act'], auth: 'viewer', responses: { '200': 'undone; the answer names where the thing is now', '404': 'not your act', '409': 'already undone or dismissed' } });
  app.post('/desk/acts/:act/undo', async (c) => {
    const p = principal(c);
    return c.json({ state: 'undone', ...(await undoAct(ctx, p, c.req.param('act'), who(p))) });
  });

  reg.add({ method: 'post', path: '/desk/acts/:act/dismiss', summary: 'Dismiss a move a job made for you: it stays as the job left it and leaves your Inbox (VAN-5022)', tag: 'jobs', params: ['act'], auth: 'viewer', responses: { '200': 'dismissed', '404': 'not your act', '409': 'already undone or dismissed' } });
  app.post('/desk/acts/:act/dismiss', async (c) => {
    await dismissAct(ctx, principal(c), c.req.param('act'));
    return c.json({ state: 'dismissed' });
  });

  reg.add({ method: 'post', path: '/desk/upkeep/:form', summary: `Clear one kind of upkeep in one call (VAN-5044 point 3): every row of it in your Inbox's Upkeep tab, each by its own act as yours. form is one of ${UPKEEP_FORMS.join(', ')}: start what is free, close what shipped, give back stopped runs, dismiss what Vantage noticed, or snooze due work. keys clears those alone`, tag: 'desk', params: ['form'], auth: 'viewer', responses: { '200': 'how many cleared, and a line for each that would not', '400': 'not a kind of upkeep' } });
  app.post('/desk/upkeep/:form', async (c) => {
    const { keys } = await body(c, UpkeepBody);
    return c.json(await clearUpkeep(ctx, principal(c), c.req.param('form'), c.req.header('idempotency-key')?.trim() || randomId(), keys));
  });

  reg.add({ method: 'post', path: '/desk/look', summary: 'Say you have seen your job runs: your Inbox lists only later ones (VAN-5022)', tag: 'jobs', auth: 'viewer', responses: { '200': 'kept' } });
  app.post('/desk/look', async (c) => {
    await look(ctx.db, principal(c));
    return c.json({ state: 'seen' });
  });

  reg.add({ method: 'post', path: '/desk/deliveries/:run/look', summary: "Say you opened what a job's run made for you: it is no longer new (VAN-5040)", tag: 'jobs', params: ['run'], auth: 'viewer', responses: { '200': 'kept', '404': 'not your run' } });
  app.post('/desk/deliveries/:run/look', async (c) => {
    await lookAt(ctx, principal(c), c.req.param('run'));
    return c.json({ state: 'seen' });
  });

  reg.add({ method: 'get', path: '/desk/deliveries/:run/undo', summary: "What undoing a whole job run would take back, before it does (VAN-5040)", tag: 'jobs', params: ['run'], auth: 'viewer', responses: { '200': 'the lines it would undo, and whether anything would go back', '404': 'not your run' } });
  app.get('/desk/deliveries/:run/undo', async (c) => c.json(await undoPreview(ctx, principal(c), c.req.param('run'))));

  reg.add({ method: 'post', path: '/desk/deliveries/:run/undo', summary: "Undo a whole job run as your own act: every change it made on items, and each move that can go back (VAN-5040, VAN-5019)", tag: 'jobs', params: ['run'], auth: 'viewer', responses: { '200': 'what it undid', '403': 'not yours to undo', '404': 'not your run' } });
  app.post('/desk/deliveries/:run/undo', async (c) => {
    const p = principal(c);
    return c.json({ state: 'undone', lines: await undoDelivery(ctx, p, c.req.param('run'), who(p), c.req.header('idempotency-key')?.trim() || undefined) });
  });

  reg.add({ method: 'get', path: '/desk/feedback/:item', summary: "What saying something is wrong with your shipped item will do (VAN-3135): the move that reopens it for one problem, and what each new item from it causes for several, each saying whether a run starts", tag: 'desk', params: ['item'], auth: 'viewer', responses: { '200': 'the plan', '400': 'the item has not shipped', '403': 'not its owner' } });
  app.get('/desk/feedback/:item', async (c) => c.json(await feedbackPlan(ctx, principal(c), c.req.param('item'))));

  reg.add({ method: 'post', path: '/desk/feedback/:item', summary: "Say what is wrong with your shipped item, one row for each problem (VAN-3135), as multipart form data: rows, a JSON list of {problem: broken, asked, looks, or other; comment}, and each row's files under file-<row>. One problem reopens it where its kind lets you; several each become a new item that came from it, handed to your agents", tag: 'desk', params: ['item'], auth: 'viewer', responses: { '200': 'what the send did: its way, the items, and a line', '400': 'no rows, a bad row, or the item has not shipped', '403': 'not its owner' } });
  app.post('/desk/feedback/:item', async (c) => {
    const key = c.req.header('idempotency-key')?.trim();
    if (!key || key.length > 200) throw badRequest('a send carries an Idempotency-Key header of at most 200 characters, so a send made twice lands once');
    const form = await c.req.parseBody({ all: true });
    return c.json(await sendFeedback(ctx, principal(c), c.req.param('item'), rowsOf(form), key));
  });

  return app;
}

const Rows = z.array(z.object({ problem: z.enum(PROBLEM_IDS), comment: z.string().max(4000).default('') })).max(ROWS_MAX);

/** The rows of a feedback form: each one's problem, comment, and files. */
function rowsOf(form: Record<string, unknown>): FeedbackRow[] {
  let listed: unknown;
  try {
    listed = JSON.parse(typeof form['rows'] === 'string' ? form['rows'] : '');
  } catch {
    listed = undefined;
  }
  const rows = Rows.safeParse(listed);
  if (!rows.success) throw badRequest(`rows is a JSON list of at most ${ROWS_MAX} {problem: ${PROBLEM_IDS.join(', ')}; comment: at most 4000 characters}`);
  return rows.data.map((r, i) => {
    const sent = form[`file-${i}`];
    return { ...r, files: (Array.isArray(sent) ? sent : [sent]).filter((x): x is File => x instanceof File) };
  });
}
