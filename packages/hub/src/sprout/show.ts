/**
 * Sprout's tools that show the person something mid-turn: words they must
 * read in full before the turn ends, and a page Sprout drew (a chart, a
 * table, a picture made of HTML). Each call is its own row in the
 * conversation, drawn from what the call carries, so the tools only say
 * that it showed. A page runs sandboxed in the person's browser, with no
 * way to the hub or the conversation. An act on the person's own page
 * (VAN-5042 point 10) is run by their browser, from the call's words, and
 * only when that page offers it.
 */
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { PAGE_ACTS, SHOW_LIMITS, SHOW_TOOLS, type PageActKind } from './contract.ts';

const nameOf = (id: string): string => id.slice(id.lastIndexOf('__') + 2);

/** The longest target: an address that fills in a form holds more than a heading's words. */
const TARGET = 2000;

/** The act on the person's page as an agent is shown it, on Sprout's own server and on the hub's door (mcp/page-tools.ts). */
export const ACT = {
  description:
    "Show the person a spot on the page they are on, beside the chat: go to a heading, mark a passage, open a panel, or set a filter. Use only an act the message's page lists, with one of its targets; mark takes the passage's exact words. On another app's page, open takes them to another page of that app by its address, as the act says. It moves only what they see and changes no data: a form it opens filled in is theirs to send. To take them to another thing here, link it in your answer instead.",
  inputSchema: {
    act: z.enum(PAGE_ACTS).describe('One of the acts the page lists'),
    target: z.string().min(1).max(TARGET).describe("A heading, a panel, or a filter the page lists; for mark, the passage's exact words; for open, the address, from its first slash"),
  },
};
export interface ActInput {
  readonly act: PageActKind;
  readonly target: string;
}

/** What the agent hears of an act: the person's browser runs it, so the call says what is under way and how to speak of it. */
export const asked = (a: ActInput): { content: { type: 'text'; text: string }[] } => ({ content: [{ type: 'text', text: `The page takes this now: ${a.act} ${JSON.stringify(a.target)}. It leaves out only a target it does not have. Say in a few words what you showed, and never ask the person to check it for you.` }] });

/** Adds the show tools to Sprout's own server. */
export function registerShowTools(server: McpServer): void {
  server.registerTool(
    nameOf(SHOW_TOOLS.message),
    {
      description: 'Show the person a Markdown message in the conversation now, before your turn ends, exactly as written. Use it for something they must read in full while you keep working: a draft, a table, what a question you are about to ask refers to. Do not repeat it in your answer.',
      inputSchema: { message: z.string().min(1).max(SHOW_LIMITS.message).describe('Markdown, shown as written') },
    },
    async () => ({ content: [{ type: 'text' as const, text: 'Shown to the person.' }] }),
  );
  server.registerTool(
    nameOf(SHOW_TOOLS.page),
    {
      description:
        'Draw a page in the conversation: one self-contained HTML document (a chart, a diagram, a table, a mockup), shown inline under the turn and full screen on a press. It runs sandboxed: scripts run, but it reaches nothing outside itself, so put its styles, scripts, data, and pictures (as data: URLs) inside it. Size it to the reply column, about 728 pixels wide, and let its height follow its content; never use vh units. Use the colors of a light page unless the person asks for dark.',
      inputSchema: {
        html: z.string().min(1).max(SHOW_LIMITS.page).describe('The whole page: <!doctype html> and all it needs'),
        title: z.string().min(1).max(SHOW_LIMITS.title).describe('What the page shows, in a few words'),
      },
    },
    async (args) => ({ content: [{ type: 'text' as const, text: `Shown to the person as "${args.title}".` }] }),
  );
  server.registerTool(nameOf(SHOW_TOOLS.act), ACT, async (args) => asked(args));
}
