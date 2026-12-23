/**
 * A chat through a real sandbox: Graft's own image, the one each
 * conversation's sandbox runs, runs the runner with the contract's
 * scripted agent, held as the hub's shared host on the hub's own API, as
 * Graft's leader holds it. A witness test (`test-reach.ts`): GitHub runs it
 * on every push, with Docker and no cluster, and a landing only when it
 * changes.
 */
import { expect, test } from 'bun:test';
import { ASKS, commandWire } from '@vantage/host';
import { bare } from '../testing.ts';
import { createHubApp } from '../web/app.ts';
import { SPROUT_API, type ConversationEvent, type ConversationSummary } from './contract.ts';
import { holdShared, RUNTIME_ENV, runtimeCatalog, shareHost } from './shared-runtime.ts';
import { eventsAfter } from './store.ts';
import { until } from './testing.ts';

/** The sandbox's image, as the registry has it. */
const IMAGE = 'ghcr.io/orchard-suite/graft:22.14.1';
const LONG = 300_000;

test(
  "a person's message reaches the sandbox's runner through the shared host, and its answer comes back to the chat",
  async () => {
    let app: { fetch: (req: Request) => Response | Promise<Response> } | undefined;
    const server = Bun.serve({ port: 0, idleTimeout: 0, fetch: (req) => (app ? app.fetch(req) : new Response('starting', { status: 503 })) });
    const url = `http://localhost:${server.port}`;
    const t = await bare({ env: { PUBLIC_URL: url, ...RUNTIME_ENV }, fetch: runtimeCatalog });
    const done = new AbortController();
    let held: Promise<unknown> = Promise.resolve();
    try {
      const ada = await t.bearer('ada', { admin: true });
      const token = await shareHost(t.ctx, ada.principal);
      app = createHubApp(t.ctx);
      const email = (await t.ctx.db.query<{ email: string }>('select email from users where id = $1', [ada.principal.userId]))[0]!.email;
      held = holdShared({ url, token, start: () => commandWire(['docker', 'run', '-i', '--rm', '--platform', 'linux/amd64', IMAGE, 'graft', 'runner', '--person', email, '--agent', 'scripted']), signal: done.signal });
      const call = async (path: string, body: unknown): Promise<Record<string, unknown>> => {
        const res = await fetch(`${url}${path}`, { method: 'POST', headers: { ...ada.headers, origin: url, 'content-type': 'application/json' }, body: JSON.stringify(body) });
        expect(res.status).toBeLessThan(300);
        return (await res.json()) as Record<string, unknown>;
      };
      const opened = (await call(SPROUT_API, {})) as unknown as ConversationSummary;
      await call(`${SPROUT_API}/${opened.id}/send`, { type: 'send', text: ASKS.reply('Witnessed') });
      const events = await until(
        () => eventsAfter(t.ctx.db, opened.id, 0, 500),
        (e: ConversationEvent[]) => e.some((x) => x.kind === 'turn.ended'),
        LONG - 30_000,
      );
      const ended = events.find((x) => x.kind === 'turn.ended');
      expect(ended?.kind === 'turn.ended' && ended.outcome).toBe('done');
      expect(events.flatMap((x) => (x.kind === 'text' ? [x.delta] : [])).join('')).toBe('Witnessed');
    } finally {
      done.abort();
      await held;
      await server.stop(true);
      await t.ctx.db.close();
    }
  },
  LONG,
);
