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
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { SECRET_NAME } from '../secrets.ts';
import { registerFormTool, type FormDoor } from './form-tool.ts';
import { registerOfferTools, type WorkDoor } from './offer-tools.ts';
import { registerShowTools } from './show.ts';

/** The server Claude Code knows Sprout's own tools by. */
export const SPROUT_SERVER = 'sprout';
export const SECRET_TOOL = 'request_secret';

const SECRET_INPUT = {
  name: z.string().regex(SECRET_NAME).describe('The name the secret is stored under, which a connector or target then names: letters, digits, and _ . : / -'),
  label: z.string().min(1).max(120).describe('What the person types, in a few words: "The Orrery read token"'),
  reason: z.string().min(1).max(600).describe('Why it is needed and where it goes, in a sentence or two'),
};

/** Sprout's own tools: what it shows the person, the work it hands to an agent of its own (offer-tools.ts), an Orrery action's form (form-tool.ts), and for a Platform admin the secret ask, whose call returns only once the person saved the value. */
export function sproutServer(admin: boolean, work: WorkDoor, form?: FormDoor): McpServer {
  const server = new McpServer({ name: SPROUT_SERVER, version: '1.0.0' });
  registerShowTools(server);
  registerOfferTools(server, work);
  if (form) registerFormTool(server, form);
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
