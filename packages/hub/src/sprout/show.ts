/**
 * Sprout's tools that show the person something mid-turn: words they must
 * read in full before the turn ends, and a page Sprout drew (a chart, a
 * table, a picture made of HTML). Each call is its own row in the
 * conversation, drawn from what the call carries, so the tools only say
 * that it showed. A page runs sandboxed in the person's browser, with no
 * way to the hub or the conversation.
 */
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { SHOW_LIMITS, SHOW_TOOLS } from './contract.ts';

const nameOf = (id: string): string => id.slice(id.lastIndexOf('__') + 2);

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
}
