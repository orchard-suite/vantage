/**
 * A whole hub for the chat's browser tests: the hub's own app over a
 * database of its own, served on a free port, signed in as Ada through the
 * proxy header, with Sprout's engine running on several copies as the
 * pods do. Only Claude Code is a stand-in: it plays `playbook.ts`, so a
 * test says what Claude does by what it types.
 */
import { createSproutEngine, type SproutEngine } from '../../../../hub/src/sprout/engine.ts';
import { FakeClaude } from '../../../../hub/src/sprout/testing.ts';
import { CONVERSATION_CHANNEL_PREFIX, SPROUT_PERSON_PREFIX } from '../../../../hub/src/sprout/store.ts';
import { createLive } from '../../../../hub/src/live.ts';
import { testContext } from '../../../../hub/src/testing.ts';
import { createHubApp } from '../../../../hub/src/web/app.ts';
import type { AppContext } from '../../../../hub/src/context.ts';
import { play } from './playbook.ts';

export const READER = { subject: 'ada', email: 'ada@example.com' } as const;

export interface ChatHub {
  readonly url: string;
  readonly ctx: AppContext;
  readonly claude: FakeClaude;
  /** Stops the engine copy that runs a turn now, as a pod that goes away; another copy goes on with it. False when none runs one. */
  stopBusyCopy(): Promise<boolean>;
  close(): Promise<void>;
}

/** Engine copies: each stop of a busy one moves its turn on, and a turn moves at most twice. */
const COPIES = 4;

export async function startChatHub(): Promise<ChatHub> {
  // The server comes first: the hub takes only writes from its own address, so it must know the port.
  // Each copy is a whole hub, its web beside its engine; a request goes to the first that still runs, as a load balancer sends it.
  const apps = new Map<SproutEngine, { fetch: (req: Request) => Response | Promise<Response> }>();
  let live = new Set<SproutEngine>();
  const pick = () => apps.get([...live][0]!);
  const server = Bun.serve({
    port: 0,
    idleTimeout: 0,
    fetch(req) {
      const headers = new Headers(req.headers);
      headers.set('x-forwarded-user', READER.subject);
      headers.set('x-forwarded-email', READER.email);
      const app = pick();
      return app ? app.fetch(new Request(req, { headers })) : new Response('starting', { status: 503 });
    },
  });
  const url = `http://localhost:${server.port}`;
  const ctx = await testContext({ env: { AUTH_MODE: 'proxy', PUBLIC_URL: url, AI_KEY_KIND: 'claude-subscription', AI_API_KEY: 'e2e-not-a-key', SPROUT_DRAIN_SECONDS: '0' } });
  const claude = new FakeClaude([], play);
  const copies: SproutEngine[] = Array.from({ length: COPIES }, (_, i) => createSproutEngine(ctx, { start: claude.start, runner: `e2e-${i}` }));
  for (const c of copies) apps.set(c, createHubApp(ctx, { sprout: { engine: c, conversations: createLive(ctx.db, ctx.log, CONVERSATION_CHANNEL_PREFIX), lists: createLive(ctx.db, ctx.log, SPROUT_PERSON_PREFIX) } }));
  for (const c of copies) await c.start();
  live = new Set(copies);
  return {
    url,
    ctx,
    claude,
    async stopBusyCopy() {
      const busy = [...live].find((c) => c.load().working > 0);
      if (!busy) return false;
      live.delete(busy);
      await busy.stop();
      return true;
    },
    async close() {
      await server.stop(true);
      for (const c of live) await c.stop();
      await ctx.db.close();
    },
  };
}
