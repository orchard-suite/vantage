/**
 * The tools Sprout waits on its person for: a question, a plan to take,
 * and a secret. Each becomes an ask in the conversation, and the tool goes
 * on with the person's answer or is refused without one.
 *
 * A secret is asked through Sprout's own `request_secret` tool, held only
 * by a Platform admin's conversation, since only a Platform admin may store one.
 * The person types the value into a private card, and it goes straight to
 * the hub's sealed store under the name Sprout gave; neither Sprout nor
 * the conversation ever holds it. Sprout then names the secret where a
 * connector or a target asks for one.
 */
import type { PermissionResult } from '@anthropic-ai/claude-agent-sdk';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { Db } from '../db/db.ts';
import { hasSecret, SECRET_NAME } from '../secrets.ts';
import type { Answer, Ask } from './contract.ts';
import { questionsOf } from './inbox.ts';
import { registerShowTools } from './show.ts';

/** The server Claude Code knows Sprout's own tools by. */
export const SPROUT_SERVER = 'sprout';
export const SECRET_TOOL = 'request_secret';
/** The secret tool as Claude Code names it in a permission check. */
export const SECRET_TOOL_ID = `mcp__${SPROUT_SERVER}__${SECRET_TOOL}`;

const SECRET_INPUT = {
  name: z.string().regex(SECRET_NAME).describe('The name the secret is stored under, which a connector or target then names: letters, digits, and _ . : / -'),
  label: z.string().min(1).max(120).describe('What the person types, in a few words: "The Orrery read token"'),
  reason: z.string().min(1).max(600).describe('Why it is needed and where it goes, in a sentence or two'),
};

/** Sprout's own tools: what it shows the person, and for a Platform admin the secret ask, whose call returns only once the person saved the value. */
export function sproutServer(admin: boolean): McpServer {
  const server = new McpServer({ name: SPROUT_SERVER, version: '1.0.0' });
  registerShowTools(server);
  if (!admin) return server;
  server.registerTool(
    SECRET_TOOL,
    {
      description:
        "Ask the person for a secret (a token, a key, a password) in a private card. The value goes from the card to the hub's sealed store under name; you never see it, and must never ask for one in the chat. Use it when a connector or a target you set up needs a secret: name it there by this name. A name already stored is replaced, and the card says so. Returns once the person saved it; refused when they did not.",
      inputSchema: SECRET_INPUT,
    },
    async (args) => ({ content: [{ type: 'text' as const, text: `Stored as ${args.name}. Name it where a connector or a target asks for its secret.` }] }),
  );
  return server;
}

/** What a tool call that waits on the person needs from the run. */
export interface ToolAsks {
  readonly db: Db;
  readonly orgId: string;
  /** Asks the person and waits; undefined when the turn ends first. */
  readonly ask: (body: Ask) => Promise<Answer | undefined>;
  /** The person took the plan: the conversation leaves plan mode. */
  readonly planTaken: () => Promise<void>;
}

/** The answer to a tool that waits on the person, or undefined for every other tool, which runs as asked. */
export async function answerTool(name: string, input: Record<string, unknown>, t: ToolAsks): Promise<PermissionResult | undefined> {
  if (name === 'AskUserQuestion') {
    const answer = await t.ask({ kind: 'question', questions: questionsOf(input) });
    if (!answer) return { behavior: 'deny', message: 'The person did not answer.' };
    return { behavior: 'allow', updatedInput: { ...input, answers: answer.answers ?? {}, ...(answer.note ? { response: answer.note } : {}) } };
  }
  if (name === 'ExitPlanMode') {
    const plan = typeof input['plan'] === 'string' ? input['plan'] : '';
    const answer = await t.ask({ kind: 'plan', plan });
    if (!answer?.allow) return { behavior: 'deny', message: answer?.note ? `The person wants the plan changed: ${answer.note}` : 'The person did not take the plan.' };
    await t.planTaken();
    return { behavior: 'allow', updatedInput: input };
  }
  if (name === SECRET_TOOL_ID) {
    const parsed = z.object(SECRET_INPUT).safeParse(input);
    if (!parsed.success) return { behavior: 'deny', message: `The secret ask is not well formed: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}` };
    const { name: secret, label, reason } = parsed.data;
    const answer = await t.ask({ kind: 'secret', name: secret, label, reason, replaces: await hasSecret(t.db, t.orgId, secret) });
    if (!answer?.saved) return { behavior: 'deny', message: answer?.note ? `The person did not give it: ${answer.note}` : 'The person did not give it. Nothing was stored.' };
    return { behavior: 'allow', updatedInput: input };
  }
  return undefined;
}
