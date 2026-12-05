/**
 * Cloudflare static assets (VAN-3089): the artifacts are the whole site, sent
 * as one deploy of a Worker with static assets and no code. Cloudflare's
 * upload API takes a manifest of every path with a content hash, asks only
 * for the files it does not already hold, and the deploy takes effect all at
 * once, so a path left out of the artifacts is gone from the site. A
 * `_headers` or `_redirects` artifact is not served: its rules go in the
 * deploy's settings, which Cloudflare applies to every asset. The token
 * (secret ref `token`) needs Workers Scripts edit on the account.
 */
import { z } from 'zod';
import { timed, type Artifact, type Target, type TargetContext } from '../target.ts';

const Config = z
  .object({
    account: z.string().min(1).describe('Cloudflare account id'),
    script: z.string().regex(/^[a-z0-9][a-z0-9-]*$/).describe('Worker name; the deploy makes it when it is new'),
    secret: z.string().default('token').describe('Secret reference holding the API token'),
    compatibilityDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default('2026-11-01'),
    htmlHandling: z.enum(['auto-trailing-slash', 'force-trailing-slash', 'drop-trailing-slash', 'none']).default('auto-trailing-slash'),
    notFound: z.enum(['404-page', 'single-page-application', 'none']).default('404-page'),
    endpoint: z.string().default('https://api.cloudflare.com/client/v4').describe('Override the API base, for tests'),
  })
  .strict();

type CloudflareConfig = z.output<typeof Config>;

interface Entry {
  readonly artifact: Artifact;
  readonly path: string;
  readonly hash: string;
  readonly base64: string;
}

interface Envelope<R> {
  readonly success: boolean;
  readonly errors?: readonly { code: number; message: string }[];
  readonly result?: R;
}

/** Cloudflare's asset hash: SHA-256 of the base64 content and the extension, first 32 hex characters. */
async function assetHash(base64: string, path: string): Promise<string> {
  const dot = path.lastIndexOf('.');
  const ext = dot > path.lastIndexOf('/') ? path.slice(dot + 1) : '';
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(base64 + ext));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

/** The files whose rules a deploy carries in its settings, never as assets. */
const RULE_FILES: readonly string[] = ['_headers', '_redirects'];

async function entries(artifacts: readonly Artifact[]): Promise<Entry[]> {
  return Promise.all(
    artifacts.map(async (artifact) => {
      const path = `/${artifact.filename.replace(/^\/+/, '')}`;
      const base64 = Buffer.from(artifact.bytes).toString('base64');
      return { artifact, path, base64, hash: await assetHash(base64, path) };
    }),
  );
}

async function call<R>(ctx: TargetContext<CloudflareConfig>, url: string, init: RequestInit, what: string): Promise<R> {
  const res = await ctx.fetch(url, { ...init, ...(ctx.signal ? { signal: ctx.signal } : {}) });
  const text = await res.text();
  let body: Envelope<R> | undefined;
  try {
    body = JSON.parse(text) as Envelope<R>;
  } catch {
    body = undefined;
  }
  if (!res.ok || !body?.success || body.result === undefined) {
    const detail = body?.errors?.map((e) => [e.code, e.message].filter((p) => p !== undefined).join(' ')).join('; ') || text.slice(0, 200);
    throw new Error(`${what}: ${res.status} ${detail}`.trim());
  }
  return body.result;
}

/** Sends each bucket Cloudflare asked for and answers the completion token. */
async function upload(ctx: TargetContext<CloudflareConfig>, files: readonly Entry[], buckets: readonly (readonly string[])[], jwt: string): Promise<string> {
  const byHash = new Map(files.map((f) => [f.hash, f]));
  let completion = jwt;
  for (const bucket of buckets) {
    const form = new FormData();
    for (const hash of bucket) {
      const f = byHash.get(hash);
      if (!f) throw new Error(`upload: Cloudflare asked for ${hash}, which no artifact has`);
      form.append(hash, new File([f.base64], hash, { type: f.artifact.contentType }));
    }
    const result = await call<{ jwt?: string }>(ctx, `${ctx.config.endpoint}/accounts/${ctx.config.account}/workers/assets/upload?base64=true`, { method: 'POST', headers: { authorization: `Bearer ${jwt}` }, body: form }, 'upload');
    if (result.jwt) completion = result.jwt;
  }
  return completion;
}

export const cloudflareTarget: Target<CloudflareConfig> = {
  id: 'cloudflare',
  description: "Cloudflare static assets: the whole site as one deploy of a Worker with no code",
  configSchema: Config,
  async publish(ctx, artifacts) {
    const c = ctx.config;
    ctx.log.info('publish start', { target: 'cloudflare', account: c.account, script: c.script, artifacts: artifacts.length });
    return timed('cloudflare', async () => {
      const rules: Record<string, string> = Object.fromEntries(artifacts.filter((a) => RULE_FILES.includes(a.filename)).map((a) => [a.filename, new TextDecoder().decode(a.bytes)]));
      const files = await entries(artifacts.filter((a) => !(a.filename in rules)));
      const twice = files.find((f, i) => files.findIndex((g) => g.path === f.path) !== i);
      if (twice) return { written: [], skipped: artifacts.map((a) => ({ artifact: a.filename, reason: `two artifacts are ${twice.path}` })) };
      try {
        const token = await ctx.secrets(c.secret);
        const auth = { authorization: `Bearer ${token}` };
        const manifest = Object.fromEntries(files.map((f) => [f.path, { hash: f.hash, size: f.artifact.bytes.byteLength }]));
        const session = await call<{ jwt: string; buckets?: string[][] }>(ctx, `${c.endpoint}/accounts/${c.account}/workers/scripts/${c.script}/assets-upload-session`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ manifest }) }, 'upload session');
        const buckets = session.buckets ?? [];
        const sent = buckets.reduce((n, b) => n + b.length, 0);
        ctx.log.info('upload session', { target: 'cloudflare', files: files.length, toSend: sent, buckets: buckets.length });
        const completion = await upload(ctx, files, buckets, session.jwt);
        const form = new FormData();
        const metadata = { compatibility_date: c.compatibilityDate, assets: { jwt: completion, config: { html_handling: c.htmlHandling, not_found_handling: c.notFound, ...rules } } };
        form.append('metadata', new File([JSON.stringify(metadata)], 'metadata.json', { type: 'application/json' }));
        await call(ctx, `${c.endpoint}/accounts/${c.account}/workers/scripts/${c.script}`, { method: 'PUT', headers: auth, body: form }, 'deploy');
        ctx.log.info('publish end', { target: 'cloudflare', written: files.length, sent, rules: Object.keys(rules) });
        const settled = artifacts.filter((a) => a.filename in rules).map((a) => ({ artifact: a.filename, location: `${c.script} settings`, bytes: a.bytes.byteLength }));
        return { written: [...files.map((f) => ({ artifact: f.artifact.filename, location: `${c.script}${f.path}`, bytes: f.artifact.bytes.byteLength })), ...settled], skipped: [] };
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        ctx.log.warn('publish failed, nothing deployed', { target: 'cloudflare', reason });
        return { written: [], skipped: artifacts.map((a) => ({ artifact: a.filename, reason })) };
      }
    }, ctx.now);
  },
};
