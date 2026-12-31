import { afterAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeFrames } from '../packages/mcp/src/frames.ts';

// The pointer resolver and the session hook are shell scripts the plugin
// ships; these run them against throwaway repositories.
const SCRIPTS = import.meta.dir;
const scratch = mkdtempSync(join(tmpdir(), 'vantage-pointer-'));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const ESTATE = `# Which Vantage hub and workspace each repository's docs live in.
- match: github.com/acme-tools/*
  hub: https://vantage.example.com
  workspace: tools
- match: github.com/acme-tools/special
  hub: https://vantage.example.com
  workspace: special
- match: "gitlab.example.com/*"   # a whole forge
  hub: 'https://hub.example.org'
  workspace: forge
`;
const estateFile = join(scratch, 'repos.yaml');
writeFileSync(estateFile, ESTATE);

let n = 0;
/** A fresh repository with the given origin and, when given, a vantage.yaml. */
function repo(origin: string | undefined, pointer?: string): string {
  const dir = join(scratch, `repo-${n++}`);
  mkdirSync(dir);
  const git = (...args: string[]): void => {
    const r = Bun.spawnSync(['git', '-C', dir, ...args]);
    if (r.exitCode !== 0) throw new Error(r.stderr.toString());
  };
  git('init', '-q');
  if (origin) git('remote', 'add', 'origin', origin);
  if (pointer !== undefined) writeFileSync(join(dir, 'vantage.yaml'), pointer);
  return dir;
}

const env = (extra: Record<string, string> = {}): Record<string, string> => ({ PATH: process.env['PATH'] ?? '', HOME: scratch, XDG_CONFIG_HOME: join(scratch, 'config'), VANTAGE_REPOS_CONFIG: estateFile, ...extra });

function resolve(dir: string, extra: Record<string, string> = {}): Record<string, string> {
  const out = Bun.spawnSync(['sh', join(SCRIPTS, 'pointer.sh'), dir], { env: env(extra) }).stdout.toString();
  return Object.fromEntries(out.split('\n').filter(Boolean).map((l) => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 2)]));
}

function hook(dir: string): string {
  return Bun.spawnSync(['sh', join(SCRIPTS, 'onboard-check.sh')], { env: env({ CLAUDE_PROJECT_DIR: dir }) }).stdout.toString().trim();
}

describe('pointer resolver', () => {
  test('a repository key is its remote without scheme, user, port, or .git, in lower case', () => {
    expect(resolve(repo('git@github.com:Acme/App.git'))['repository']).toBe('github.com/acme/app');
    expect(resolve(repo('https://user:token@GitHub.com/Acme/App.git/'))['repository']).toBe('github.com/acme/app');
    expect(resolve(repo('ssh://git@gitlab.example.com:2222/Team/Tool.git'))['repository']).toBe('gitlab.example.com/team/tool');
  });

  test('the most specific match in the estate file names the hub and workspace', () => {
    expect(resolve(repo('git@github.com:acme-tools/widgets.git'))).toMatchObject({ hub: 'https://vantage.example.com', workspace: 'tools', from: estateFile, pointer: 'none' });
    expect(resolve(repo('git@github.com:acme-tools/special.git'))).toMatchObject({ workspace: 'special' });
    expect(resolve(repo('https://gitlab.example.com/team/tool'))).toMatchObject({ hub: 'https://hub.example.org', workspace: 'forge' });
  });

  test('a prefix matches only below its folder', () => {
    const r = resolve(repo('git@github.com:acme-toolsmith/app.git'));
    expect(r['hub']).toBeUndefined();
    expect(r['workspace']).toBeUndefined();
  });

  test('vantage.yaml keeps what is true in any estate, and its own hub and workspace win', () => {
    const shared = resolve(repo('git@github.com:acme-tools/widgets.git', 'document: widgets\ndecisions: WID\nwatch:\n  - src/\n'));
    expect(shared).toMatchObject({ hub: 'https://vantage.example.com', workspace: 'tools', pointer: 'present', document: 'widgets', decisions: 'WID' });
    const own = resolve(repo('git@github.com:acme-tools/widgets.git', 'hub: https://own.example.net  # the estate is this repository\nworkspace: own\ndocument: widgets\n'));
    expect(own).toMatchObject({ hub: 'https://own.example.net', workspace: 'own', from: 'vantage.yaml', document: 'widgets' });
  });

  test('with no estate file, no remote, or a declined pointer, it says what it knows', () => {
    expect(resolve(repo('git@github.com:acme-tools/widgets.git'), { VANTAGE_REPOS_CONFIG: join(scratch, 'missing.yaml') })).toEqual({ repository: 'github.com/acme-tools/widgets', pointer: 'none' });
    expect(resolve(repo(undefined))).toEqual({ pointer: 'none' });
    expect(resolve(repo('git@github.com:acme/app.git', 'vantage: false\n'))).toEqual({ repository: 'github.com/acme/app', pointer: 'declined' });
  });

  test('outside a repository it prints nothing', () => {
    const plain = join(scratch, 'plain');
    mkdirSync(plain);
    expect(resolve(plain)).toEqual({});
  });
});

