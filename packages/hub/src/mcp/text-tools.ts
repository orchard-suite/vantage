/**
 * The five verbs every kind of content is reached through: outline, find,
 * read, patch, write. Their names and arguments are the shared definition
 * in @vantage/mcp; the work is in ../text.
 */
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { FIND, OUTLINE, PATCH, READ, WRITE, WRITE_SHAPE } from '@vantage/mcp';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { parseAddress } from '../text/address.ts';
import { outline } from '../text/outline.ts';
import { find } from '../text/find.ts';
import { read } from '../text/read.ts';
import { changeText, patch, write, type ChangeResult } from '../text/change.ts';
import { retiredLine, retiredWords, wordsUsed } from '../text/retired-words.ts';
import { teach, topicOf } from '../text/teach.ts';
import { placeAddress } from '../text/items.ts';
import { guardFor, text, type ToolResult } from './run.ts';

/**
 * What a writer just wrote in prose: each retired word in the text it sent,
 * in one line, so it learns the new word while it can still fix it. Only
 * the words sent count; a read names the old words already there.
 */
async function retiredSent(ctx: AppContext, p: Principal, results: readonly ChangeResult[], sent: readonly { address: string; text: string }[]): Promise<string> {
  if (!results.some((r) => r.status === 'saved' || r.status === 'created')) return '';
  const used = wordsUsed(sent.map((x) => x.text).join('\n'), await retiredWords(ctx.db, p.orgId));
  // A record that retires a word names it on purpose.
  const line = retiredLine(used.filter((w) => !sent.some((x) => x.address.startsWith(w.by))));
  return line ? `\n${line}` : '';
}

export function registerTextTools(server: McpServer, ctx: AppContext, p: Principal): void {
  const guarded = guardFor(ctx.log.child({ surface: 'mcp', userId: p.userId }));
  /** A refusal a verb throws whole is taught by what its address names. */
  const taughtAt = async (address: string | undefined, run: () => Promise<ToolResult>): Promise<ToolResult> => {
    try {
      return await run();
    } catch (err) {
      const placed = await placeAddress(ctx, p, parseAddress(address)).catch(() => undefined);
      throw teach(err, topicOf(placed));
    }
  };

  server.registerTool(
    OUTLINE.name,
    { description: OUTLINE.description, inputSchema: OUTLINE.shape },
    guarded<{ address?: string | undefined }>(OUTLINE.name, async ({ address }) => taughtAt(address, async () => text(await outline(ctx, p, parseAddress(address))))),
  );

  server.registerTool(
    FIND.name,
    { description: FIND.description, inputSchema: FIND.shape },
    guarded<{ query: string; in?: string | undefined; regex?: boolean | undefined; matchCase?: boolean | undefined; count?: boolean | undefined }>(FIND.name, async (args) => taughtAt(args.in, async () => text(await find(ctx, p, args)))),
  );

  server.registerTool(
    READ.name,
    { description: READ.description, inputSchema: READ.shape },
    guarded<{ addresses: string[]; held?: Record<string, string> | undefined }>(READ.name, async ({ addresses, held }) =>
      taughtAt(addresses[0], async () => {
        const r = await read(ctx, p, addresses, held);
        const said = text(r.text, r.isError);
        return r.images.length ? { ...said, content: [...said.content, ...r.images.map((x) => ({ type: 'image' as const, ...x }))] } : said;
      }),
    ),
  );

  server.registerTool(
    PATCH.name,
    { description: PATCH.description, inputSchema: PATCH.shape },
    guarded<{ edits: Parameters<typeof patch>[2]; message?: string | undefined; minor?: boolean | undefined }>(PATCH.name, async ({ edits, message, minor }) =>
      taughtAt(edits[0]?.address, async () => {
        const results = await patch(ctx, p, edits, { message, minor, surface: 'mcp' });
        const r = changeText(results);
        return text(r.text + (await retiredSent(ctx, p, results, edits.map((e) => ({ address: e.address, text: e.new ?? '' })))), r.isError);
      }),
    ),
  );

  server.registerTool(
    WRITE.name,
    { description: WRITE.description, inputSchema: WRITE_SHAPE },
    guarded<{ writes: { address: string; text: string; as?: string | undefined }[]; assets?: Record<string, string> | undefined; message?: string | undefined }>(WRITE.name, async (args) =>
      taughtAt(args.writes[0]?.address, async () => {
        const results = await write(ctx, p, args.writes, args.assets, { message: args.message, surface: 'mcp' });
        const r = changeText(results);
        return text(r.text + (await retiredSent(ctx, p, results, args.writes)), r.isError);
      }),
    ),
  );
}
