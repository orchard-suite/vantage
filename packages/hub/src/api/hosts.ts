/**
 * A person's own machines as hosts, over HTTP (ORC-0077). The person
 * names a machine, and the listener on it holds a line to the hub: the
 * hub's commands come down as server-sent events, and what the host says
 * goes up as lines. Both are the host contract's frames, one to a line
 * (`docs/host-contract.md`); this is only how they travel. Every route
 * acts as the signed-in person, so a machine carries only its own person's
 * conversations, and a line is refused once an admin turns hosts off. The
 * shared host's line is the same two routes for every person's
 * conversations, held only by the hub's own runtime, Graft.
 */
import { HUB_TAKES } from '@vantage/host/contract';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { forbidden } from '../http.ts';
import { eventStream } from '../sprout/routes.ts';
import { commandsAfter, hostSaid } from '../sprout/hosted.ts';
import { hostLine } from '../sprout/hosted-line.ts';
import { heldHost, hostsOf, MACHINE_MAX, nameHost, personOf, sharedLine, unnameHost, type HostKey, type Line } from '../sprout/hosts.ts';
import { isRunner } from '../jobs/view.ts';
import type { HubEnv } from '../web/env.ts';
import { body, principal } from './common.ts';
import type { OpenApiRegistry } from './openapi.ts';

/** The most lines one request carries up, and the longest line: a tool's output is cut by the host well under it. */
const LINES_MAX = 2000;
const LINE_MAX = 2_000_000;
const FramesBody = z.object({ lines: z.array(z.string().max(LINE_MAX)).max(LINES_MAX) }).strict();

/** The caller's own machine: a person, never an admin viewing as them, a connector, or a module. */
function machineOf(c: Context<HubEnv>): HostKey {
  const p = principal(c);
  if (p.viewAs || p.connector || p.module || p.mirror) throw forbidden('a host is its own person\'s: only they name it and hold its line');
  const machine = (c.req.param('machine') ?? '').trim();
  if (machine === '' || machine.length > MACHINE_MAX) throw forbidden('name the machine');
  return { orgId: p.orgId, userId: p.userId, machine };
}

export function hostRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  /** A line's commands as server-sent events: every one not yet answered, then each as it is put. */
  const frames = (c: Context<HubEnv>, key: Line): Response | Promise<Response> => {
    let sent = 0;
    return eventStream(c, ctx, async (write, end) => {
      // One reader at a time: a notice that lands while a read runs reads again after it.
      let reading = false;
      let again = false;
      const push = async (): Promise<void> => {
        if (reading) {
          again = true;
          return;
        }
        reading = true;
        try {
          do {
            again = false;
            for (;;) {
              const rows = await commandsAfter(ctx.db, key, sent);
              for (const r of rows) write(`id: ${r.row}\ndata: ${r.frame}\n\n`);
              sent = rows.at(-1)?.row ?? sent;
              if (rows.length === 0) break;
            }
          } while (again);
        } finally {
          reading = false;
        }
      };
      // Listen first, then read: a command put between the two is read either way, and never twice.
      const unlisten = await ctx.db.listen(hostLine(key), () => void push().catch(end));
      await push();
      return unlisten;
    });
  };
  /** The shared host's line: only the hub's own runtime holds it, for its organization. */
  const shared = async (c: Context<HubEnv>): Promise<Line> => {
    const p = principal(c);
    if (!(await isRunner(ctx, p))) throw forbidden("only the hub's own runtime holds the shared host's line");
    return sharedLine(p.orgId);
  };
  reg.add({ method: 'post', path: '/shared-host/frames', summary: "What the shared host said (ORC-0077): Graft, which runs every person's conversation in a sandbox of its own, as the host contract's frames, one to a line. Only the hub's own runtime holds this line. It answers what the hub takes beyond the contract's own frames (takes)", tag: 'floor', body: { lines: 'the frames, one each' }, responses: { '200': '{ ok, takes }' } });
  app.post('/shared-host/frames', async (c) => {
    await hostSaid(ctx, await shared(c), (await body(c, FramesBody)).lines);
    return c.json({ ok: true, takes: HUB_TAKES });
  });
  reg.add({ method: 'get', path: '/shared-host/frames', summary: "The hub's commands to the shared host, for every person's conversations on it, as server-sent events: each event's data is one frame of the host contract. Only the hub's own runtime holds this line", tag: 'floor', responses: { '200': 'text/event-stream' } });
  app.get('/shared-host/frames', async (c) => frames(c, await shared(c)));

  reg.add({ method: 'get', path: '/hosts', summary: "The machines the caller named as hosts of their own conversations (ORC-0077), each with the agent its runner last said it runs and whether the hub reaches it now, and the address a host of theirs runs for. No machine where the hub's admins turned hosts off", tag: 'floor', auth: 'user', responses: { '200': '{ person, hosts: [{ machine, agent?, here }] }' } });
  app.get('/hosts', async (c) => {
    const p = principal(c);
    return c.json({ person: await personOf(ctx.db, p.userId), hosts: await hostsOf(ctx.db, { orgId: p.orgId, userId: p.userId }) });
  });
  reg.add({ method: 'put', path: '/hosts/:machine', summary: "Names one of the caller's own machines as a host (ORC-0077): a conversation they start on it runs there, with their own sign-ins. Refused where the hub's admins have not let people name one", tag: 'floor', params: ['machine'], auth: 'user', responses: { '200': '{ machine }' } });
  app.put('/hosts/:machine', async (c) => {
    const key = machineOf(c);
    await nameHost(ctx.db, key);
    ctx.log.info('sprout.host.named', { userId: key.userId, machine: key.machine });
    return c.json({ machine: key.machine });
  });
  reg.add({ method: 'delete', path: '/hosts/:machine', summary: "Takes one of the caller's machines away as a host: its conversations keep their words and run nowhere until it is named again", tag: 'floor', params: ['machine'], auth: 'user', responses: { '200': '{ removed }' } });
  app.delete('/hosts/:machine', async (c) => {
    const key = machineOf(c);
    return c.json({ removed: await unnameHost(ctx.db, key) });
  });
  reg.add({ method: 'post', path: '/hosts/:machine/frames', summary: "What a host on the caller's machine said, as the host contract's frames, one to a line, in the order it wrote them. No lines is a beat: the machine is awake. It answers what the hub takes beyond the contract's own frames (takes)", tag: 'floor', params: ['machine'], body: { lines: 'the frames, one each' }, auth: 'user', responses: { '200': '{ ok, takes }' } });
  app.post('/hosts/:machine/frames', async (c) => {
    const key = machineOf(c);
    await heldHost(ctx.db, key);
    await hostSaid(ctx, key, (await body(c, FramesBody)).lines);
    return c.json({ ok: true, takes: HUB_TAKES });
  });
  reg.add({ method: 'get', path: '/hosts/:machine/frames', summary: "The hub's commands to the host on the caller's machine, as server-sent events: each event's data is one frame of the host contract. A command the host has not answered is sent again when the line opens", tag: 'floor', params: ['machine'], auth: 'user', responses: { '200': 'text/event-stream' } });
  app.get('/hosts/:machine/frames', async (c) => {
    const key = machineOf(c);
    await heldHost(ctx.db, key);
    return frames(c, key);
  });
  return app;
}