describe('session hook', () => {
  test('is silent where the docs are wired, through either file, and where they were declined', () => {
    expect(hook(repo('git@github.com:acme-tools/widgets.git', 'document: widgets\n'))).toBe('');
    expect(hook(repo('git@github.com:acme/app.git', 'hub: https://own.example.net\nworkspace: own\ndocument: app\n'))).toBe('');
    expect(hook(repo('git@github.com:acme/app.git', 'vantage: false\n'))).toBe('');
  });

  test('says when vantage.yaml names a document but nothing names its hub', () => {
    expect(hook(repo('git@github.com:acme/app.git', 'document: app\n'))).toContain('no hub and workspace are mapped for github.com/acme/app');
  });

  test('offers onboarding where there is no vantage.yaml, and names the mapped hub', () => {
    expect(hook(repo('git@github.com:acme/app.git'))).toContain('has no vantage.yaml');
    expect(hook(repo('git@github.com:acme-tools/widgets.git'))).toContain('This estate maps it to workspace tools on https://vantage.example.com.');
  });
});

// A stand-in hub: each start hook's call is answered in named pieces, its line naming what the hook asked for.
const asked: string[] = [];
const standIn = Bun.serve({
  port: 0,
  fetch(req) {
    const url = new URL(req.url);
    const what = ['space', 'registry', 'workspace'].filter((k) => url.searchParams.get(k)).map((k) => `--${k} ${url.searchParams.get(k)}`).join(' ');
    asked.push(`${url.pathname} ${what}`);
    if (url.pathname === '/api/v1/session/stack') return new Response(writeFrames([{ name: 'shared', text: '' }, { name: 'session', text: '' }, { name: 'line', text: `stack ${what}`.trim() }, { name: 'brought', text: 'none' }, { name: 'space', text: url.searchParams.get('space') ?? '' }]));
    if (url.pathname === '/api/v1/session/where') return new Response(writeFrames([{ name: 'where', text: `where ${what}` }]));
    if (url.pathname === '/api/v1/session/standard') return new Response(writeFrames([{ name: 'folder', text: 'here' }, { name: 'line', text: `standard ${what}` }]));
    return new Response('', { status: 404 });
  },
});
const STAND_IN = `http://localhost:${standIn.port}`;
/** A shipped script, run as the host runs it, while the stand-in hub answers. */
async function shell(script: string, environment: Record<string, string>, input?: string): Promise<string> {
  const p = Bun.spawn(['sh', join(SCRIPTS, script)], { env: environment, stdin: input === undefined ? 'ignore' : new TextEncoder().encode(input), stdout: 'pipe', stderr: 'ignore' });
  const out = await new Response(p.stdout).text();
  await p.exited;
  return out;
}
afterAll(() => void standIn.stop(true));
/** An estate whose repositories map to the stand-in hub, which the machine signs in to. */
const standInEstate = join(scratch, 'stand-in.yaml');
writeFileSync(standInEstate, ESTATE.replaceAll('https://vantage.example.com', STAND_IN));
const signedIn = (extra: Record<string, string> = {}): Record<string, string> => ({ VANTAGE_HUB_URL: STAND_IN, VANTAGE_HUB_TOKEN: 'x', VANTAGE_REPOS_CONFIG: standInEstate, XDG_CACHE_HOME: join(scratch, 'stand-in-cache'), ...extra });

