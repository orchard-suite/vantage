/**
 * vantage_bundle: bundles share chosen knowledge outside their workspaces
 * (VAN-3049). It runs as the bearer's principal through the verb the REST
 * routes use.
 */
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { guardFor } from './run.ts';
import { bundleVerb, ACTS, type BundleArgs } from '../bundles/verb.ts';

export function registerBundleTools(server: McpServer, ctx: AppContext, p: Principal): void {
  const guarded = guardFor(ctx.log.child({ surface: 'mcp', userId: p.userId }));
  server.registerTool(
    'vantage_bundle',
    {
      description:
        'Bundles share chosen things with people outside their workspaces; readers read each member live, through every verb, under the guard (nothing restricted or sensitive, a held version as last passed). list is the Library. show gives one: stewards, audience, members, editions. save makes or changes one (you steward a new one). add and remove change members: an address, a folder in a workspace, another bundle you steward, or an item query naming its kinds; you add only what you author. edition freezes what it holds now. export links a zip of it, or of an edition. join, ask, follow, and leave are a reader\'s acts; ask tells the stewards. A public bundle reaches the public only as a static site; its stewards act on it: site shows each site, its sends, and its holds; pull takes a workspace, a document, or a page off every site at once and holds it off until release; dark takes a site down to one page that says so; back sends an earlier send again (the one before the last by default), which lights a dark site.',
      inputSchema: {
        act: z.enum(ACTS),
        bundle: z.string().min(1).optional().describe('Its slug; every act but list'),
        name: z.string().min(1).max(200).optional(),
        description: z.string().max(4000).optional().describe('For people'),
        summary: z.string().max(400).optional().describe('For agents: one line on when to read it'),
        stewards: z.array(z.string().min(1)).max(50).optional().describe('Emails, or team:<slug>'),
        audience: z.array(z.string().min(1)).max(200).optional().describe('org, public, emails, team:<slug>, or scope:<id>'),
        listed: z.boolean().optional().describe('The Library lists it to everyone, who may ask to read it'),
        members: z
          .array(z.object({ address: z.string().min(1).optional(), folder: z.string().min(1).optional(), bundle: z.string().min(1).optional(), query: z.string().min(1).optional() }).strict())
          .max(200)
          .optional()
          .describe('With save, add, remove: { address } (workspace, document, or page), { address, folder }, { bundle }, or { query }'),
        note: z.string().max(2000).optional().describe('With edition, ask, or join'),
        edition: z.number().int().min(1).optional().describe('With export: an edition'),
        address: z.string().min(1).max(500).optional().describe('With pull and release: shop, shop/guide, or shop/guide/pages/x.md'),
        site: z.string().min(1).max(100).optional().describe('With dark and back: the site publication id, when the bundle has several'),
        manifest: z.string().min(1).max(100).optional().describe('With back: the send to send again, as site lists them'),
      },
    },
    guarded<BundleArgs>('vantage_bundle', async (args) => ({ content: [{ type: 'text', text: await bundleVerb(ctx, p, args) }] })),
  );
}
