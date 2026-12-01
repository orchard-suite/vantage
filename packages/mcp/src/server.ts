/**
 * The stdio MCP server for a laptop. With no hub it serves the tools that
 * work on files and the guide. Once `vantage login` links a hub it is the
 * bridge: the same tools, every tool the hub has, and a path wherever a
 * tool takes content. VANTAGE_TOOLS=all lists every tool, for a host that
 * loads tools on demand itself.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { registerGuideDoor, registerLocalTools } from './tools.ts';
import { readHubLink } from './hub.ts';
import { createBridge, createLocalDoor, handoutFrom } from './bridge.ts';
import { costCommand } from './run-cost.ts';

/** How long a stopping server waits for the hub to hear its run ended. */
const END_GRACE_MS = 2_000;

export interface McpOptions {
  /** Allow file path arguments; the stdio server on a laptop says yes, the hub says no. */
  readonly files?: boolean;
}

/** Every local tool on one server, with no door in front: for embedding and for tests. */
export function createMcpServer(opts: McpOptions = {}): McpServer {
  const server = new McpServer({ name: 'vantage', version: '1.0.0' });
  registerLocalTools(server, { files: opts.files ?? true });
  registerGuideDoor(server);
  return server;
}

export async function startMcp(env: Record<string, string | undefined> = process.env): Promise<void> {
  const all = env['VANTAGE_TOOLS'] === 'all';
  const link = readHubLink(env);
  if (!link) {
    await createLocalDoor({ all }).connect(new StdioServerTransport());
    return;
  }
  process.stderr.write(`vantage: local tools plus the hub at ${link.url}\n`);
  const costOf = costCommand(process.env.VANTAGE_RUN_COST, (line) => process.stderr.write(`${line}\n`));
  // What this session was handed, when whoever started it says (VAN-3074): it rides on the session's first claim.
  const handout = handoutFrom(env['VANTAGE_HANDOUT']);
  // A background run (a delegation's or a routine's) says so, so the hub keeps it out of its person's journal unless they let it in (VAN-2018).
  const runKind = env['VANTAGE_RUN_KIND']?.trim();
  const bridge = await createBridge(link, { all, ...(costOf ? { costOf } : {}), ...(handout ? { handout } : {}), ...(runKind ? { runKind } : {}) });
  // A host that stops the server with a signal still ends its run, so the hub lets its claims go at once (VAN-3080).
  for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) {
    process.once(sig, () => {
      const exit = setTimeout(() => process.exit(0), END_GRACE_MS);
      void bridge.endRun().finally(() => {
        clearTimeout(exit);
        process.exit(0);
      });
    });
  }
  await bridge.connect(new StdioServerTransport());
}
