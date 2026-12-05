/**
 * `bun run t3-sync [--diff] [--mirror <dir>]`: how far Sprout's chat is
 * from T3 Code's (VAN-5026). Fetches upstream, compares every in-scope file
 * with the file here that names it, and writes `out/t3-sync/report.md` and
 * `report.json`. `--diff` adds each behind file's upstream diff. The head it
 * saw is kept in `out/t3-sync/last.json`, so the next run says what moved
 * since this review.
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, relative } from 'node:path';
import { Glob } from 'bun';
import { SCOPE } from './scope.ts';
import { compare, parsePorts, placeOf, tally, type Port } from './compare.ts';
import { GitUpstream, refreshMirror } from './git.ts';
import { renderReport, type Since } from './report.ts';

const ROOT = join(import.meta.dir, '..', '..');
const OUT = join(ROOT, 'out', 't3-sync');

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function scanOurs(): Promise<Port[]> {
  const ports: Port[] = [];
  for await (const path of new Glob('packages/**/*.{ts,tsx}').scan({ cwd: ROOT })) {
    if (path.includes('node_modules/') || path.includes('/dist/')) continue;
    ports.push(...parsePorts(path, readFileSync(join(ROOT, path), 'utf8')));
  }
  return ports;
}

const mirror = arg('--mirror') ?? join(homedir(), '.cache', 'vantage', 't3code');
refreshMirror(mirror, SCOPE.repo, SCOPE.branch);
const up = new GitUpstream(mirror, SCOPE.branch);
const ports = await scanOurs();
const comparison = compare(SCOPE, up, ports, (file) => readFileSync(join(ROOT, file), 'utf8'));

const lastFile = join(OUT, 'last.json');
let since: Since | undefined;
if (existsSync(lastFile)) {
  const { head } = JSON.parse(readFileSync(lastFile, 'utf8')) as { head: string };
  const commits = up
    .commitsWithFiles(head)
    .map((c) => ({ ...c, files: (c.files ?? []).filter((f) => placeOf(SCOPE, f).taken) }))
    .filter((c) => c.files.length);
  since = { from: head, commits };
}

const diffs = new Map<string, string>();
if (process.argv.includes('--diff')) {
  for (const f of comparison.files) {
    if (f.kind !== 'behind') continue;
    // Diff from the pin furthest behind, the same one the status counted.
    const pin = [...f.ours].sort((a, b) => up.commitsSince(b.sha, f.upstream).length - up.commitsSince(a.sha, f.upstream).length)[0];
    if (pin) diffs.set(f.upstream, up.diff(pin.sha, f.upstream));
  }
}

mkdirSync(OUT, { recursive: true });
const report = join(OUT, 'report.md');
writeFileSync(report, renderReport({ comparison, ...(since ? { since } : {}), diffs }));
writeFileSync(join(OUT, 'report.json'), JSON.stringify({ comparison, since }, null, 2) + '\n');
writeFileSync(lastFile, JSON.stringify({ head: up.head, date: up.headDate }) + '\n');

const t = tally(comparison.files);
const moved = since ? `, ${since.commits.length} upstream commits since the last review` : '';
console.log(`t3-sync: parity ${Math.round(t.parity * 100)}%: ${t.current} current, ${t.behind} behind, ${t.gone} gone, ${t.todo} to port, ${t.skipped} skipped${moved}. Report: ${relative(process.cwd(), report)}`);
