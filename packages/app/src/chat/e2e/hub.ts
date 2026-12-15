/**
 * A whole hub for the chat's browser test: the hub's own app over a
 * database of its own, served on a free port, signed in as Ada through the
 * proxy header, with Sprout's engine running. Only Claude Code is a
 * stand-in: it plays `playbook.ts`, so a test says what Claude does by what
 * it types.
 */
import { createSproutEngine } from '../../../../hub/src/sprout/engine.ts';
import { FakeClaude } from '../../../../hub/src/sprout/testing.ts';
import { CONVERSATION_CHANNEL_PREFIX, SPROUT_PERSON_PREFIX } from '../../../../hub/src/sprout/store.ts';
import { createLive } from '../../../../hub/src/live.ts';
import { world } from '../../../../hub/src/testing.ts';
import { createHubApp } from '../../../../hub/src/web/app.ts';
import { play } from './playbook.ts';

export const READER = { subject: 'ada', email: 'ada@example.com' } as const;

export interface ChatHub {
  readonly url: string;
  close(): Promise<void>;
}

export async function startChatHub(): Promise<ChatHub> {
  // The server comes first: the hub takes only writes from its own address, so it must know the port.
  let app: { fetch: (req: Request) => Response | Promise<Response> } | undefined;
  const server = Bun.serve({
    port: 0,
    idleTimeout: 0,
    fetch(req) {
      const headers = new Headers(req.headers);
      headers.set('x-forwarded-user', READER.subject);
      headers.set('x-forwarded-email', READER.email);
      return app ? app.fetch(new Request(req, { headers })) : new Response('starting', { status: 503 });
    },
  });
  const url = `http://localhost:${server.port}`;
  const { ctx } = await world(async () => null, { env: { PUBLIC_URL: url, AI_KEY_KIND: 'claude-subscription', AI_API_KEY: 'e2e-not-a-key', SPROUT_DRAIN_SECONDS: '0' } })();
  const engine = createSproutEngine(ctx, { start: new FakeClaude([], play).start, runner: 'e2e' });
  app = createHubApp(ctx, { sprout: { engine, conversations: createLive(ctx.db, ctx.log, CONVERSATION_CHANNEL_PREFIX), lists: createLive(ctx.db, ctx.log, SPROUT_PERSON_PREFIX) } });
  await engine.start();
  return {
    url,
    async close() {
      await server.stop(true);
      await engine.stop();
      await ctx.db.close();
    },
  };
}
