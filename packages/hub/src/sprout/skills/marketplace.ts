/**
 * Reads the estate's plugin marketplace into Sprout's skills (VAN-5042
 * point 16). The marketplace is a repository that holds
 * `.claude-plugin/marketplace.json`, read through the forge the git
 * connector reads, signed in the same way. Of each plugin it lists, Sprout
 * takes the skills (`skills/<name>/SKILL.md` and the files beside it) and
 * the commands (`commands/<name>.md`), never a tool server, a hook, or an
 * agent. A plugin held in another repository on the same forge is read
 * there; one on another host is named in the read's notes and skipped. A
 * skill whose files did not change is not read again.
 */
import { z } from 'zod';
import { openForge, type ForgeFile, type RepositoryReader } from '@vantage/connectors';
import type { AppContext } from '../../context.ts';
import { secretResolver } from '../../secrets.ts';
import { sha256 } from '../../crypto.ts';
import { keepMarketplaceSync, sproutSettings, type Marketplace, type MarketplaceSync } from '../settings.ts';
import { skillHead, sortFiles, tooLong } from './check.ts';
import { liveSkills, retireSkills, saveSkill, type SkillKind } from './store.ts';
import { namespaceTaken } from './names.ts';

const MANIFEST = '.claude-plugin/marketplace.json';
const PLUGIN_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;

const SourceSchema = z.union([
  z.string(),
  z.object({ source: z.literal('github'), repo: z.string(), ref: z.string().optional(), path: z.string().optional() }).passthrough(),
  z.object({ source: z.enum(['url', 'git']), url: z.string(), ref: z.string().optional(), path: z.string().optional() }).passthrough(),
  z.object({ source: z.string() }).passthrough(),
]);
const ManifestSchema = z
  .object({
    metadata: z.object({ pluginRoot: z.string().optional() }).passthrough().optional(),
    plugins: z.array(z.object({ name: z.string(), source: SourceSchema }).passthrough()),
  })
  .passthrough();

/** Where a plugin's files are: a repository, a ref, and a folder in it. */
interface PluginAt {
  readonly reader: RepositoryReader;
  readonly ref: string;
  readonly files: readonly ForgeFile[];
  readonly prefix: string;
}

