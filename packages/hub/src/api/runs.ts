/**
 * Runs over HTTP (VAN-3074): the same text the text space answers at
 * `runs/<scope>` and `runs/<run>`, so a module, a person, and an agent
 * read one answer. `w` names a window for a scope, `events` reads a run's
 * events on from a position.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { principal } from './common.ts';
import { runsThing } from '../tracking/runs-text.ts';
import { leftOf } from '../tracking/left.ts';
import { z } from 'zod';
import { body } from './common.ts';
import { beat, endRun } from '../tracking/liveness.ts';
import { resumeRun, steerRun, stopRun, STEER_MAX } from '../floor/control.ts';

const SteerBody = z.object({ text: z.string().min(1).max(STEER_MAX) }).strict();

/** Where the bridge's session stood in git when it beat (VAN-3080). */
const BeatBody = z.object({
  facts: z
    .object({ repository: z.string().max(300).optional(), branch: z.string().max(200).optional(), commit: z.string().max(64).optional(), uncommitted: z.number().int().min(0).max(1_000_000).optional() })
    .strict()
    .optional(),
}).strict();

export function runRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  reg.add({ method: 'get', path: '/runs/:id', summary: "Agent runs as text (VAN-3074). A scope id or a workspace slug answers its runs in a window (~ every workspace the caller may open; estate every workspace, for org admins and org readers, VAN-3081), newest first, a page of twenty, naming the window before and after and the read that goes on; w=day:YYYY-MM-DD or week:YYYY-MM-DD names the window (today by default), with ,before:<instant> to read on and mine, for the caller's own runs alone. A run's id answers the run whole: hand-out, agent, machine, items with size, time taken, release, and proof, items filed, and events with claim renewals folded; events=<position> reads its events on", tag: 'items', params: ['id'], query: ['w', 'events'], auth: 'user', responses: { '200': '{ address, text }' } });
  app.get('/runs/:id', async (c) => {
    const id = c.req.param('id');
    const events = c.req.query('events');
    const part = events !== undefined ? `events@${events}` : c.req.query('w') || undefined;
    return c.json({ address: `runs/${id}${part ? `#${part}` : ''}`, text: await runsThing(ctx, principal(c), id, part) });
  });
  reg.add({ method: 'get', path: '/runs/:id/left', summary: "What is left of a run's hand-out (VAN-3131), for its own person: the open pieces whose turn is the run's (next), those that wait on other pieces of it (after), and those whose turn is a person's or another run's (person), each with why. A parent brings its open parts and an item the open items it waits on, unless they answer to another owner. A run with no hand-out answers empty lists", tag: 'items', params: ['id'], auth: 'user', responses: { '200': '{ handout?, next, after, person, more }' } });
  app.get('/runs/:id/left', async (c) => c.json(await leftOf(ctx, principal(c), c.req.param('id'))));
  reg.add({ method: 'post', path: '/runs/beat', summary: "A bridged run's beat (VAN-3080): the run the run header names is alive, with where its session stands in git. It renews the run's half-spent claims, and when the run was lost it takes back each claim nobody took. Answers the items taken back and those another run took, and what people said and did to the run since its beat before: notes on the items it claims (heard), steps a person finished that an item it claims waits on (done, VAN-3139), stops (stopped), and a resume (resumed)", tag: 'items', auth: 'user', responses: { '200': '{ back, taken, heard?, done?, stopped?, resumed? }' } });
  app.post('/runs/beat', async (c) => c.json(await beat(ctx, principal(c), (await body(c, BeatBody)).facts)));
  reg.add({ method: 'post', path: '/runs/end', summary: "Ends the run the run header names, as its session closes (VAN-3080): each claim it holds ends as exited, and the people its items name hear of work left open", tag: 'items', auth: 'user', responses: { '200': '{ released }' } });
  app.post('/runs/end', async (c) => c.json(await endRun(ctx, principal(c))));
  // A person's acts on a run from the Floor (VAN-5017): each is the hub's own write on the run's items, and the run hears it on its next beat.
  reg.add({ method: 'post', path: '/runs/:run/stop', summary: "Stop an agent's run: every claim it holds ends as stopped, and its next change to those items is refused. The run's person stops it; anyone else must write the item", tag: 'floor', params: ['run'], auth: 'user', responses: { '200': '{ stopped }' } });
  app.post('/runs/:run/stop', async (c) => c.json(await stopRun(ctx, principal(c), c.req.param('run'))));
  reg.add({ method: 'post', path: '/runs/:run/resume', summary: 'Resume a run a person stopped, while it still beats: it may claim those items again, and hears so on its next beat', tag: 'floor', params: ['run'], auth: 'user', responses: { '200': '{ items }' } });
  app.post('/runs/:run/resume', async (c) => c.json(await resumeRun(ctx, principal(c), c.req.param('run'))));
  reg.add({ method: 'post', path: '/runs/:run/steer', summary: 'Steer a run with a line: a note on the item it works now, which it hears on its next beat', tag: 'floor', params: ['run'], body: { text: 'what the run should know' }, auth: 'user', responses: { '200': '{ status, line, key }' } });
  app.post('/runs/:run/steer', async (c) => c.json(await steerRun(ctx, principal(c), c.req.param('run'), (await body(c, SteerBody)).text)));
  return app;
}
