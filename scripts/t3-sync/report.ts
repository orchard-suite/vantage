/**
 * The sync report as Markdown: parity by feature, the upstream changes to
 * judge, what moved since the last run, and where the feature list itself
 * has fallen out of step with upstream.
 */
import { CASE_SKIPS } from './case-skips.ts';
import { tally, type Commit, type Comparison, type FeatureStatus, type FileStatus, type Moved, type Pin } from './compare.ts';

export interface ReportInput {
  readonly comparison: Comparison;
  readonly moved?: Moved;
  /** Upstream diffs since the pin, by upstream path, when asked for. */
  readonly diffs?: ReadonlyMap<string, string>;
}

/** How many of the newest upstream commits show before the rest fold away. */
const SHOWN = 30;

const short = (sha: string) => sha.slice(0, 8);
const pct = (n: number) => `${Math.round(n * 100)}%`;
const code = (s: string) => `\`${s}\``;
const cell = (s: string) => s.replace(/\|/g, '\\|');
const base = (path: string) => path.slice(path.lastIndexOf('/') + 1);
const pinned = (pins: readonly Pin[]) => [...new Set(pins.map((p) => `${code(p.file)} @${short(p.sha)}`))].join(', ');

function fold(summary: string, body: string): string {
  return `<details><summary>${summary}</summary>\n\n${body}\n\n</details>`;
}

function commitTable(commits: readonly Commit[]): string {
  return ['| Commit | Date | Subject | Files |', '|---|---|---|---|', ...commits.map((c) => `| ${short(c.sha)} | ${c.date} | ${cell(c.subject)} | ${(c.files ?? []).map((f) => code(base(f))).join('<br>')} |`)].join('\n');
}

function diffFolds(files: readonly string[], diffs?: ReadonlyMap<string, string>): string[] {
  const out: string[] = [];
  for (const f of new Set(files)) {
    const d = diffs?.get(f);
    if (d) out.push('', fold(`Diff of ${code(f)}`, '```diff\n' + d.trimEnd() + '\n```'));
  }
  return out;
}

function judgeSection(features: readonly FeatureStatus[], diffs?: ReadonlyMap<string, string>): string {
  const behind = features.filter((f) => f.state === 'have' && f.changes.length);
  if (!features.some((f) => f.state === 'have')) return '## To judge\n\nNothing yet: no file here claims a feature.';
  if (!behind.length) return '## To judge\n\nNothing. Upstream has not changed a feature we have since we matched it.';
  const parts = ['## To judge', '', 'Upstream changed these features since we matched them. Judge each commit: a feature to build, a fix that applies here, or not ours. Then move the header to the new commit.'];
  for (const f of behind) {
    parts.push('', `### ${f.name}`, '', `${code(f.id)}, in ${pinned(f.ours)}. ${f.changes.length} commits.`, '', commitTable(f.changes));
    parts.push(...diffFolds(f.changes.flatMap((c) => c.files ?? []), diffs));
  }
  return parts.join('\n');
}

function movedSection(moved: Moved, features: readonly FeatureStatus[]): string {
  const title = '## Upstream since the last run';
  if (!moved.commits.length) return `${title}\n\nNothing in the chat moved since ${code(short(moved.from))}.`;
  const state = new Map(features.map((f) => [f.id, f.state]));
  const table = (commits: Moved['commits']) =>
    ['| Commit | Date | Subject | Features |', '|---|---|---|---|', ...commits.map((c) => `| ${short(c.sha)} | ${c.date} | ${cell(c.subject)} | ${c.features.map((id) => `${code(id)} (${state.get(id) ?? 'unknown'})`).join('<br>') || 'none in the list'} |`)].join('\n');
  const parts = [title, '', `${moved.commits.length} commits touched the chat since ${code(short(moved.from))}.`, '', table(moved.commits.slice(0, SHOWN))];
  if (moved.commits.length > SHOWN) parts.push('', fold(`Older (${moved.commits.length - SHOWN})`, table(moved.commits.slice(SHOWN))));
  if (moved.added.length) parts.push('', '### New upstream files', '', 'A new file is often a new feature.', '', ...moved.added.map((f) => `- ${code(f)}`));
  if (moved.strings.length) {
    const lines = moved.strings.map((s) => `- "${s.text}" in ${code(base(s.file))}`);
    parts.push('', '### New text a person reads', '', 'New text is often a new feature, or a control that changed.', '', ...lines.slice(0, SHOWN));
    if (lines.length > SHOWN) parts.push('', fold(`More (${lines.length - SHOWN})`, lines.slice(SHOWN).join('\n')));
  }
  return parts.join('\n');
}

function featureSection(features: readonly FeatureStatus[]): string {
  const parts = ['## Features'];
  const areas = [...new Set(features.map((f) => f.area))];
  for (const area of areas) {
    const rows = features.filter((f) => f.area === area && f.state !== 'skipped');
    if (!rows.length) continue;
    parts.push('', `### ${area}`, '', '| Feature | Id | State | Upstream files | Ours |', '|---|---|---|---|---|');
    for (const f of rows) parts.push(`| ${cell(f.name)} | ${code(f.id)} | ${f.state}${f.state === 'have' && f.changes.length ? `, ${f.changes.length} to judge` : ''} | ${f.files.length} | ${pinned(f.ours)} |`);
  }
  return parts.join('\n');
}

