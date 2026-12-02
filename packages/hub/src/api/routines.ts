/**
 * Routines, budgets, and undo over HTTP (VAN-3054): list, make, read, and
 * change routines; read and set budgets; and take back what a run changed.
 * The text verbs and the hub's pages call the same service.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal } from './common.ts';
import { badRequest } from '../http.ts';
import { HANDOUTS, routinesFor, routineState, type Routine } from '../tracking/routine.ts';
import { actOnRoutine, makeRoutine, readableRoutine } from '../tracking/routine-write.ts';
import { readRoutine, routineRuns } from '../tracking/routine-text.ts';
import { readBudgets, writeBudgets } from '../tracking/budget-text.ts';
import { undoRun } from '../tracking/undo.ts';

const Terms = {
  name: z.string().min(1).max(120).optional(),
  on: z.enum(['moved', 'delegated', 'event', 'schedule']).optional(),
  kind: z.string().min(1).max(12).optional(),
  to: z.string().min(1).max(80).optional(),
  events: z.array(z.string().min(1).max(40)).max(20).optional(),
  query: z.string().max(2_000).optional(),
  cron: z.string().max(120).optional(),
  handout: z.enum(HANDOUTS as [string, ...string[]]).optional(),
  pack: z.number().int().min(1).max(50).optional(),
  note: z.string().max(2_000).optional(),
};
const MakeBody = z.object({ delegation: z.number().int().min(1), ...Terms }).strict();
const ActBody = z.union([z.object({ change: z.object(Terms).strict() }).strict(), z.object({ pause: z.literal(true) }).strict(), z.object({ resume: z.literal(true) }).strict(), z.object({ end: z.literal(true) }).strict()]);
const UndoBody = z.object({ positions: z.array(z.number().int().min(1)).max(200).optional(), preview: z.boolean().optional(), key: z.string().max(200).optional() }).strict();
const BudgetsBody = z.object({ text: z.string().max(20_000) }).strict();

const json = (r: Routine): Record<string, unknown> => ({ number: r.number, name: r.name, trigger: r.trigger, handout: r.handout, pack: r.pack, note: r.note, state: routineState(r), madeAt: r.madeAt, endedAt: r.endedAt });

const number = (raw: string): number => {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) throw badRequest('a routine is named by its number');
  return n;
};

export function routineRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'get', path: '/routines', summary: 'Routines on delegations the caller granted or their agents hold (every one for an admin), newest first', tag: 'routines', query: ['limit'] });
  app.get('/routines', async (c) => {
    const p = principal(c);
    const { rows, total } = await routinesFor(ctx.db, p.orgId, p.userId, p.admin, Number(c.req.query('limit') ?? 50));
    return c.json({ routines: rows.map(json), total });
  });

  reg.add({ method: 'post', path: '/routines', summary: "Make a routine on a standing delegation (VAN-3054): the trigger that sets its agent to work (moved, delegated, event, or schedule) and how it hands items to runs; the delegation's grantor makes it", tag: 'routines', body: { delegation: 'delegation number', name: 'name', on: 'moved|delegated|event|schedule', kind: 'kind prefix (moved)', to: 'state (moved)', events: 'item event types (event)', query: 'item query (event, schedule)', cron: 'five fields (schedule)', handout: HANDOUTS.join('|'), pack: 'items a run (pack)', note: 'why' }, responses: { '201': 'made' } });
  app.post('/routines', async (c) => c.json(json(await makeRoutine(ctx, principal(c), await body(c, MakeBody))), 201));

  reg.add({ method: 'get', path: '/routines/:routine', summary: 'One routine, with its text and the runs it fired, newest first', tag: 'routines' });
  app.get('/routines/:routine', async (c) => {
    const p = principal(c);
    const n = number(c.req.param('routine'));
    const r = await readRoutine(ctx, p, n);
    return c.json({ ...json(r.routine), delegation: (await readableRoutine(ctx, p, n)).standing.number, text: r.text, runs: await routineRuns(ctx, p, n) });
  });

  reg.add({ method: 'patch', path: '/routines/:routine', summary: 'Change a routine\'s terms ({change}), or pause, resume, or end it', tag: 'routines', body: { change: 'terms', pause: 'true', resume: 'true', end: 'true' } });
  app.patch('/routines/:routine', async (c) => {
    const r = await actOnRoutine(ctx, principal(c), number(c.req.param('routine')), await body(c, ActBody));
    return c.json({ ...json(r.routine), changed: r.changed });
  });

  reg.add({ method: 'get', path: '/budgets', summary: 'The budgets on agents and routines the caller may read, as text, with what each used in its window', tag: 'routines' });
  app.get('/budgets', async (c) => c.json({ text: await readBudgets(ctx, principal(c)) }));

  reg.add({ method: 'put', path: '/budgets', summary: 'Set the budgets a text names, and lift each one the caller may set that it leaves out', tag: 'routines', body: { text: 'the budgets text' } });
  app.put('/budgets', async (c) => c.json(await writeBudgets(ctx, principal(c), (await body(c, BudgetsBody)).text)));

  reg.add({ method: 'post', path: '/runs/:run/undo', summary: "Take back what a run changed (VAN-3054): each change a new event that reverses it; one someone changed since is left unless named by position; preview says what it would do", tag: 'routines', body: { positions: 'event positions', preview: 'true', key: 'idempotency key' } });
  app.post('/runs/:run/undo', async (c) => {
    const b = await body(c, UndoBody);
    return c.json(await undoRun(ctx, principal(c), c.req.param('run'), { positions: b.positions, preview: b.preview }, b.key));
  });

  return app;
}
