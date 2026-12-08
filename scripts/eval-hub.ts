/**
 * The eval hub: real hubs for the cases in evals-hub/, the ones a stand-in
 * cannot play because the answers they read are too many and too long to
 * copy. It listens on EVAL_HUB_PORT. A case's scaffold asks it for a hub of
 * its own (`POST /seed/<case>`); it makes a fresh in-process hub over
 * PGlite, seeds it from the case's `seed.json`, serves it on a free port,
 * and answers the hub link the plugin's MCP server reads, as `vantage
 * login` would write it: `{"url": ..., "token": ...}`. The token is an
 * agent's, acting for Ada Example, so every call lands as an agent's
 * would. Each run has its own hub, so runs never see each other's writes.
 *
 *   bun scripts/eval-hub.ts             serve until stopped
 *
 * A seed holds a registry of records to import: `{"registry": {"prefix":
 * "VAN", "name": "Vantage", "files": "registry"}}`, the folder beside it.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { testApp, type TestApp } from '../packages/hub/src/testing.ts';
import { createAgent } from '../packages/hub/src/auth/agents.ts';
import { createToken } from '../packages/hub/src/auth/tokens.ts';
import { DEFAULT_ORG } from '../packages/hub/src/auth/authenticate.ts';
import { importDecisions } from '../packages/hub/src/decisions/import-apply.ts';

/** Where a case's scaffold finds the eval hub. */
export const EVAL_HUB_PORT = 47471;
/** The folder of the cases that run on real hubs. */
export const EVAL_HUB_DIR = join(import.meta.dir, '..', 'evals-hub');

/** What a case's hub holds when its run starts. */
export interface Seed {
  readonly registry?: { readonly prefix: string; readonly name: string; readonly files: string };
}

/** A hub link, as the plugin's MCP server reads it. */
export interface HubLink {
  readonly url: string;
  readonly token: string;
}

/** A fresh hub for one run of a case, seeded, and the agent token that signs in to it. */
export async function seeded(caseDir: string, seed: Seed): Promise<{ t: TestApp; token: string }> {
  const t = await testApp();
  const ada = await t.bearer('ada', { admin: true });
  const workspace = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  if (seed.registry) {
    const made = await t.json(`/api/v1/workspaces/${workspace}/registries`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ prefix: seed.registry.prefix, name: seed.registry.name }) });
    if (made.status !== 201) throw new Error(`the registry ${seed.registry.prefix} was not made: ${JSON.stringify(made.body)}`);
    const dir = join(caseDir, seed.registry.files);
    const files = readdirSync(dir)
      .filter((f) => f.endsWith('.md'))
      .map((f) => ({ path: `docs/decisions/${f}`, text: readFileSync(join(dir, f), 'utf8') }));
    await importDecisions(t.ctx, ada.principal, seed.registry.prefix, files);
  }
  const agent = await createAgent(t.ctx.db, { orgId: DEFAULT_ORG, userId: ada.principal.userId, name: 'vantage', client: 'claude-code', host: 'node-1' });
  const { plaintext } = await createToken(t.ctx.db, { orgId: DEFAULT_ORG, userId: ada.principal.userId, kind: 'personal', name: 'vantage on node-1', agentId: agent.id });
  return { t, token: plaintext };
}

/** Serves the eval hub until the process stops. */
function serve(): void {
  Bun.serve({
    hostname: '127.0.0.1',
    port: EVAL_HUB_PORT,
    idleTimeout: 0,
    async fetch(req) {
      const name = /^\/seed\/([a-z0-9-]+)$/.exec(new URL(req.url).pathname)?.[1];
      if (req.method !== 'POST' || !name) return new Response('POST /seed/<case>', { status: 404 });
      const caseDir = join(EVAL_HUB_DIR, name);
      const seed = JSON.parse(readFileSync(join(caseDir, 'seed.json'), 'utf8')) as Seed;
      const { t, token } = await seeded(caseDir, seed);
      const hub = Bun.serve({ hostname: '127.0.0.1', port: 0, idleTimeout: 0, fetch: (r) => t.app.fetch(r) });
      const link: HubLink = { url: `http://127.0.0.1:${hub.port}`, token };
      console.log(`eval hub: ${name} seeded on ${link.url}`);
      return Response.json(link);
    },
  });
  console.log(`eval hub on http://127.0.0.1:${EVAL_HUB_PORT}`);
}

if (import.meta.main) serve();
