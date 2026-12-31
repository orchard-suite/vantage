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
export const HELD_HOLDS = 'every agent stays on an older plugin until this is fixed';

/** The title of the item the hub's own low cases file: what is true for people when it is done. */
export const HUB_TITLE = 'Every Vantage page tells a person back from a month away what waits on them';

/** The work item the hub's own low cases file: what fell, and what done looks like. It holds no plugin version. */
export function hubItem(commit: string, failed: readonly Verdict[], reports: string): string {
  return [
    '---',
    `title: "${HUB_TITLE}"`,
    'labels:',
    '  size: S',
    `  short: Hub cases fell at ${short(commit)}`,
    '  priority: high',
    '---',
    `An eval run of main found ${failed.length === 1 ? 'a case' : `${failed.length} cases`} of the hub's own below ${failed.length === 1 ? 'its' : 'their'} bar. The plugin agents load carries none of what ${failed.length === 1 ? 'it reads' : 'they read'}, so ${failed.length === 1 ? 'it holds' : 'they hold'} no version: the hub's pages or Sprout fall short of VAN-0014 until this is fixed.`,
    '',
    '## Why',
    '',
    `The run judged commit \`${short(commit)}\`. Each case here stayed low after a second look:`,
    '',
    ...failed.map((v) => `- \`${v.name}\` scored ${v.score === undefined ? 'nothing' : v.score.toFixed(2)} over ${v.runs} ${v.runs === 1 ? 'run' : 'runs'}. Its bar is ${v.bar.toFixed(2)}.`),
    '',
    `The reports of the run are on the machine that ran it, in \`${reports}\`.`,
    '',
    '## Done when',
    '',
    '- Each case named above scores at or over its bar on an eval run.',
    '',
    '## For the agent',
    '',
    '- VAN-0014 says what a page owes its reader; VAN-5047 says a hub case holds no plugin version.',
    '- `bun scripts/eval-run.ts <case>` judges one case by hand.',
    '',
  ].join('\n');
}

/** The work item a held version files: what fell, at which change, and what done looks like. */
export function heldItem(commit: string, base: string | undefined, changed: readonly string[], failed: readonly Verdict[], reports: string): string {
  const names = failed.map((v) => v.name);
  const title = HELD_TITLE;
  const listed = changed.slice(0, 20).map((p) => `- \`${p}\``);
  return [
    '---',
    `title: "${title}"`,
    `holds: ${HELD_HOLDS}`,
    'labels:',
    '  size: S',
    `  short: Evals fell at ${short(commit)}`,
    '  priority: high',
    '---',
    `An eval run of main found ${names.length === 1 ? 'a case' : `${names.length} cases`} below ${names.length === 1 ? 'its' : 'their'} own recent scores. Agents stay on the last plugin version that passed until this is fixed.`,
    '',
    '## Why',
    '',
    `The run judged commit \`${short(commit)}\`${base ? ` against \`${short(base)}\`, the last commit that passed` : ''}. Each case here stayed low after a second look:`,
    '',
    ...failed.map((v) => `- \`${v.name}\` scored ${v.score === undefined ? 'nothing' : v.score.toFixed(2)} over ${v.runs} ${v.runs === 1 ? 'run' : 'runs'}. Its bar is ${v.bar.toFixed(2)}.`),
    '',
    'The eval inputs that changed:',
    '',
    ...(listed.length ? listed : ['- Every input: this was the first run on its machine.']),
    ...(changed.length > listed.length ? [`- And ${changed.length - listed.length} more.`] : []),
    '',
    `The reports of the run are on the machine that ran it, in \`${reports}\`.`,
    '',
    '## Done when',
    '',
    '- Each case named above scores at or over its bar on an eval run.',
    `- The branch \`${BRANCH}\` moves past \`${short(commit)}\`.`,
    '',
    '## For the agent',
    '',
    '- VAN-5047 and VAN-5061 say how an eval run holds a version; VAN-5014 says how a case is judged.',
    '- `bun scripts/eval-run.ts <case>` judges one case by hand.',
    '',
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

