/**
 * A host held as the hub's shared host the way Graft's leader holds it
 * (ORC-0077 point 4), for a hub whose chats run on a host in one process
 * beside it: the chat's browser test on the scripted host, Sprout's evals
 * on the sandbox's runner as a plain process, and the witness on Graft's
 * own image. A Platform admin turns the shared host on, with the agent
 * template every chat runs on (ORC-0080), and makes the runtime's own
 * agent; the host's line is the hub's own API under that agent's token,
 * and its hello is the shared host's, naming no person. The catalog beside
 * the hub lists that one template and lets everyone hold it.
 */
import { carry, encode, hubLine, isHello, parseFromHost, type Carried, type Wire } from '@vantage/host';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { createAgent } from '../auth/agents.ts';
import { createToken } from '../auth/tokens.ts';
import { jobRunner } from '../jobs/runner.ts';
import { putSecret } from '../secrets.ts';
import { sproutSettingsThing, writeSproutSettings } from './settings.ts';

/** The agent template every chat runs on. */
export const CHAT_TEMPLATE = 'sprout-chat';
/** An agent template the catalog lists: its name, and the title that says what it makes (ORC-0064 point 1). */
export interface ListedTemplate {
  readonly key: string;
  readonly title: string;
  /** Tools a chat holds for its own person, such as their files, in place of an agent work is handed to. */
  readonly personal?: true;
}
const listed = (t: ListedTemplate) => ({ blueprint: 'agent_template', key: t.key, title: t.title, fields: { version: 1, discipline: 'work', tested: 'passed', ...(t.personal ? { runs: 'live', covers: 'personal' } : {}) } });
const CATALOG_SECRET = 'catalog-ask';

/** The runtime and the catalog a hub beside such a host names: its runtime's own agent is Graft, nothing listens at the runtime's events port, and the catalog is `runtimeCatalog`. */
export const RUNTIME_ENV: Readonly<Record<string, string>> = {
  JOB_RUNNER: JSON.stringify({ events: 'http://127.0.0.1:9/v1/events', token: 'env:GRAFT_TOKEN' }),
  CATALOG_ASK: JSON.stringify({ url: 'https://catalog.example.com', token: CATALOG_SECRET }),
};

/** The hub's fetch for such a hub: the catalog lists `CHAT_TEMPLATE`, and each of `more`, and lets everyone hold them; nothing else answers. */
export function catalogOf(more: readonly ListedTemplate[] = []) {
  const entities = [{ key: CHAT_TEMPLATE, title: 'Sprout chat' }, ...more].map(listed);
  return Object.assign(
    async (input: string | URL | Request): Promise<Response> => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.host !== 'catalog.example.com') return new Response('no network here', { status: 502 });
      if (url.pathname.endsWith('/v1/access/lets-in')) return Response.json({ letsIn: true });
      return Response.json({ entities, total: entities.length });
    },
    { preconnect: () => undefined },
  );
}

/** The catalog of `CHAT_TEMPLATE` alone. */
export const runtimeCatalog = catalogOf();

/** Turns the shared host on with `CHAT_TEMPLATE` for every chat, as the admin, and answers the runtime's own token, which holds its line. The hub must be made with `RUNTIME_ENV` and `runtimeCatalog`. */
export async function shareHost(ctx: AppContext, admin: Principal): Promise<string> {
  const runner = jobRunner(ctx.config);
  if (!runner) throw new Error('the hub names no runtime: start it with RUNTIME_ENV');
  await putSecret(ctx.db, ctx.config.SECRETS_KEY, admin.orgId, CATALOG_SECRET, 'ask-token');
  const { text } = await sproutSettingsThing(ctx, admin);
  const saved = await writeSproutSettings(ctx, admin, text.replace(/^(\s*)shared: false$/m, `$1shared: true\n$1template: ${CHAT_TEMPLATE}`));
  if (saved.status !== 'saved') throw new Error(`the shared host did not turn on: ${saved.status}`);
  const agent = await createAgent(ctx.db, { orgId: admin.orgId, userId: admin.userId, name: runner.reader, client: 'token' });
  const { plaintext } = await createToken(ctx.db, { orgId: admin.orgId, userId: admin.userId, kind: 'automation', scope: { reach: 'maker', role: 'author' }, name: 'runtime', agentId: agent.id });
  return plaintext;
}

/** The host's wire with its hello made the shared host's: a host that runs every conversation for the person its start names. */
function shared(wire: Wire): Wire {
  return {
    send: (line) => wire.send(line),
    close: () => wire.close(),
    lines: (async function* () {
      for await (const line of wire.lines) {
        const f = parseFromHost(line);
        yield f && isHello(f) ? encode({ ...f, person: '' }) : line;
      }
    })(),
  };
}

/** Holds the host's line to the hub at `url` as its shared host, until `signal`. */
export function holdShared(o: { readonly url: string; readonly token: string; readonly start: () => Wire; readonly signal: AbortSignal }): Promise<Carried> {
  return carry({ start: () => shared(o.start()), line: hubLine({ url: o.url, token: o.token }), signal: o.signal, beatMs: 1000, retryMs: 200 });
}
