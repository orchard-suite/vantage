import { afterAll, describe, expect, test } from 'bun:test';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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

describe('standard hook', () => {
  const standardHook = (dir: string, extra: Record<string, string> = {}): string => Bun.spawnSync(['sh', join(SCRIPTS, 'standard-check.sh')], { env: env({ CLAUDE_PROJECT_DIR: dir, ...extra }) }).stdout.toString().trim();

  test('is silent outside a mapped repository, and when this machine is signed in to no hub or another one', () => {
    expect(standardHook(join(scratch))).toBe('');
    expect(standardHook(repo('git@github.com:acme/app.git'))).toBe('');
    expect(standardHook(repo('git@github.com:acme/app.git', 'document: app\n'))).toBe('');
    const mapped = repo('git@github.com:acme-tools/widgets.git', 'document: widgets\n');
    expect(standardHook(mapped)).toBe('');
    expect(standardHook(mapped, { VANTAGE_HUB_URL: 'https://other.example.org', VANTAGE_HUB_TOKEN: 'x' })).toBe('');
  });

  test('installs the plugin\'s packages first when they are not there yet, so the first session after an update speaks too', () => {
    const plugin = join(scratch, 'plugin');
    mkdirSync(join(plugin, 'scripts'), { recursive: true });
    for (const f of ['standard-check.sh', 'pointer.sh']) copyFileSync(join(SCRIPTS, f), join(plugin, 'scripts', f));
    mkdirSync(join(plugin, 'packages', 'cli', 'src'), { recursive: true });
    writeFileSync(join(plugin, 'packages', 'cli', 'src', 'main.ts'), '');
    // A stand-in bun: it records each call, makes node_modules on install, and answers the standard command with one line.
    const bin = join(scratch, 'bin');
    mkdirSync(bin, { recursive: true });
    const calls = join(scratch, 'bun-calls');
    writeFileSync(join(bin, 'bun'), `#!/bin/sh\necho "$*" >> "${calls}"\nif [ "$1" = install ]; then mkdir -p node_modules; exit 0; fi\necho "Vantage: one line"\n`);
    chmodSync(join(bin, 'bun'), 0o755);
    const mapped = repo('git@github.com:acme-tools/widgets.git', 'document: widgets\n');
    const out = Bun.spawnSync(['sh', join(plugin, 'scripts', 'standard-check.sh')], { env: env({ CLAUDE_PROJECT_DIR: mapped, PATH: `${bin}:${process.env['PATH'] ?? ''}` }) }).stdout.toString().trim();
    expect(out).toBe('Vantage: one line');
    expect(existsSync(join(plugin, 'node_modules'))).toBe(true);
    expect(readFileSync(calls, 'utf8').split('\n')[0]).toBe('install --frozen-lockfile');
  });

  test('is silent and runs nothing in an install with no CLI beside it, as from the published zip', () => {
    const plugin = join(scratch, 'zip-plugin');
    mkdirSync(join(plugin, 'scripts'), { recursive: true });
    for (const f of ['standard-check.sh', 'pointer.sh']) copyFileSync(join(SCRIPTS, f), join(plugin, 'scripts', f));
    const bin = join(scratch, 'zip-bin');
    mkdirSync(bin, { recursive: true });
    const calls = join(scratch, 'zip-bun-calls');
    writeFileSync(join(bin, 'bun'), `#!/bin/sh\necho "$*" >> "${calls}"\necho "Vantage: one line"\n`);
    chmodSync(join(bin, 'bun'), 0o755);
    const mapped = repo('git@github.com:acme-tools/widgets.git', 'document: widgets\n');
    const run = Bun.spawnSync(['sh', join(plugin, 'scripts', 'standard-check.sh')], { env: env({ CLAUDE_PROJECT_DIR: mapped, PATH: `${bin}:${process.env['PATH'] ?? ''}` }) });
    expect(run.exitCode).toBe(0);
    expect(run.stdout.toString().trim()).toBe('');
    expect(existsSync(calls)).toBe(false);
  });

  test('says in one line that the mapped hub did not answer and no copy is here yet', () => {
    const local = join(scratch, 'local.yaml');
    writeFileSync(local, '- match: github.com/acme-tools/*\n  hub: http://127.0.0.1:9\n  workspace: tools\n');
    const mapped = repo('git@github.com:acme-tools/widgets.git', 'document: widgets\n');
    const out = standardHook(mapped, { VANTAGE_HUB_URL: 'http://127.0.0.1:9', VANTAGE_HUB_TOKEN: 'x', VANTAGE_REPOS_CONFIG: local, XDG_CACHE_HOME: join(scratch, 'cache') });
    expect(out).toStartWith('Vantage: the hub at http://127.0.0.1:9 did not answer');
    expect(out).toContain('no copy of the standard that binds this repository is on this machine yet');
    expect(out.split('\n')).toHaveLength(1);
  });
});

