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
import { badRequest, forbidden } from '../http.ts';
import { can, requireRoom } from '../roles.ts';
import { LIVE_CURRENCY, putBudget, type Subject } from '../tracking/budget.ts';
import { SPACE_SPANS } from '../tracking/space-budget.ts';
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
  stamp: z.string().min(1).max(40).nullable().optional(),
  anchor: z.enum(['start', 'end']).optional(),
  days: z.number().int().min(0).max(3_650).optional(),
};
const MakeBody = z.object({ delegation: z.number().int().min(1), ...Terms }).strict();
const ActBody = z.union([z.object({ change: z.object(Terms).strict() }).strict(), z.object({ pause: z.literal(true) }).strict(), z.object({ resume: z.literal(true) }).strict(), z.object({ end: z.literal(true) }).strict()]);
const UndoBody = z.object({ positions: z.array(z.number().int().min(1)).max(200).optional(), preview: z.boolean().optional(), key: z.string().max(200).optional() }).strict();
const BudgetsBody = z.object({ text: z.string().max(20_000) }).strict();
const Limit = { amount: z.number().positive().max(1_000_000_000).nullable(), currency: z.string().regex(/^[A-Z]{3}$/).default('USD') };
/** A workspace's limit on what agents spend building there, in US dollars, a span at a time; null lifts it, and one left out stays. */
const SpaceLimit = z.object({ space: z.string().min(1).max(200), day: Limit.amount.optional(), month: Limit.amount.optional() }).strict();
const LimitsBody = z.object({ spaces: z.array(SpaceLimit).max(1000).optional(), house: z.object(Limit).strict().optional(), people: z.array(z.object({ person: z.string().min(1).max(100), ...Limit }).strict()).max(500).optional() }).strict();

const json = (r: Routine): Record<string, unknown> => ({ number: r.number, name: r.name, trigger: r.trigger, handout: r.handout, pack: r.pack, note: r.note, stamp: r.stamp, state: routineState(r), madeAt: r.madeAt, endedAt: r.endedAt });

const number = (raw: string): number => {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) throw badRequest('a delegation job is named by its number');
  return n;
};

