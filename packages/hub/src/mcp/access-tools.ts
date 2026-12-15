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
        "Who reads what inside a space. show lists what is marked sensitive, the save guard's patterns, and the versions it holds. Nothing is narrowed to named readers (VAN-2033): what few may read sits in an area of its space (vantage_workspaces action area), and restrict and open only say so. mark keeps a thing out of every bundle, which shows a marked section as withheld; unmark clears it. patterns sets the space's whole list of words, regular expressions, or shapes by name (@ip, @email, @host, @secret): a save that adds a matching line is held from bundle readers until a steward passes it. pass passes a held version. Each is an author's act.",
      inputSchema: {
        act: z.enum(ACTS),
        address: z.string().min(1).describe('space, workspace/document, workspace/document/pages/x.md, or with #heading for a section'),
        folder: z.string().min(1).optional().describe("A folder's path from the top, Plans / 2027, with the space as address"),
        readers: z.array(z.string().min(1)).max(200).optional().describe('Unused: restrict no longer narrows a thing; it answers with areas'),
        patterns: z.array(z.string()).max(50).optional().describe('With patterns: the whole list; empty turns the guard off'),
        version: z.string().min(1).optional().describe('With pass: the held version'),
      },
    },
    guarded<AccessArgs>('vantage_access', async (args) => ({ content: [{ type: 'text', text: await accessVerb(ctx, p, args) }] })),
  );
}
