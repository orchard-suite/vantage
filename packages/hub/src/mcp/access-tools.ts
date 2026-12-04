/**
 * vantage_access: who reads what inside a workspace (VAN-2012). It runs
 * as the bearer's principal through the verb the REST route uses.
 */
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { guardFor } from './run.ts';
import { accessVerb, ACTS, type AccessArgs } from '../access/verb.ts';

export function registerAccessTools(server: McpServer, ctx: AppContext, p: Principal): void {
  const guarded = guardFor(ctx.log.child({ surface: 'mcp', userId: p.userId }));
  server.registerTool(
    'vantage_access',
    {
      description:
        "Who reads what inside a workspace. show lists what is restricted and marked sensitive, the save guard's patterns, and the versions it holds. restrict keeps a folder, document, page, or section to the readers named (you are always one); everyone else in the workspace finds no trace of it, in any list, search, count, embed, feed, export, or text verb. open lifts it. mark keeps a thing out of every bundle, which shows a marked section as withheld; unmark clears it. patterns sets the workspace's whole list of words, regular expressions, or shapes by name (@ip, @email, @host, @secret): a save that adds a matching line is held from bundle readers until a steward passes it. pass passes a held version. Each is an author's act.",
      inputSchema: {
        act: z.enum(ACTS),
        address: z.string().min(1).describe('workspace, workspace/document, workspace/document/pages/x.md, or with #heading for a section'),
        folder: z.string().min(1).optional().describe("A folder's path from the top, Plans / 2027, with the workspace as address"),
        readers: z.array(z.string().min(1)).max(200).optional().describe('With restrict: emails of people who have signed in, or team:<slug>'),
        patterns: z.array(z.string()).max(50).optional().describe('With patterns: the whole list; empty turns the guard off'),
        version: z.string().min(1).optional().describe('With pass: the held version'),
      },
    },
    guarded<AccessArgs>('vantage_access', async (args) => ({ content: [{ type: 'text', text: await accessVerb(ctx, p, args) }] })),
  );
}
