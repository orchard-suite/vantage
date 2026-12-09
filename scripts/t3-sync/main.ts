/**
 * `bun run t3-sync [--diff] [--mirror <dir>]`: Sprout's chat read beside
 * T3 Code's, for fixes and ideas (VAN-5026, VAN-5042 point 20). Fetches
 * upstream, compares the feature list with the files here that claim its
 * features, sorts each upstream change three ways, and writes
 * `out/t3-sync/report.md` and `report.json`. `--diff` adds the upstream diff
 * of each changed file since the commit we matched. The head it saw is kept
 * in `out/t3-sync/last.json`, so the next run says what moved since this one.
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, relative } from 'node:path';
import { Glob } from 'bun';
import { SCOPE } from './scope.ts';
import { compare, parsePins, tally, whatMoved, type Comparison, type Moved, type Pin } from './compare.ts';
import { GitUpstream, refreshMirror } from './git.ts';
import { renderReport } from './report.ts';
import { changesOf } from './sort.ts';
import { OWN, ownStatus } from './own.ts';

const ROOT = join(import.meta.dir, '..', '..');
const OUT = join(ROOT, 'out', 't3-sync');

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function scanOurs(): Promise<Pin[]> {
  const pins: Pin[] = [];
  for await (const path of new Glob('packages/**/*.{ts,tsx}').scan({ cwd: ROOT })) {
    if (path.includes('node_modules/') || path.includes('/dist/')) continue;
    pins.push(...parsePins(path, readFileSync(join(ROOT, path), 'utf8')));
  }
  return pins;
}

/** Each changed upstream file's diff since the commit we matched it at. */
function diffsOf(up: GitUpstream, c: Comparison): Map<string, string> {
  const diffs = new Map<string, string>();
  for (const f of c.ports) {
    const oldest = f.kind === 'behind' ? f.commits[f.commits.length - 1] : undefined;
    if (oldest) diffs.set(f.upstream, up.diff(`${oldest.sha}^`, f.upstream));
  }
  for (const f of c.features) {
    if (!f.matched) continue;
    for (const file of new Set(f.changes.flatMap((x) => x.files ?? []))) if (!diffs.has(file)) diffs.set(file, up.diff(f.matched, file));
  }
  return diffs;
}

const mirror = arg('--mirror') ?? join(homedir(), '.cache', 'vantage', 't3code');
refreshMirror(mirror, SCOPE.repo, SCOPE.branch);
const up = new GitUpstream(mirror, SCOPE.branch);
const comparison = compare(SCOPE, up, await scanOurs(), (file) => readFileSync(join(ROOT, file), 'utf8'));

const lastFile = join(OUT, 'last.json');
let moved: Moved | undefined;
if (existsSync(lastFile)) moved = whatMoved(SCOPE, up, (JSON.parse(readFileSync(lastFile, 'utf8')) as { head: string }).head);

mkdirSync(OUT, { recursive: true });
const report = join(OUT, 'report.md');
const diffs = process.argv.includes('--diff') ? diffsOf(up, comparison) : new Map<string, string>();
const t = tally(comparison.features);
const own = ownStatus(OWN, (path) => existsSync(join(ROOT, path)));
writeFileSync(report, renderReport({ comparison, ...(moved ? { moved } : {}), own, diffs }));
writeFileSync(join(OUT, 'report.json'), JSON.stringify({ tally: t, comparison, own, moved }, null, 2) + '\n');
writeFileSync(lastFile, JSON.stringify({ head: up.head, date: up.headDate }) + '\n');

const care = comparison.unclaimed.length + comparison.empty.length + comparison.strays.length + own.filter((f) => f.gone.length).length;
const news = moved ? `, ${moved.commits.length} upstream commits since the last run` : '';
const list = care ? `, ${care} problems in the feature list` : '';
const waiting = changesOf(comparison).filter((x) => !x.judged);
const count = (sort: string) => waiting.filter((x) => x.sort === sort).length;
console.log(`t3-sync: ${t.have} features here, ${t.missing} not built, ${t.skipped} skipped, ${own.filter((f) => f.state === 'have').length} of ${own.length} of Sprout's own here. ${waiting.length} upstream changes to judge: ${count('fix')} fixes, ${count('every-user')} for every user, ${count('not-ours')} not ours${news}${list}. Report: ${relative(process.cwd(), report)}`);