describe('stack hook', () => {
  test('reads the stack in any folder, and for the mapped space inside a mapped repository', () => {
    const plugin = join(scratch, 'stack-plugin');
    mkdirSync(join(plugin, 'scripts'), { recursive: true });
    mkdirSync(join(plugin, 'node_modules'), { recursive: true });
    for (const f of ['stack-check.sh', 'pointer.sh']) copyFileSync(join(SCRIPTS, f), join(plugin, 'scripts', f));
    mkdirSync(join(plugin, 'packages', 'cli', 'src'), { recursive: true });
    writeFileSync(join(plugin, 'packages', 'cli', 'src', 'main.ts'), '');
    const bin = join(scratch, 'stack-bin');
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, 'bun'), '#!/bin/sh\nshift\necho "$*"\n');
    chmodSync(join(bin, 'bun'), 0o755);
    const run = (dir: string): string => Bun.spawnSync(['sh', join(plugin, 'scripts', 'stack-check.sh')], { env: env({ CLAUDE_PROJECT_DIR: dir, PATH: `${bin}:${process.env['PATH'] ?? ''}` }) }).stdout.toString().trim();
    expect(run(scratch)).toBe('stack');
    expect(run(repo('git@github.com:acme/app.git'))).toBe('stack');
    expect(run(repo('git@github.com:acme-tools/widgets.git', 'document: widgets\n'))).toBe('stack --hub https://vantage.example.com --space tools');
  });
});

describe('repository entry hook', () => {
  test('says once what binds a repository of another space the session enters, and nothing for its own', () => {
    const plugin = join(scratch, 'enter-plugin');
    mkdirSync(join(plugin, 'scripts'), { recursive: true });
    mkdirSync(join(plugin, 'node_modules'), { recursive: true });
    for (const f of ['repo-enter.sh', 'stack-check.sh', 'standard-check.sh', 'pointer.sh', 'session-lib.sh']) copyFileSync(join(SCRIPTS, f), join(plugin, 'scripts', f));
    mkdirSync(join(plugin, 'packages', 'cli', 'src'), { recursive: true });
    writeFileSync(join(plugin, 'packages', 'cli', 'src', 'main.ts'), '');
    // A stand-in bun: the two checks echo what they were asked, and a script it runs goes to the real one.
    const bin = join(scratch, 'enter-bin');
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, 'bun'), `#!/bin/sh\nif [ "$1" = -e ]; then exec "${process.execPath}" "$@"; fi\nshift\necho "$*"\n`);
    chmodSync(join(bin, 'bun'), 0o755);
    const own = repo('git@github.com:acme-tools/widgets.git', 'document: widgets\n');
    const other = repo('git@github.com:acme-tools/special.git', 'document: special\n');
    const sibling = repo('git@github.com:acme-tools/gadgets.git', 'document: gadgets\n');
    writeFileSync(join(other, 'AGENTS.md'), '');
    const enter = (input: object): string =>
      Bun.spawnSync(['sh', join(plugin, 'scripts', 'repo-enter.sh')], {
        stdin: new TextEncoder().encode(JSON.stringify(input)),
        env: env({ CLAUDE_PROJECT_DIR: own, CLAUDE_PID: String(process.pid), XDG_STATE_HOME: join(scratch, 'enter-state'), PATH: `${bin}:${process.env['PATH'] ?? ''}` }),
      }).stdout.toString();
    expect(enter({ tool_name: 'Read', tool_input: { file_path: join(own, 'vantage.yaml') }, cwd: own })).toBe('');
    // A repository of the session's own space was said at its start.
    expect(enter({ tool_name: 'Read', tool_input: { file_path: join(sibling, 'vantage.yaml') }, cwd: own })).toBe('');
    const said = JSON.parse(enter({ tool_name: 'Edit', tool_input: { file_path: join(other, 'AGENTS.md') }, cwd: own })) as { hookSpecificOutput: { hookEventName: string; additionalContext: string } };
    expect(said.hookSpecificOutput.hookEventName).toBe('PostToolUse');
    expect(said.hookSpecificOutput.additionalContext).toMatch(/^You are now working in \S+repo-\d+, in the space special\./);
    expect(said.hookSpecificOutput.additionalContext).toContain('stack --hub https://vantage.example.com --space special');
    expect(said.hookSpecificOutput.additionalContext).toContain('standard --hub https://vantage.example.com --workspace special');
    // Once a session: the next call there, by a shell in its folder, says nothing.
    expect(enter({ tool_name: 'Bash', tool_input: { command: 'git status' }, cwd: other })).toBe('');
    // No map places it, as in a sandbox: the hub answers the space of the registry it names, or it stays silent.
    const unmapped = repo('git@github.com:acme/app.git', 'decisions: APP\n');
    const placed = (JSON.parse(enter({ tool_name: 'Read', tool_input: { file_path: join(unmapped, 'vantage.yaml') }, cwd: own })) as { hookSpecificOutput: { additionalContext: string } }).hookSpecificOutput.additionalContext;
    expect(placed).toContain('in the space that holds the decision registry APP.');
    expect(placed).toContain('stack --registry APP');
    expect(placed).toContain('standard --registry APP');
  });
});
