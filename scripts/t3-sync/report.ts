/**
 * The sync report as Markdown: what moved upstream since the last review,
 * what to port again, what the feature lists lack, and what is not ported.
 */
import { tally, type Commit, type Comparison, type FileStatus, type Port } from './compare.ts';

export interface Since {
  /** The upstream head the last review saw. */
  readonly from: string;
  /** Commits since then that touched the chat, newest first. */
  readonly commits: readonly Commit[];
}

export interface ReportInput {
  readonly comparison: Comparison;
  readonly since?: Since;
  /** Upstream diffs for behind files, by upstream path, when asked for. */
  readonly diffs?: ReadonlyMap<string, string>;
}

/** How many of the newest upstream commits show before the rest fold away. */
const SHOWN = 30;

const short = (sha: string) => sha.slice(0, 8);
const pct = (n: number) => `${Math.round(n * 100)}%`;
const code = (s: string) => `\`${s}\``;
const ours = (ports: readonly Port[]) => ports.map((p) => `${code(p.file)} @${short(p.sha)}`).join(', ');

function fold(summary: string, body: string): string {
  return `<details><summary>${summary}</summary>\n\n${body}\n\n</details>`;
}

function folderOf(path: string): string {
  return path.slice(0, path.lastIndexOf('/'));
}

function byFolder(paths: readonly string[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const p of paths) out.set(folderOf(p), [...(out.get(folderOf(p)) ?? []), p]);
  return out;
}

function sinceSection(since: Since): string {
  if (!since.commits.length) return `## Upstream since your last review\n\nNothing in the chat moved since ${code(short(since.from))}.`;
  const table = (commits: readonly Commit[]) =>
    ['| Commit | Date | Subject | Files |', '|---|---|---|---|', ...commits.map((c) => `| ${short(c.sha)} | ${c.date} | ${c.subject.replace(/\|/g, '\\|')} | ${(c.files ?? []).map(code).join('<br>')} |`)].join('\n');
  const parts = [`## Upstream since your last review`, '', `${since.commits.length} commits touched the chat since ${code(short(since.from))}.`, '', table(since.commits.slice(0, SHOWN))];
  if (since.commits.length > SHOWN) parts.push('', fold(`Older (${since.commits.length - SHOWN})`, table(since.commits.slice(SHOWN))));
  return parts.join('\n');
}

function behindSection(files: readonly FileStatus[], diffs?: ReadonlyMap<string, string>): string {
  const behind = files.filter((f): f is Extract<FileStatus, { kind: 'behind' }> => f.kind === 'behind');
  if (!behind.length) return '## Behind upstream\n\nEvery ported file is current.';
  const parts = ['## Behind upstream', '', 'Port these changes, then move each file\'s header to the new commit.', '', '| Upstream file | Ours | Commits | Newest |', '|---|---|---|---|'];
  for (const f of behind) parts.push(`| ${code(f.upstream)} | ${ours(f.ours)} | ${f.commits.length} | ${f.commits[0]?.subject.replace(/\|/g, '\\|') ?? ''} |`);
  if (diffs?.size) for (const f of behind) {
    const d = diffs.get(f.upstream);
    if (d) parts.push('', fold(`Diff of ${code(f.upstream)}`, '```diff\n' + d.trimEnd() + '\n```'));
  }
  return parts.join('\n');
}

function goneSection(files: readonly FileStatus[]): string {
  const gone = files.filter((f): f is Extract<FileStatus, { kind: 'gone' }> => f.kind === 'gone');
  if (!gone.length) return '';
  const rows = gone.map((f) => `| ${code(f.upstream)} | ${ours(f.ours)} | ${f.renamedTo ? `renamed to ${code(f.renamedTo)}` : 'deleted'} |`);
  return ['## Gone upstream', '', '| Upstream file | Ours | Now |', '|---|---|---|', ...rows].join('\n');
}

