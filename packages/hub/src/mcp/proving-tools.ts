/**
 * The proving space's one tool: where an agent proves a change that the
 * hub's own clock, a job, or another person would otherwise have to come
 * round to. It opens a space of made-up work, acts there as its people,
 * runs a pass at once, moves its clock back, and wipes it.
 */
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { asPerson, PEOPLE, type Who } from '../proving/call.ts';
import { heldSpace, openSpace, spacesOf, UNUSED_HOURS } from '../proving/open.ts';
import { PASS_NAMES, runPass } from '../proving/run.ts';
import { AGE_MAX, age, wipe } from '../proving/wipe.ts';
import { guardFor } from './run.ts';

const ACTIONS = ['open', 'call', 'run', 'age', 'close', 'list'] as const;

interface Input {
  readonly action: (typeof ACTIONS)[number];
  readonly space?: string | undefined;
  readonly item?: string | undefined;
  readonly jobs?: string[] | undefined;
  readonly as?: Who | undefined;
  readonly by?: 'person' | 'agent' | undefined;
  readonly tool?: string | undefined;
  readonly args?: Record<string, unknown> | undefined;
  readonly pass?: string | undefined;
  readonly days?: number | undefined;
}

type ToolResult = { content: { type: 'text'; text: string }[]; isError?: boolean };
const text = (t: string, isError = false): ToolResult => ({ content: [{ type: 'text', text: t }], ...(isError ? { isError } : {}) });

/** A field an action needs, or a refusal that names it. */
function need<T>(value: T | undefined, action: string, field: string): T {
  if (value === undefined) throw badRequest(`${action} needs ${field}`);
  return value;
}

async function act(ctx: AppContext, p: Principal, i: Input): Promise<ToolResult> {
  if (i.action === 'open') {
    const o = await openSpace(ctx, p, { item: i.item, jobs: i.jobs });
    return text(
      [
        `opened ${o.id}: the space shop, with shop/shop-roadmap and shop/shop-work, Ada (its admin) and Bob`,
        `jobs on: ${o.jobs.join(', ') || 'none'}`,
        ...o.without.map((w) => `not here, ${w}`),
        `call acts there with any hub tool, run runs a pass now (${PASS_NAMES.join(', ')}), age moves its clock back, and close wipes it. It is wiped by itself after ${UNUSED_HOURS} hours unused.`,
      ].join('\n'),
    );
  }
  if (i.action === 'list') {
    const mine = (await spacesOf(ctx.db, p.orgId)).filter((s) => s.by === p.userId);
    return text(mine.map((s) => `${s.id}${s.item ? ` for ${s.item}` : ''}, last used ${s.usedAt}`).join('\n') || 'you hold no proving space');
  }
  const { id } = await heldSpace(ctx, p, need(i.space, i.action, 'space, the id open answered'));
  if (i.action === 'close') return text(`wiped ${id}, ${await wipe(ctx, id)} rows`);
  if (i.action === 'age') {
    await age(ctx, id, need(i.days, 'age', 'days'));
    return text(`everything in ${id} now reads as ${i.days} days older; run a pass to see what that makes due`);
  }
  if (i.action === 'run') {
    const r = await runPass(ctx, id, need(i.pass, 'run', `pass, one of ${PASS_NAMES.join(', ')}`));
    const end = r.state === 'running' ? 'is still running after a minute; run it again to wait for it' : r.state === 'done' ? 'ran to its end' : 'failed';
    return text([`${r.pass} ${end}`, ...r.log].join('\n'), r.state === 'failed');
  }
  const who = await asPerson(ctx, id, i.as ?? 'ada', i.by === 'agent');
  try {
    const said = await who.call(need(i.tool, 'call', 'tool'), i.args ?? {});
    return text(said.text, said.isError);
  } finally {
    await who.close();
  }
}

export function registerProvingTools(server: McpServer, ctx: AppContext, p: Principal): void {
  const guarded = guardFor(ctx.log.child({ surface: 'mcp', userId: p.userId }));
  server.registerTool(
    'vantage_proving',
    {
      description:
        "Prove a hub change now, on made-up work, where you would wait for a job, a pass, or a week. open makes a whole space nobody else sees, with this hub's space jobs on; call acts there with any hub tool as ada or bob; run runs one of the hub's passes now and answers its log; age makes everything in it days older; close wipes it. It reaches no outside system: no mail, no publishing, no connectors.",
      inputSchema: {
        action: z.enum(ACTIONS),
        space: z.string().optional().describe('The id open answered; every action but open and list takes it'),
        item: z.string().optional().describe('open: the item the check proves; the space goes when it closes'),
        jobs: z.array(z.string()).optional().describe('open: only these jobs, by template; leave out for every space job this hub runs'),
        as: z.enum(PEOPLE).optional().describe('call: who acts; ada, the admin, when left out'),
        by: z.enum(['person', 'agent']).optional().describe('call: whether they act themselves, or an agent of theirs does'),
        tool: z.string().optional().describe('call: a hub tool, such as vantage_write'),
        args: z.record(z.string(), z.unknown()).optional().describe("call: that tool's arguments"),
        pass: z.string().optional().describe(`run: ${PASS_NAMES.join(', ')}`),
        days: z.number().int().min(1).max(AGE_MAX).optional().describe('age: how many days older'),
      },
    },
    guarded<Input>('vantage_proving', (i) => act(ctx, p, i)),
  );
}
