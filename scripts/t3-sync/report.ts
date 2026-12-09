/**
 * The sync report as Markdown: the upstream changes to features Sprout has,
 * sorted three ways (VAN-5042 point 20), what moved since the last run,
 * where chat interfaces are going, and where the feature list itself has
 * fallen out of step with upstream. It holds Sprout to no score.
 */
import { CASE_SKIPS } from './case-skips.ts';
import { tally, type Commit, type Comparison, type FeatureStatus, type FileStatus, type Moved, type Pin } from './compare.ts';
import { OUTLOOK } from './outlook.ts';
import { AREA, type OwnStatus } from './own.ts';
import { changesOf, guessSort, SORTS, type Change, type Sort } from './sort.ts';

export interface ReportInput {
  readonly comparison: Comparison;
  readonly moved?: Moved;
  /** Sprout's own features, which have no upstream. */
  readonly own?: readonly OwnStatus[];
  /** Upstream diffs since the pin, by upstream path, when asked for. */
  readonly diffs?: ReadonlyMap<string, string>;
}

/** How many of the newest upstream commits show before the rest fold away. */
const SHOWN = 30;

const short = (sha: string) => sha.slice(0, 8);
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

const ORDER: readonly Sort[] = ['fix', 'every-user', 'not-ours'];

function changeTable(changes: readonly Change[], judged: boolean): string {
  const head = judged ? '| Commit | Date | Subject | Features | Why | Work |\n|---|---|---|---|---|---|' : '| Commit | Date | Subject | Features |\n|---|---|---|---|';
  const row = (x: Change): string => {
    const base = `| ${short(x.commit.sha)} | ${x.commit.date} | ${cell(x.commit.subject)} | ${x.features.map((f) => code(f.id)).join('<br>') || 'ported files only'} |`;
    return judged ? `${base} ${cell(x.judged?.why ?? '')} | ${x.judged?.work ?? ''} |` : base;
  };
  return [head, ...changes.map(row)].join('\n');
}

/** The changes of one kind, sorted three ways, with the not-ours folded away. */
function sorted(changes: readonly Change[], judged: boolean, diffs?: ReadonlyMap<string, string>): string[] {
  const parts: string[] = [];
  for (const sort of ORDER) {
    const list = changes.filter((x) => x.sort === sort);
    if (!list.length) continue;
    const table = changeTable(list, judged);
    if (sort === 'not-ours') parts.push('', fold(`${SORTS[sort]} (${list.length})`, table));
    else parts.push('', `### ${SORTS[sort]} (${list.length})`, '', table);
    if (sort === 'fix' && !judged) parts.push(...diffFolds(list.flatMap((x) => x.commit.files ?? []), diffs));
  }
  return parts;
}

function judgeSection(c: Comparison, diffs?: ReadonlyMap<string, string>): string {
  if (!c.features.some((f) => f.state === 'have')) return '## To judge\n\nNothing yet: no file here claims a feature.';
  const changes = changesOf(c);
  const waiting = changes.filter((x) => !x.judged);
  const judged = changes.filter((x) => x.judged);
  const parts = ['## To judge'];
  if (!waiting.length) parts.push('', 'Nothing. Every upstream change to a feature Sprout has is judged.');
  else {
    parts.push('', `${waiting.length} upstream commits changed a feature Sprout has since a file here matched it. Each is sorted by a first guess from its subject and the features it touched. Judge each once in \`scripts/t3-sync/judged.ts\`: a fix that applies gets a work item, a change for every user is an idea to weigh, and the rest is not ours.`);
    parts.push(...sorted(waiting, false, diffs));
  }
  if (judged.length) {
    parts.push('', '## Judged, not yet past', '', 'Port each fix, then move the header of each file it touched past it, and it leaves this list.');
    parts.push(...sorted(judged, true));
  }
  return parts.join('\n');
}

