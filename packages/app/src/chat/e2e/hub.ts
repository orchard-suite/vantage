/**
 * A whole hub for the chat's browser test: the hub's own app over a
 * database of its own, served on a free port, signed in as Ada through the
 * proxy header, with every chat on its shared host. The host is the
 * contract's reference host with its scripted agent, held on the hub's own
 * API as Graft holds its line, so a test says what the agent does by what
 * it types (`ASKS` in @vantage/host).
 */
import { ReferenceHost } from '@vantage/host';
import { holdShared, RUNTIME_ENV, runtimeCatalog, shareHost } from '../../../../hub/src/sprout/shared-runtime.ts';
import { bare } from '../../../../hub/src/testing.ts';
import { createHubApp } from '../../../../hub/src/web/app.ts';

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
      // The shared host's line signs in with its own token; everything else is Ada at the proxy.
      if (!headers.has('authorization')) {
        headers.set('x-forwarded-user', READER.subject);
        headers.set('x-forwarded-email', READER.email);
      }
      return app ? app.fetch(new Request(req, { headers })) : new Response('starting', { status: 503 });
    },
  });
  const url = `http://localhost:${server.port}`;
  // The hub's one-turn helpers still read a model credential; no chat reaches it.
  const t = await bare({ env: { PUBLIC_URL: url, AI_KEY_KIND: 'claude-subscription', AI_API_KEY: 'e2e-not-a-key', ...RUNTIME_ENV }, fetch: runtimeCatalog });
  const ada = await t.bearer(READER.subject, { admin: true });
  const token = await shareHost(t.ctx, ada.principal);
  app = createHubApp(t.ctx);
  const done = new AbortController();
  const held = holdShared({ url, token, start: () => new ReferenceHost({ person: '' }).open(), signal: done.signal });
  return {
    url,
    async close() {
      done.abort();
      await held;
      await server.stop(true);
      await t.ctx.db.close();
    },
  };
}
