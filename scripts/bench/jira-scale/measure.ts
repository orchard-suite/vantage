/**
 * What the scale bench measures on a loaded hub (VAN-3077): the reads a
 * person and an agent make in a live workspace, timed through the hub's
 * own doors; where the bytes live; and how long the nightly backup and a
 * restore of it take. Every read is the deployed path: HTTP to the web
 * process, MCP to its agent door.
 */
import { spawnSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Door } from '../tracking/tasks.ts';
import type { Person } from '../tracking/load.ts';

export interface Timing {
  readonly name: string;
  readonly runs: number;
  readonly p50: number;
  readonly p95: number;
  readonly max: number;
  readonly failures: number;
}

const pct = (xs: readonly number[], p: number): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]! : NaN;
};

/** Times `fn` `runs` times after one warm-up call, which is not counted. */
export async function timed(name: string, runs: number, fn: (i: number) => Promise<boolean>): Promise<Timing> {
  await fn(-1).catch(() => false);
  const ms: number[] = [];
  let failures = 0;
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    const ok = await fn(i).catch(() => false);
    ms.push(performance.now() - t0);
    if (!ok) failures++;
  }
  return { name, runs, p50: pct(ms, 50), p95: pct(ms, 95), max: Math.max(...ms), failures };
}

export interface ReadSubjects {
  /** A live workspace and its mirror kind. */
  readonly workspace: string;
  readonly kind: string;
  /** Keys in it to read one at a time. */
  readonly keys: readonly string[];
  /** Words its tickets hold, to search for. */
  readonly words: readonly string[];
}

/** GET a page as the person, answering whether it came back 200. */
async function page(hub: string, who: Person, path: string): Promise<boolean> {
  const res = await fetch(`${hub}${path}`, { headers: { 'x-forwarded-user': who.email, 'x-forwarded-email': who.email } });
  await res.arrayBuffer();
  return res.ok;
}

/** The reads people and agents make in one live workspace. */
export async function reads(hub: string, who: Person, door: Door, s: ReadSubjects, runs: number): Promise<Timing[]> {
  const w = (i: number): string => s.words[Math.abs(i) % s.words.length]!;
  const k = (i: number): string => s.keys[Math.abs(i) % s.keys.length]!;
  const ws = encodeURIComponent(s.workspace);
  const mcp = async (tool: string, args: unknown): Promise<boolean> => !(await door.call(tool, args)).error;
  return [
    await timed('item list: the Work tab, one kind, as a list', runs, () => page(hub, who, `/w/${ws}?tab=work&kind=${s.kind}&look=list`)),
    await timed("board: the kind's roadmap data in lanes", runs, () => page(hub, who, `/api/v1/kinds/${s.kind}/roadmap`)),
    await timed('item search: words, in the kind', runs, (i) => page(hub, who, `/api/v1/items?kind=${s.kind}&q=${encodeURIComponent(w(i))}&limit=20`)),
    await timed('item search: words, across every item the reader sees', runs, (i) => page(hub, who, `/api/v1/items?q=${encodeURIComponent(w(i))}&limit=20`)),
    await timed('one item: its page', runs, (i) => page(hub, who, `/w/${ws}/work/${k(i)}`)),
    await timed('hub search page: everything', runs, (i) => page(hub, who, `/search?q=${encodeURIComponent(w(i))}`)),
    await timed('MCP vantage_find: across the hub', runs, (i) => mcp('vantage_find', { query: w(i) })),
    await timed('MCP vantage_find: in the kind', runs, (i) => mcp('vantage_find', { query: w(i), in: s.kind })),
    await timed('MCP vantage_outline: the kind', runs, () => mcp('vantage_outline', { address: s.kind })),
    await timed('MCP vantage_read: one item', runs, (i) => mcp('vantage_read', { addresses: [k(i)] })),
  ];
}

/** Bytes under a folder, walking it. */
export function folderBytes(dir: string): { bytes: number; files: number } {
  let bytes = 0;
  let files = 0;
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) {
        bytes += statSync(p).size;
        files++;
      }
    }
  };
  walk(dir);
  return { bytes, files };
}

/** Runs a shell command, answering its seconds; throws with its output when it fails. */
export function shell(cmd: string, env: Record<string, string> = {}): number {
  const t0 = performance.now();
  const r = spawnSync('sh', ['-c', cmd], { env: { ...process.env, ...env }, encoding: 'utf8', maxBuffer: 64 * 1024 ** 2 });
  if (r.status !== 0) throw new Error(`${cmd.slice(0, 120)} failed (${r.status}):\n${(r.stderr || r.stdout).slice(-2000)}`);
  return (performance.now() - t0) / 1000;
}