export function routineRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'get', path: '/routines', summary: 'Delegation jobs on delegations the caller granted or their agents hold (every one for an admin), newest first', tag: 'routines', query: ['limit'] });
  app.get('/routines', async (c) => {
    const p = principal(c);
    const { rows, total } = await routinesFor(ctx.db, p.orgId, p.userId, can(p, 'people', 'read'), Number(c.req.query('limit') ?? 50));
    return c.json({ routines: rows.map(json), total });
  });

  reg.add({ method: 'post', path: '/routines', summary: "Make a delegation job on a standing delegation (VAN-3054): the trigger that sets its agent to work (moved, delegated, event, or schedule) and how it hands items to runs; the delegation's grantor makes it", tag: 'routines', body: { delegation: 'delegation number', name: 'name', on: 'moved|delegated|event|schedule', kind: "a kind's address (moved)", to: 'state (moved)', events: 'item event types (event)', query: 'item query (event, schedule)', cron: 'five fields (schedule)', handout: HANDOUTS.join('|'), pack: 'items a run (pack)', stamp: 'a starter to stamp when it fires, in place of an agent run (VAN-0007)', anchor: 'start|end of the copy', days: 'days after the fire the anchor falls', note: 'why' }, responses: { '201': 'made' } });
  app.post('/routines', async (c) => c.json(json(await makeRoutine(ctx, principal(c), await body(c, MakeBody))), 201));

  reg.add({ method: 'get', path: '/routines/:routine', summary: 'One delegation job, with its text and the runs it fired, newest first', tag: 'routines' });
  app.get('/routines/:routine', async (c) => {
    const p = principal(c);
    const n = number(c.req.param('routine'));
    const r = await readRoutine(ctx, p, n);
    return c.json({ ...json(r.routine), delegation: (await readableRoutine(ctx, p, n)).standing.number, text: r.text, runs: await routineRuns(ctx, p, n) });
  });

  reg.add({ method: 'patch', path: '/routines/:routine', summary: 'Change a delegation job\'s terms ({change}), or pause, resume, or end it', tag: 'routines', body: { change: 'terms', pause: 'true', resume: 'true', end: 'true' } });
  app.patch('/routines/:routine', async (c) => {
    const r = await actOnRoutine(ctx, principal(c), number(c.req.param('routine')), await body(c, ActBody));
    return c.json({ ...json(r.routine), changed: r.changed });
  });

  reg.add({ method: 'get', path: '/budgets', summary: 'The budgets on agents and delegation jobs the caller may read, as text, with what each used in its window', tag: 'routines' });
  app.get('/budgets', async (c) => c.json({ text: await readBudgets(ctx, principal(c)) }));

  reg.add({ method: 'put', path: '/budgets', summary: 'Set the budgets a text names, and lift each one the caller may set that it leaves out', tag: 'routines', body: { text: 'the budgets text' } });
  app.put('/budgets', async (c) => c.json(await writeBudgets(ctx, principal(c), (await body(c, BudgetsBody)).text)));

  reg.add({ method: 'put', path: '/admin/limits', summary: "Set or lift the monthly money limits an admin keeps on agents: the house's cap on every agent together, each person's limit on all their agents together, and what agents may spend building in each space, a day and a month, where * is the limit a space with none of its own gets. An amount of null lifts one; a run past one is stopped where an agent's own budget stops it", tag: 'routines', auth: 'admin', body: { house: '{ amount: number | null, currency: "USD" }', people: '[{ person: <user id>, amount: number | null, currency: "USD" }]', spaces: '[{ space: <slug> | "*", day?: US dollars | null, month?: US dollars | null }]' }, responses: { '200': '{ saved }', '403': 'not an admin' } });
  app.put('/admin/limits', async (c) => {
    const p = requireRoom(principal(c), 'money', 'act');
    if (p.agent || p.module || p.connector) throw forbidden('a limit on agents is set by an admin in person');
    const b = await body(c, LimitsBody);
    const ids = new Set((await ctx.db.query<{ id: string }>('select id from users where org_id = $1 and id = any($2::text[])', [p.orgId, (b.people ?? []).map((x) => x.person)])).map((r) => r.id));
    const unknown = (b.people ?? []).find((x) => !ids.has(x.person));
    if (unknown) throw badRequest(`${unknown.person} is nobody in this organization`);
    const spaces = b.spaces ?? [];
    const found = new Map((await ctx.db.query<{ id: string; slug: string }>('select id, slug from workspaces where org_id = $1 and slug = any($2::text[])', [p.orgId, spaces.map((x) => x.space)])).map((r) => [r.slug, r.id]));
    const missing = spaces.find((x) => x.space !== '*' && !found.has(x.space));
    if (missing) throw badRequest(`${missing.space} is no space of this organization`);
    const put = (subject: Subject, l: { amount: number | null; currency: string }): Promise<void> => putBudget(ctx.db, p.orgId, l.amount === null ? { subject, measure: 'money', amount: null } : { subject, measure: 'money', amount: l.amount, currency: l.currency, span: 'month', setBy: p.userId });
    if (b.house) await put({ house: true }, b.house);
    for (const x of b.people ?? []) await put({ person: x.person }, x);
    for (const x of spaces)
      for (const span of SPACE_SPANS) {
        const amount = x[span];
        const subject = { space: x.space === '*' ? '*' : found.get(x.space)! };
        if (amount !== undefined) await putBudget(ctx.db, p.orgId, amount === null ? { subject, measure: 'money', amount, span } : { subject, measure: 'money', amount, currency: LIVE_CURRENCY, span, setBy: p.userId });
      }
    ctx.log.info('limits.saved', { userId: p.userId, house: b.house !== undefined, people: b.people?.length ?? 0, spaces: spaces.length });
    return c.json({ saved: (b.house ? 1 : 0) + (b.people?.length ?? 0) + spaces.length });
  });

  reg.add({ method: 'post', path: '/runs/:run/undo', summary: "Take back what a run changed (VAN-3054): each change a new event that reverses it; one someone changed since is left unless named by position; preview says what it would do", tag: 'routines', body: { positions: 'event positions', preview: 'true', key: 'idempotency key' } });
  app.post('/runs/:run/undo', async (c) => {
    const b = await body(c, UndoBody);
    return c.json(await undoRun(ctx, principal(c), c.req.param('run'), { positions: b.positions, preview: b.preview }, b.key));
  });

  return app;
}
