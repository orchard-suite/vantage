import { describe, expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';

// The release publishes the agent plugin as a zip built from the file list in
// the build workflow's plugin step, not from the whole repository. Every path
// a shipped file names under the plugin's root (a hook's command, the MCP
// server config, a skill's instruction, a script calling its sibling) must be
// in that list, or an install from the zip fails where a checkout works.
const ROOT = join(import.meta.dir, '..');
const BUILD = join(ROOT, '.github', 'workflows', 'build.yml');

interface Step {
  uses?: string;
  with?: { files?: string; build?: string };
}
interface Workflow {
  jobs: Record<string, { steps?: Step[] }>;
}

/** The zip's contents: each path inside the zip, mapped to its source in the repository. */
function zipFiles(): Map<string, string> {
  const workflow = Bun.YAML.parse(readFileSync(BUILD, 'utf8')) as Workflow;
  const step = Object.values(workflow.jobs)
    .flatMap((job) => job.steps ?? [])
    .find((s) => s.uses?.startsWith('orchard-suite/pipelines/actions/plugin@'));
  if (!step?.with?.files) throw new Error('the build workflow has no plugin step with files');
  const files = new Map<string, string>();
  for (const line of step.with.files.split('\n').map((l) => l.trim()).filter(Boolean)) {
    const [source, target] = line.split(/\s+/);
    if (!source || !target) throw new Error(`plugin file line needs a source and a target: ${line}`);
    // A file the step's build makes is not in the repository; the build names it.
    if (!existsSync(join(ROOT, source)) && step.with.build?.includes(source)) files.set(target, join(ROOT, source));
    else expand(join(ROOT, source), target, files);
  }
  // The plugin action adds the manifest itself.
  files.set('.claude-plugin/plugin.json', join(ROOT, '.claude-plugin', 'plugin.json'));
  return files;
}

function expand(source: string, target: string, into: Map<string, string>): void {
  if (!existsSync(source)) throw new Error(`plugin file source is missing: ${source}`);
  if (!statSync(source).isDirectory()) {
    into.set(target, source);
    return;
  }
  for (const entry of readdirSync(source)) expand(join(source, entry), posix.join(target, entry), into);
}

const PLUGIN_ROOT = /\$\{CLAUDE_PLUGIN_ROOT\}\/([\w./-]+)/g;
// A shipped script that runs a sibling in its own folder: `"$here/pointer.sh"`.
// A path above the script's folder is a checkout's, which a script guards.
const SIBLING = /"\$here\/([\w-]+\.\w+)"/g;

/** Every path a shipped file names, as a path inside the zip, with the file that names it. */
function references(files: Map<string, string>): Array<{ from: string; path: string }> {
  const found: Array<{ from: string; path: string }> = [];
  for (const [target, source] of files) {
    if (!/\.(json|md|sh)$/.test(target) || !existsSync(source)) continue;
    const text = readFileSync(source, 'utf8');
    for (const m of text.matchAll(PLUGIN_ROOT)) if (m[1]) found.push({ from: target, path: m[1] });
    for (const m of text.matchAll(SIBLING)) if (m[1]) found.push({ from: target, path: posix.join(dirname(target), m[1]) });
  }
  return found;
}

describe('plugin zip', () => {
  const files = zipFiles();

  test('carries the hooks, the MCP config, and the manifest', () => {
    expect([...files.keys()]).toEqual(expect.arrayContaining(['hooks/hooks.json', '.mcp.json', '.claude-plugin/plugin.json']));
  });

  test("its hooks need only a shell: none it runs, nor any script one sources, calls bun or node (VAN-3167)", () => {
    // Only an eval run sets EVAL_REPLY, and its hook stays quiet everywhere else.
    const evalOnly = new Set(['scripts/eval-reply.sh']);
    const hooks = readFileSync(join(ROOT, 'hooks', 'hooks.json'), 'utf8');
    const run = new Set([...hooks.matchAll(/\$\{CLAUDE_PLUGIN_ROOT\}\/(scripts\/[\w-]+\.sh)/g)].map((m) => m[1]!).filter((f) => !evalOnly.has(f)));
    for (const f of [...run]) for (const m of readFileSync(files.get(f)!, 'utf8').matchAll(/(?:^|\s)\.\s+"\$here\/([\w-]+\.sh)"/gm)) run.add(`scripts/${m[1]}`);
    const calling = [...run].filter((f) => /(?:^|[\s;&|(`$])(?:bun|node)\s/m.test(readFileSync(files.get(f)!, 'utf8').replace(/^\s*#.*$/gm, '')));
    expect(calling).toEqual([]);
  });

  test('carries every path its shipped files name', () => {
    const refs = references(files);
    expect(refs.length).toBeGreaterThan(0);
    const missing = refs.filter((r) => !files.has(r.path)).map((r) => `${r.from} names ${r.path}`);
    expect(missing).toEqual([]);
  });
});