const clean = (p: string): string => p.replace(/^\.?\//, '').replace(/\/+$/, '');
const under = (prefix: string, path: string): string | undefined => (!prefix ? path : path.startsWith(`${prefix}/`) ? path.slice(prefix.length + 1) : undefined);

/** The repository path a git URL names on this host: git@host:owner/name.git, or https://host/owner/name. */
export function repositoryAt(url: string, host: string): string | undefined {
  const m = /^(?:git@([^:]+):|(?:https?|ssh):\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/)(.+?)(?:\.git)?\/?$/.exec(url);
  if (!m) return undefined;
  return (m[1] ?? m[2]) === host ? m[3] : undefined;
}

/** Each skill and command a plugin holds, by kind and name, with its files relative to the plugin. */
export function pluginParts(files: readonly ForgeFile[], prefix: string): { kind: SkillKind; name: string; files: ForgeFile[] }[] {
  const skills = new Map<string, ForgeFile[]>();
  const commands: { kind: SkillKind; name: string; files: ForgeFile[] }[] = [];
  for (const f of files) {
    const rel = under(prefix, f.path);
    if (!rel) continue;
    const s = /^skills\/([^/]+)\/(.+)$/.exec(rel);
    if (s) skills.set(s[1]!, [...(skills.get(s[1]!) ?? []), { path: s[2]!, sha: f.sha }]);
    const c = /^commands\/([^/]+)\.md$/.exec(rel);
    if (c) commands.push({ kind: 'command', name: c[1]!, files: [{ path: `${c[1]}.md`, sha: f.sha }] });
  }
  return [...[...skills].filter(([, fs]) => fs.some((f) => f.path === 'SKILL.md')).map(([name, fs]) => ({ kind: 'skill' as const, name, files: fs })), ...commands];
}

async function digestOf(files: readonly ForgeFile[]): Promise<string> {
  return sha256(
    [...files]
      .sort((a, b) => a.path.localeCompare(b.path))
      .map((f) => `${f.path}\n${f.sha}`)
      .join('\n'),
  );
}

/** Reads the marketplace once and saves each skill and command that changed; answers what the read found. */
export async function readMarketplace(ctx: AppContext, orgId: string, m: Marketplace): Promise<MarketplaceSync> {
  const log = ctx.log.child({ surface: 'sprout-skills', orgId, repository: m.repository });
  const started = performance.now();
  const notes: string[] = [];
  const forge = await openForge({ config: m, secrets: secretResolver(ctx.db, ctx.config.SECRETS_KEY, orgId, log), log, now: () => new Date(), signal: AbortSignal.timeout(5 * 60_000), fetch: ctx.fetch });
  const home = await forge.repository(m.repository);
  const ref = m.ref ?? (await home.defaultBranch());
  const tree = await home.tree(ref);
  const manifest = ManifestSchema.safeParse(JSON.parse(await home.file(ref, MANIFEST)));
  if (!manifest.success) throw new Error(`${MANIFEST} does not read as a marketplace: ${manifest.error.issues[0]?.message ?? 'no plugins'}`);
  const root = clean(manifest.data.metadata?.pluginRoot ?? '');
  const config = await sproutSettings(ctx.db, orgId);
  const live = new Map((await liveSkills(ctx.db, orgId, 'marketplace')).map((r) => [`${r.namespace}:${r.kind}:${r.name}`, r]));
  const keep: string[] = [];
  let plugins = 0;

  const locate = async (source: z.infer<typeof SourceSchema>): Promise<PluginAt | string> => {
    if (typeof source === 'string') return { reader: home, ref, files: tree, prefix: clean([root, clean(source)].filter(Boolean).join('/')) };
    const repo = source.source === 'github' && 'repo' in source && typeof source.repo === 'string' ? (forge.host === 'github.com' ? source.repo : undefined) : 'url' in source && typeof source.url === 'string' ? repositoryAt(source.url, forge.host) : undefined;
    if (!repo) return `its source is not on ${forge.host}, where the marketplace is`;
    const reader = await forge.repository(repo);
    const at = 'ref' in source && typeof source.ref === 'string' ? source.ref : await reader.defaultBranch();
    return { reader, ref: at, files: await reader.tree(at), prefix: 'path' in source && typeof source.path === 'string' ? clean(source.path) : '' };
  };

  for (const p of manifest.data.plugins) {
    if (!PLUGIN_NAME.test(p.name)) {
      notes.push(`plugin ${p.name}: a plugin's name is lower case letters, digits, and hyphens`);
      continue;
    }
    const taken = await namespaceTaken(ctx.db, orgId, p.name, config);
    if (taken) {
      notes.push(`plugin ${p.name}: ${taken}`);
      continue;
    }
    let at: PluginAt | string;
    try {
      at = await locate(p.source);
    } catch (err) {
      at = `it could not be read: ${(err as Error).message}`;
    }
    if (typeof at === 'string') {
      notes.push(`plugin ${p.name}: ${at}`);
      continue;
    }
    plugins++;
    for (const part of pluginParts(at.files, at.prefix)) {
      const { text, scripts, refused: crowded } = sortFiles(part.files.map((f) => f.path));
      const digest = await digestOf(part.files);
      const was = live.get(`${p.name}:${part.kind}:${part.name}`);
      if (was && was.digest === digest) {
        keep.push(was.id);
        continue;
      }
      const base = [at.prefix, part.kind === 'skill' ? `skills/${part.name}` : 'commands'].filter(Boolean).join('/');
      const files: Record<string, string> = {};
      for (const path of crowded ? [] : text) files[path] = await at.reader.file(at.ref, `${base}/${path}`);
      const own = files[part.kind === 'skill' ? 'SKILL.md' : `${part.name}.md`] ?? '';
      const head = skillHead(own);
      const refused = crowded ?? head.refused ?? tooLong(files);
      const { row } = await saveSkill(ctx.db, orgId, { origin: 'marketplace', namespace: p.name, kind: part.kind, name: part.name, digest, description: head.description, files: refused ? {} : files, scripts, ...(refused ? { refused } : {}) });
      if (refused) notes.push(`${p.name}:${part.name} is not loaded: ${refused}`);
      keep.push(row.id);
    }
  }
  const retired = await retireSkills(ctx.db, orgId, 'marketplace', keep);
  const sync: MarketplaceSync = { at: new Date().toISOString(), tree: await digestOf(tree), plugins, skills: keep.length, ...(notes.length ? { notes } : {}) };
  log.info('sprout.skills.read', { plugins, skills: keep.length, retired, notes: notes.length, ms: Math.round(performance.now() - started) });
  return sync;
}

/** Reads one organization's marketplace when it names one, and keeps how the read ended. */
export async function syncMarketplace(ctx: AppContext, orgId: string): Promise<MarketplaceSync | undefined> {
  const { marketplace } = await sproutSettings(ctx.db, orgId);
  if (!marketplace) return undefined;
  let sync: MarketplaceSync;
  try {
    sync = await readMarketplace(ctx, orgId, marketplace);
    ctx.metrics.sproutSkillReads.add(1, { outcome: 'read' });
  } catch (err) {
    ctx.log.warn('sprout.skills.read.failed', { orgId, repository: marketplace.repository, error: err });
    ctx.metrics.sproutSkillReads.add(1, { outcome: 'failed' });
    sync = { at: new Date().toISOString(), failed: (err as Error).message };
  }
  await keepMarketplaceSync(ctx.db, orgId, sync);
  return sync;
}
