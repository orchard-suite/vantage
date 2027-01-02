/**
 * The work an eval run proposes (VAN-5047, VAN-3201): the item of a held
 * plugin version, the item of the hub's own cases that stay low, and the
 * proposal that carries either to the roadmap vantage.yaml names. The run
 * works by itself, so the hub takes its work only as a proposal.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Verdict } from './eval-gate.ts';

/** The branch agents load the plugin from. */
export const BRANCH = 'evaluated';

const short = (commit: string): string => commit.slice(0, 8);

/**
 * The held item's title: what is true when it is done, and for whom, in
 * words a person new to the program reads at once. The cases' names and
 * scores are in its body: a title made of them is refused by the hub.
 */
export const HELD_TITLE = 'People using Vantage in Claude Code get its newest version again';

/** What a held version holds up, the line its proposal leads the Inbox with until it is accepted. */
export const HELD_HOLDS = 'Claude Code stays on an older version of Vantage until this is fixed';

/** The title of the item the hub's own low cases file: what is true for people when it is done. */
export const HUB_TITLE = 'Every Vantage page tells a person back from a month away what waits on them';

const counted = (n: number, one: string, many: string): string => (n === 1 ? one : many.replace('#', String(n)));

/** What the builder needs: each low case, the commits, and where the reports are. The top of the item stays plain, as the hub's reader of new words asks (VAN-0014). */
function forAgent(commit: string, failed: readonly Verdict[], reports: string, more: readonly string[]): string[] {
  return [
    '## For the agent',
    '',
    `The eval run of main judged commit \`${short(commit)}\`. Each case here stayed low after a second look:`,
    '',
    ...failed.map((v) => `- \`${v.name}\` scored ${v.score === undefined ? 'nothing' : v.score.toFixed(2)} over ${v.runs} ${v.runs === 1 ? 'run' : 'runs'}. Its bar is ${v.bar.toFixed(2)}.`),
    '',
    `The reports of the run are on the machine that ran it, in \`${reports}\`.`,
    '',
    ...more,
    '- `bun scripts/eval-run.ts <case>` judges one case by hand.',
    '',
  ];
}

/** The work item the hub's own low cases file: what fell, and what done looks like. It holds no plugin version. */
export function hubItem(commit: string, failed: readonly Verdict[], reports: string): string {
  return [
    '---',
    `title: "${HUB_TITLE}"`,
    'labels:',
    '  type: bug',
    '  size: S',
    `  short: Hub cases fell at ${short(commit)}`,
    '  priority: high',
    '---',
    `Each day, an AI reads Vantage's own pages and talks to Sprout, to check that both are clear. Today ${counted(failed.length, 'one of those checks', '# of those checks')} failed twice.`,
    '',
    '## Why',
    '',
    'A page or an answer that fails is one a person may not understand or may act on wrongly.',
    '',
    '## Done when',
    '',
    `- ${counted(failed.length, 'The check that failed passes', 'The # checks that failed pass')} again.`,
    '',
    ...forAgent(commit, failed, reports, ['- VAN-0014 says what a page owes its reader; VAN-5047 says a hub case holds no plugin version.']),
  ].join('\n');
}

/** The work item a held version files: what fell, at which change, and what done looks like. */
export function heldItem(commit: string, base: string | undefined, changed: readonly string[], failed: readonly Verdict[], reports: string): string {
  const listed = changed.slice(0, 20).map((p) => `- \`${p}\``);
  return [
    '---',
    `title: "${HELD_TITLE}"`,
    `holds: ${HELD_HOLDS}`,
    'labels:',
    '  type: bug',
    '  size: S',
    `  short: Evals fell at ${short(commit)}`,
    '  priority: high',
    '---',
    `Each day, an AI checks that the newest Vantage still does its jobs well in Claude Code. Today ${counted(failed.length, 'one job', '# jobs')} came out worse than before, twice.`,
    '',
    '## Why',
    '',
    'Until this is fixed, Claude Code gets no newer version of Vantage, so no later fix reaches the people who use it there.',
    '',
    '## Done when',
    '',
    `- ${counted(failed.length, 'The job that got worse comes', 'The # jobs that got worse come')} out as well as before.`,
    '- Claude Code gets the newest version of Vantage again.',
    '',
    ...forAgent(commit, failed, reports, [
      base ? `The last commit that passed is \`${short(base)}\`. The eval inputs that changed since:` : 'The eval inputs that changed:',
      '',
      ...(listed.length ? listed : ['- Every input: this was the first run on its machine.']),
      ...(changed.length > listed.length ? [`- And ${changed.length - listed.length} more.`] : []),
      '',
      `- Done is the branch \`${BRANCH}\` past \`${short(commit)}\`.`,
      '- VAN-5047 and VAN-5061 say how an eval run holds a version; VAN-5014 says how a case is judged.',
    ]),
  ].join('\n');
}

/**
 * The proposal that carries an item to a roadmap: one change that creates
 * it, with the item's title, labels, and body, which the roadmap's owner
 * accepts in one press (guide#delegations-and-proposals). What the item
 * says it holds up rides on the proposal, so the Inbox puts it first.
 */
export function proposalOf(roadmap: string, item: string): string {
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(item);
  if (!m) throw new Error('a held item opens with its front matter');
  const head = Bun.YAML.parse(m[1]!) as { title: string; holds?: string; labels: Record<string, string> };
  const body = m[2]!.trim();
  const reason = body.split('\n\n')[0]!;
  // JSON is YAML, and holds a body of many lines with nothing to escape by hand.
  const block = JSON.stringify({ reason, ...(head.holds ? { holds: head.holds } : {}), changes: [{ id: 'a', do: 'create', kind: roadmap, title: head.title, labels: head.labels, body }] }, null, 2);
  return ['---', `title: ${JSON.stringify(head.title)}`, '---', reason, '', '```proposal', block, '```', ''].join('\n');
}

/** Proposes a work item to the roadmap the tree's vantage.yaml names, in its space's proposals, through the hub this machine is signed in to. */
export async function fileItem(tree: string, text: string, by = 'eval run'): Promise<string | undefined> {
  const { readHubLink } = await import('../packages/mcp/src/hub.ts');
  const { restOf, textApiOf } = await import('../packages/mcp/src/hub-http.ts');
  const { RUN_HEADER } = await import('../packages/mcp/src/bridge.ts');
  const roadmap = /^roadmap:\s*(\S+)/m.exec(readFileSync(join(tree, 'vantage.yaml'), 'utf8'))?.[1];
  const link = readHubLink();
  if (!roadmap || !link) {
    console.log(`${by}: no hub is linked here, so no work item was proposed`);
    return undefined;
  }
  const address = `${roadmap.split("/")[0]}/work/proposals`;
  // A run of its own: with none, every script on this machine's sign-in shares one run, and carries whatever mark another left on it.
  const run = { [RUN_HEADER]: `${by.replaceAll(' ', '-')}:${Date.now()}` };
  const [result] = await textApiOf(restOf(link, globalThis.fetch, run)).write({ writes: [{ address, text: proposalOf(roadmap, text) }] });
  console.log(`${by}: ${result?.status ?? 'no answer'} ${result?.address ?? ''} ${result?.message ?? ''}`);
  return result?.status === 'created' || result?.status === 'saved' ? result.address : undefined;
}