function registrySection(c: Comparison): string {
  const parts = ['## Lists by name'];
  for (const r of c.registries) {
    parts.push('', `### ${r.name}`, '', `From ${code(r.upstream)}. ${r.portedIn.length ? `Ours in ${r.portedIn.map(code).join(', ')}.` : 'Not built yet.'}`);
    parts.push('', `Missing ${r.missing.length}, extra ${r.extra.length}, skipped ${r.skipped.length}.`);
    if (r.missing.length) parts.push('', fold(`Missing (${r.missing.length})`, r.missing.map((id) => `- ${code(id)}`).join('\n')));
    if (r.extra.length) parts.push('', fold(`Ours only (${r.extra.length})`, r.extra.map((id) => `- ${code(id)}`).join('\n')));
    if (r.skipped.length) parts.push('', fold(`Skipped (${r.skipped.length})`, r.skipped.map((s) => `- ${code(s.id)}: ${s.reason}`).join('\n')));
  }
  return parts.join('\n');
}

function careSection(c: Comparison): string {
  if (!c.unclaimed.length && !c.empty.length && !c.strays.length) return '';
  const parts = ['## The feature list needs care', '', 'Fix these in `scripts/t3-sync/features.ts`, or in the header that is wrong.'];
  if (c.unclaimed.length) parts.push('', `### Upstream files no feature claims (${c.unclaimed.length})`, '', 'Each is a new feature, or evidence of one the list has.', '', ...c.unclaimed.map((p) => `- ${code(p)}`));
  if (c.empty.length) parts.push('', `### Features whose evidence is gone upstream (${c.empty.length})`, '', 'Upstream renamed the files, or dropped the feature.', '', ...c.empty.map((id) => `- ${code(id)}`));
  if (c.strays.length) parts.push('', `### Headers that name nothing (${c.strays.length})`, '', ...c.strays.map((s) => `- ${code(s.pin.file)} names ${code(s.pin.target)}: ${s.why}`));
  return parts.join('\n');
}

function portSection(ports: readonly FileStatus[], diffs?: ReadonlyMap<string, string>): string {
  if (!ports.length) return '';
  const now = (f: FileStatus) => (f.kind === 'behind' ? `behind ${f.commits.length}: ${cell(f.commits[0]?.subject ?? '')}` : f.kind === 'gone' ? (f.renamedTo ? `renamed to ${code(f.renamedTo)}` : 'deleted upstream') : 'current');
  const parts = ['## Files ported as they stand', '', '| Upstream file | Ours | Now |', '|---|---|---|', ...ports.map((f) => `| ${code(f.upstream)} | ${pinned(f.ours)} | ${now(f)} |`)];
  parts.push(...diffFolds(ports.filter((f) => f.kind === 'behind').map((f) => f.upstream), diffs));
  return parts.join('\n');
}

function skippedSection(features: readonly FeatureStatus[]): string {
  const skipped = features.filter((f) => f.state === 'skipped');
  if (!skipped.length) return '';
  const byReason = new Map<string, FeatureStatus[]>();
  for (const f of skipped) byReason.set(f.reason ?? '', [...(byReason.get(f.reason ?? '') ?? []), f]);
  const parts = ['## Skipped on purpose', '', 'Each skip is a choice. Change one in `scripts/t3-sync/features.ts`.'];
  for (const [reason, list] of byReason) parts.push('', `### ${reason}`, '', ...list.map((f) => `- ${f.name} (${code(f.id)}, ${f.files.length} files)`));
  return parts.join('\n');
}

function caseSection(): string {
  const parts = ['## Upstream tests not ported, on purpose', '', 'Each is a choice. Change one in `scripts/t3-sync/case-skips.ts`.'];
  for (const s of CASE_SKIPS) parts.push(`- ${code(s.feature)}, ${code(s.file)}: ${s.cases}. ${s.why}.`);
  return parts.join('\n');
}

export function renderReport(input: ReportInput): string {
  const c = input.comparison;
  const t = tally(c.features);
  const head = [
    '# Sprout chat against T3 Code',
    '',
    `Upstream ${code(short(c.head))}, ${c.headDate}. Parity ${pct(t.parity)}: ${t.have} features here, ${t.started} started, ${t.missing} missing, ${t.skipped} skipped. ${t.toJudge} to judge.`,
  ].join('\n');
  return [head, judgeSection(c.features, input.diffs), input.moved ? movedSection(input.moved, c.features) : '', featureSection(c.features), registrySection(c), careSection(c), portSection(c.ports, input.diffs), skippedSection(c.features), caseSection()]
    .filter(Boolean)
    .join('\n\n') + '\n';
}