function movedSection(moved: Moved, features: readonly FeatureStatus[]): string {
  const title = '## Upstream since the last run';
  if (!moved.commits.length) return `${title}\n\nNothing in the chat moved since ${code(short(moved.from))}.`;
  const by = new Map(features.map((f) => [f.id, f]));
  const sortOf = (c: Moved['commits'][number]) => SORTS[guessSort(c.subject, c.features.flatMap((id) => by.get(id) ?? []))];
  const table = (commits: Moved['commits']) =>
    ['| Commit | Date | Subject | Features | Sort |', '|---|---|---|---|---|', ...commits.map((c) => `| ${short(c.sha)} | ${c.date} | ${cell(c.subject)} | ${c.features.map((id) => `${code(id)} (${by.get(id)?.state ?? 'unknown'})`).join('<br>') || 'none in the list'} | ${sortOf(c)} |`)].join('\n');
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
    for (const f of rows) parts.push(`| ${cell(f.name)} | ${code(f.id)} | ${f.state}${f.coders ? ', for people who write code' : ''}${f.state === 'have' && f.changes.length ? `, ${f.changes.length} changed upstream` : ''} | ${f.files.length} | ${pinned(f.ours)} |`);
  }
  return parts.join('\n');
}

const OWN_STATE: Readonly<Record<OwnStatus['state'], string>> = { have: 'have', missing: 'not built', undecided: 'waits on a record' };

/** Sprout's own features, beside the rest: each with the record that decided it in place of upstream files. */
function ownSection(own: readonly OwnStatus[]): string {
  if (!own.length) return '';
  const parts = [`### ${AREA}`, '', 'No upstream: each names the record that decided it, and the files here that build it. Change one in `scripts/t3-sync/own.ts`.', '', '| Feature | Id | Record | State | Ours |', '|---|---|---|---|---|'];
  for (const f of own) parts.push(`| ${cell(f.name)} | ${code(f.id)} | ${f.record ?? 'none yet'} | ${OWN_STATE[f.state]}${f.why ? `: ${cell(f.why)}` : ''} | ${f.ours.filter((p) => !f.gone.includes(p)).map((p) => code(base(p))).join('<br>')} |`);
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

function careSection(c: Comparison, own: readonly OwnStatus[]): string {
  const gone = own.filter((f) => f.gone.length);
  if (!c.unclaimed.length && !c.empty.length && !c.strays.length && !gone.length) return '';
  const parts = ['## The feature list needs care', '', 'Fix these in `scripts/t3-sync/features.ts`, or in the header that is wrong.'];
  if (c.unclaimed.length) parts.push('', `### Upstream files no feature claims (${c.unclaimed.length})`, '', 'Each is a new feature, or evidence of one the list has.', '', ...c.unclaimed.map((p) => `- ${code(p)}`));
  if (c.empty.length) parts.push('', `### Features whose evidence is gone upstream (${c.empty.length})`, '', 'Upstream renamed the files, or dropped the feature.', '', ...c.empty.map((id) => `- ${code(id)}`));
  if (gone.length) parts.push('', `### Sprout's own features that name files not here (${gone.length})`, '', 'A file moved or was deleted: fix the path in `scripts/t3-sync/own.ts`.', '', ...gone.map((f) => `- ${code(f.id)}: ${f.gone.map(code).join(', ')}`));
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
  const waiting = changesOf(c).filter((x) => !x.judged);
  const count = (sort: Sort) => waiting.filter((x) => x.sort === sort).length;
  const own = input.own ?? [];
  const ownLine = own.length ? ` ${own.length} of Sprout's own, with no upstream: ${own.filter((f) => f.state === 'have').length} here, ${own.filter((f) => f.state === 'missing').length} not built, ${own.filter((f) => f.state === 'undecided').length} waiting on a record.` : '';
  const head = [
    "# Sprout's chat, read beside T3 Code",
    '',
    'The feature list is Sprout\'s own. T3 Code is read for fixes to the features Sprout has and for ideas, never held to (VAN-5042 point 20).',
    '',
    `Upstream ${code(short(c.head))}, ${c.headDate}. ${t.have} features here, ${t.started} started, ${t.missing} not built, ${t.skipped} skipped, ${t.coders} for people who write code. ${waiting.length} upstream changes to judge: ${count('fix')} fixes, ${count('every-user')} for every user, ${count('not-ours')} not ours.${ownLine}`,
  ].join('\n');
  return [head, judgeSection(c, input.diffs), input.moved ? movedSection(input.moved, c.features) : '', OUTLOOK, [featureSection(c.features), ownSection(own)].filter(Boolean).join('\n\n'), registrySection(c), careSection(c, own), portSection(c.ports, input.diffs), skippedSection(c.features), caseSection()]
    .filter(Boolean)
    .join('\n\n') + '\n';
}
