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
import { readThing } from '../text/things.ts';
import { retiredLine, retiredWords, wordsUsed } from '../text/retired-words.ts';
import { teach, topicOf } from '../text/teach.ts';
import { placeAddress } from '../text/items.ts';
import { guardFor, text, type ToolResult } from './run.ts';

/** What a write left in prose: each retired word it holds, in one line, so the writer learns the new word while it can still fix it. */
async function retiredAfter(ctx: AppContext, p: Principal, results: readonly ChangeResult[]): Promise<string> {
  const saved = results.filter((r) => r.status === 'saved' || r.status === 'created');
  if (!saved.length) return '';
  const words = await retiredWords(ctx.db, p.orgId);
  if (!words.length) return '';
  const lines: string[] = [];
  for (const r of saved) {
    const a = await placeAddress(ctx, p, parseAddress(r.address)).catch(() => undefined);
    if (!a || !['document', 'page', 'record', 'item'].includes(a.kind)) continue;
    const thing = await readThing(ctx, p, a).catch(() => undefined);
    const line = thing ? retiredLine(wordsUsed(thing.text, words, a.kind === 'record' ? thing.address : undefined)) : '';
    if (line) lines.push(`${r.address}: ${line}`);
  }
  return lines.length ? `\n${lines.join('\n')}` : '';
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
        return text(r.text, r.isError);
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
        return text(r.text + (await retiredAfter(ctx, p, results)), r.isError);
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
        return text(r.text + (await retiredAfter(ctx, p, results)), r.isError);
      }),
    ),
  );
}