describe('standard hook', () => {
  const standardHook = async (dir: string, extra: Record<string, string> = {}): Promise<string> => (await shell('standard-check.sh', env({ CLAUDE_PROJECT_DIR: dir, ...extra }))).trim();

  test('is silent outside a mapped repository, and when this machine is signed in to no hub or another one', async () => {
    expect(await standardHook(join(scratch))).toBe('');
    expect(await standardHook(repo('git@github.com:acme/app.git'))).toBe('');
    expect(await standardHook(repo('git@github.com:acme/app.git', 'document: app\n'))).toBe('');
    const mapped = repo('git@github.com:acme-tools/widgets.git', 'document: widgets\n');
    expect(await standardHook(mapped)).toBe('');
    expect(await standardHook(mapped, { VANTAGE_HUB_URL: 'https://other.example.org', VANTAGE_HUB_TOKEN: 'x' })).toBe('');
  });

  test('asks the hub for the mapped space with nothing installed, and says its line', async () => {
    const mapped = repo('git@github.com:acme-tools/widgets.git', 'document: widgets\n');
    // Only a shell and its standard tools: no bun, no node.
    expect(await standardHook(mapped, signedIn({ PATH: '/usr/bin:/bin' }))).toBe('standard --workspace tools');
  });

  test('says in one line that the mapped hub did not answer and no copy is here yet', async () => {
    const local = join(scratch, 'local.yaml');
    writeFileSync(local, '- match: github.com/acme-tools/*\n  hub: http://127.0.0.1:9\n  workspace: tools\n');
    const mapped = repo('git@github.com:acme-tools/widgets.git', 'document: widgets\n');
    const out = await standardHook(mapped, { VANTAGE_HUB_URL: 'http://127.0.0.1:9', VANTAGE_HUB_TOKEN: 'x', VANTAGE_REPOS_CONFIG: local, XDG_CACHE_HOME: join(scratch, 'cache') });
    expect(out).toStartWith('Vantage: the hub at http://127.0.0.1:9 did not answer');
    expect(out).toContain('no copy of the standard that binds this repository is on this machine yet');
    expect(out.split('\n')).toHaveLength(1);
  });
});

describe('stack hook', () => {
  test('reads the stack in any folder, and for the mapped space inside a mapped repository', async () => {
    const run = async (dir: string): Promise<string> => (await shell('stack-check.sh', env(signedIn({ CLAUDE_PROJECT_DIR: dir, PATH: '/usr/bin:/bin', CLAUDE_CONFIG_DIR: join(scratch, 'claude') })))).trim();
    mkdirSync(join(scratch, 'claude'), { recursive: true });
    writeFileSync(join(scratch, 'claude', 'CLAUDE.md'), `<!-- Written whole by the Vantage plugin from ${STAND_IN} at each session start. Change your instructions on your Vantage settings page: an edit here is replaced. -->\n`);
    expect(await run(scratch)).toBe('stack');
    expect(await run(repo('git@github.com:acme/app.git'))).toBe('stack');
    expect(await run(repo('git@github.com:acme-tools/widgets.git', 'document: widgets\n'))).toBe('stack --space tools');
  });
});

describe('repository entry hook', () => {
  test('says once what binds a repository of another space the session enters, and nothing for its own', async () => {
    const own = repo('git@github.com:acme-tools/widgets.git', 'document: widgets\n');
    const other = repo('git@github.com:acme-tools/special.git', 'document: special\n');
    const sibling = repo('git@github.com:acme-tools/gadgets.git', 'document: gadgets\n');
    writeFileSync(join(other, 'AGENTS.md'), '');
    const enter = (input: object): Promise<string> => shell('repo-enter.sh', env(signedIn({ CLAUDE_PROJECT_DIR: own, CLAUDE_PID: String(process.pid), XDG_STATE_HOME: join(scratch, 'enter-state'), PATH: '/usr/bin:/bin', VANTAGE_STACK_INTO: join(scratch, 'memory.md') })), JSON.stringify(input));
    expect(await enter({ tool_name: 'Read', tool_input: { file_path: join(own, 'vantage.yaml') }, cwd: own })).toBe('');
    // A repository of the session's own space was said at its start.
    expect(await enter({ tool_name: 'Read', tool_input: { file_path: join(sibling, 'vantage.yaml') }, cwd: own })).toBe('');
    const said = JSON.parse(await enter({ tool_name: 'Edit', tool_input: { file_path: join(other, 'AGENTS.md') }, cwd: own })) as { hookSpecificOutput: { hookEventName: string; additionalContext: string } };
    expect(said.hookSpecificOutput.hookEventName).toBe('PostToolUse');
    expect(said.hookSpecificOutput.additionalContext).toMatch(/^You are now working in \S+repo-\d+, in the space special\./);
    expect(said.hookSpecificOutput.additionalContext).toContain('where --space special');
    expect(said.hookSpecificOutput.additionalContext).toContain('standard --workspace special');
    // Once a session: the next call there, by a shell in its folder, says nothing.
    expect(await enter({ tool_name: 'Bash', tool_input: { command: 'git status' }, cwd: other })).toBe('');
    // No map places it, as in a sandbox: the hub answers the space of the registry it names.
    const unmapped = repo('git@github.com:acme/app.git', 'decisions: APP\n');
    const placed = (JSON.parse(await enter({ tool_name: 'Read', tool_input: { file_path: join(unmapped, 'vantage.yaml') }, cwd: own })) as { hookSpecificOutput: { additionalContext: string } }).hookSpecificOutput.additionalContext;
    expect(placed).toContain('in the space that holds the decision registry APP.');
    expect(placed).toContain('where --registry APP');
    expect(placed).toContain('standard --registry APP');
  });
});