function registrySection(c: Comparison): string {
  const parts = ['## Feature lists'];
  for (const r of c.registries) {
    parts.push('', `### ${r.name}`, '', `From ${code(r.upstream)}. ${r.portedIn.length ? `Ported in ${r.portedIn.map(code).join(', ')}.` : 'Not ported yet.'}`);
    parts.push('', `Missing ${r.missing.length}, extra ${r.extra.length}, skipped ${r.skipped.length}.`);
    if (r.missing.length) parts.push('', fold(`Missing (${r.missing.length})`, r.missing.map((id) => `- ${code(id)}`).join('\n')));
    if (r.extra.length) parts.push('', fold(`Ours only (${r.extra.length})`, r.extra.map((id) => `- ${code(id)}`).join('\n')));
    if (r.skipped.length) parts.push('', fold(`Skipped (${r.skipped.length})`, r.skipped.map((s) => `- ${code(s.id)}: ${s.reason}`).join('\n')));
  }
  return parts.join('\n');
}

function todoSection(files: readonly FileStatus[]): string {
  const todo = files.filter((f): f is Extract<FileStatus, { kind: 'todo' }> => f.kind === 'todo');
  if (!todo.length) return '## Not ported yet\n\nEvery file the chat takes is ported.';
  const added = todo.filter((f) => f.added);
  const parts = ['## Not ported yet', '', `${todo.length} files, ${added.length} of them added upstream since the clone began.`];
  if (added.length) parts.push('', '### Added upstream since the clone began', '', ...added.map((f) => `- ${code(f.upstream)}`));
  parts.push('', '| Folder | Files |', '|---|---|');
  const groups = byFolder(todo.map((f) => f.upstream));
  for (const [folder, paths] of groups) parts.push(`| ${code(folder)} | ${paths.length} |`);
  for (const [folder, paths] of groups) parts.push('', fold(`${code(folder)} (${paths.length})`, paths.map((p) => `- ${code(p.slice(folder.length + 1))}`).join('\n')));
  return parts.join('\n');
}

function skippedSection(files: readonly FileStatus[]): string {
  const skipped = files.filter((f): f is Extract<FileStatus, { kind: 'skipped' }> => f.kind === 'skipped');
  if (!skipped.length) return '';
  const byReason = new Map<string, string[]>();
  for (const f of skipped) byReason.set(f.reason, [...(byReason.get(f.reason) ?? []), f.upstream]);
  const parts = ['## Skipped on purpose', '', 'Change these in `scripts/t3-sync/scope.ts`.'];
  for (const [reason, paths] of byReason) parts.push('', fold(`${reason} (${paths.length})`, paths.map((p) => `- ${code(p)}`).join('\n')));
  return parts.join('\n');
}

function straySection(strays: readonly Port[]): string {
  if (!strays.length) return '';
  return ['## Outside the scope', '', 'These files name an upstream file the scope does not take.', '', ...strays.map((p) => `- ${code(p.file)} names ${code(p.upstream)}`)].join('\n');
}

function currentSection(files: readonly FileStatus[]): string {
  const current = files.filter((f): f is Extract<FileStatus, { kind: 'current' }> => f.kind === 'current');
  if (!current.length) return '';
  return fold(`Current (${current.length})`, current.map((f) => `- ${code(f.upstream)}: ${ours(f.ours)}`).join('\n'));
}

export function renderReport(input: ReportInput): string {
  const c = input.comparison;
  const t = tally(c.files);
  const head = [
    '# Sprout chat against T3 Code',
    '',
    `Upstream ${code(short(c.head))}, ${c.headDate}. Parity ${pct(t.parity)}: ${t.current} current, ${t.behind} behind, ${t.gone} gone, ${t.todo} to port, ${t.skipped} skipped.`,
  ].join('\n');
  return [head, input.since ? sinceSection(input.since) : '', behindSection(c.files, input.diffs), goneSection(c.files), registrySection(c), todoSection(c.files), skippedSection(c.files), straySection(c.strays), currentSection(c.files)]
    .filter(Boolean)
    .join('\n\n') + '\n';
}
