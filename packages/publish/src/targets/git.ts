/**
 * A git repository: fetch the branch, write the artifacts under a path,
 * commit, push. GitHub Pages, a docs repository, Backstage TechDocs. The
 * token (secret ref) is used only in the address git is given for the
 * fetch and the push, and never written to disk.
 *
 * What a publication says here reaches a command line and a disk, so it is
 * held to a shape: an https address, a plain branch name, and a folder
 * inside the repository. git gets a small environment of its own, speaks no
 * other protocol, and runs no hook. A link in the repository that leads out
 * of it is never written through.
 */
import { existsSync, lstatSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { z } from 'zod';
import { timed, type Target, type TargetContext } from '../target.ts';

/** A branch git takes as a branch: never an option, a ref of another kind, or a range. */
const BRANCH = /^(?!.*(?:\.\.|\/\/|@\{|\.lock(?:\/|$)))[A-Za-z0-9_][A-Za-z0-9_./-]*(?<![/.])$/;

const parts = (path: string): string[] => path.split(/[\\/]+/).filter((p) => p && p !== '.');

/** A folder inside the repository: not a way up out of it, and not git's own. */
const inRepository = (path: string): boolean => !/^([\\/]|[A-Za-z]:)/.test(path) && parts(path).every((p) => p !== '..' && p.toLowerCase() !== '.git');

/** An address over a protocol git may speak, with no name or password in it. */
function reaches(url: string, protocols: readonly string[]): boolean {
  if (!URL.canParse(url)) return false;
  const u = new URL(url);
  return protocols.includes(u.protocol.slice(0, -1)) && !u.username && !u.password;
}

const configFor = (protocols: readonly string[]) =>
  z
    .object({
      url: z
        .string()
        .refine((u) => reaches(u, protocols), `an ${protocols.join(' or ')} address with no name or password in it`)
        .describe('HTTPS remote URL'),
      branch: z.string().regex(BRANCH, 'a plain branch name').default('main'),
      path: z.string().refine(inRepository, 'a folder inside the repository').default('diagrams').describe('Folder inside the repository'),
      secret: z.string().optional().describe('Secret reference holding a token for the push; omit for a remote that needs none'),
      workdir: z.string().min(1).describe('Local checkout directory the hub may reuse between runs'),
      message: z.string().default('docs: publish diagrams'),
    })
    .strict();

type Config = z.output<ReturnType<typeof configFor>>;

/** The variables git needs of the process it runs in: how to reach the network, and nothing the process keeps for itself. */
const PASSED = ['PATH', 'HOME', 'TMPDIR', 'LANG', 'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'no_proxy', 'SSL_CERT_FILE', 'SSL_CERT_DIR', 'GIT_SSL_CAINFO'] as const;

function gitEnv(protocols: readonly string[]): Record<string, string> {
  const env: Record<string, string> = { GIT_TERMINAL_PROMPT: '0', GIT_ALLOW_PROTOCOL: protocols.join(':') };
  for (const name of PASSED) {
    const value = process.env[name];
    if (value !== undefined) env[name] = value;
  }
  return env;
}

/** A folder of the checkout by its real path, made where it is missing; a link that leads out of the checkout stops the run. */
function folderIn(root: string, path: string): string {
  let dir = root;
  for (const part of parts(path)) {
    dir = join(dir, part);
    if (!existsSync(dir)) mkdirSync(dir);
    dir = realpathSync(dir);
    if (dir !== root && !dir.startsWith(root + sep)) throw new Error(`${path} leads out of the repository`);
  }
  return dir;
}

/** The target over the protocols git may speak: https for everyone, and a local one where a test keeps its repository. */
export function gitTargetOver(protocols: readonly string[]): Target<Config> {
  const git = async (ctx: TargetContext<Config>, cwd: string, args: string[], redact?: string): Promise<string> => {
    const proc = Bun.spawn(['git', '-c', 'core.hooksPath=/dev/null', ...args], { cwd, stdout: 'pipe', stderr: 'pipe', env: gitEnv(protocols) });
    const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
    const code = await proc.exited;
    const shown = redact ? args.map((a) => a.replaceAll(redact, '***')) : args;
    ctx.log.debug('git', { args: shown, code });
    if (code !== 0) throw new Error(`git ${shown.join(' ')} failed: ${(err || out).replaceAll(redact ?? '\u0000', '***').trim()}`);
    return out;
  };
  return {
    id: 'git',
    description: 'Commit artifacts into a git repository branch',
    configSchema: configFor(protocols),
    async publish(ctx, artifacts) {
      const c = ctx.config;
      const token = c.secret ? encodeURIComponent(await ctx.secrets(c.secret)) : undefined;
      const remote = token ? c.url.replace(/^https:\/\//, `https://x-access-token:${token}@`) : c.url;
      const folder = parts(c.path).join('/');
      ctx.log.info('publish start', { target: 'git', url: c.url, branch: c.branch, path: folder, artifacts: artifacts.length });
      return timed('git', async () => {
        mkdirSync(resolve(c.workdir), { recursive: true });
        const root = realpathSync(resolve(c.workdir));
        if (!existsSync(join(root, '.git'))) await git(ctx, root, ['init', '-q']);
        await git(ctx, root, ['fetch', '--depth', '1', '--', remote, `refs/heads/${c.branch}`], token);
        await git(ctx, root, ['checkout', '-f', '-B', c.branch, 'FETCH_HEAD']);
        const dir = folderIn(root, folder);
        const written = artifacts.map((a) => {
          if (!inRepository(a.filename)) throw new Error(`${a.filename} is outside ${folder || 'the repository'}`);
          const file = join(folderIn(root, relative(root, join(dir, dirname(a.filename)))), basename(a.filename));
          // A link in the file's place is replaced, never followed.
          if (lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink()) rmSync(file);
          writeFileSync(file, a.bytes);
          return { artifact: a.filename, location: [c.url, 'blob', c.branch, ...parts(folder), a.filename].join('/'), bytes: a.bytes.byteLength };
        });
        await git(ctx, root, ['add', '-A', '--', folder || '.']);
        const status = await git(ctx, root, ['status', '--porcelain', '--', folder || '.']);
        if (!status.trim()) {
          ctx.log.info('publish end: nothing changed', { target: 'git' });
          return { written: [], skipped: written.map((w) => ({ artifact: w.artifact, reason: 'unchanged' })) };
        }
        await git(ctx, root, ['-c', 'user.name=vantage', '-c', 'user.email=vantage@localhost', 'commit', '-q', '-m', `${c.message} (${artifacts[0]?.stamp.version ?? 'unknown'})`]);
        await git(ctx, root, ['push', '--', remote, `HEAD:refs/heads/${c.branch}`], token);
        ctx.log.info('publish end', { target: 'git', written: written.length });
        return { written, skipped: [] };
      }, ctx.now);
    },
  };
}

export const gitTarget: Target<Config> = gitTargetOver(['https']);
