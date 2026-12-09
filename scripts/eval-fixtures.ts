/**
 * What an eval's stand-in hub quotes from the engine: the lint of an
 * example, and guide topics as the hub answers them. Each is a file under
 * the case's mocks/vantage/fixtures/, so a case grades what Vantage says
 * today. A case that needs what a hub tells every agent when it connects,
 * which a stand-in cannot send, carries it in its prompt's
 * `append_system_prompt`. `bun run goldens` rewrites them; the test fails when one is stale.
 */
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { guidePart } from '../packages/mcp/src/guide-text.ts';
import { agentInstructions } from '../packages/mcp/src/instructions.ts';

const root = join(import.meta.dir, '..');

export type EvalFixture = { path: string; make: () => string };

/** The CLI's lint of a document, with paths relative to the repository so the text is the same on every machine. */
function lint(example: string): string {
  const run = Bun.spawnSync(['bun', join(root, 'packages/cli/src/main.ts'), 'lint', join(root, example)], { stderr: 'pipe' });
  const text = new TextDecoder().decode(run.stdout) + new TextDecoder().decode(run.stderr);
  return text.replaceAll(`${root}/`, '');
}

function topic(slug: string): string {
  const part = guidePart(slug);
  if (part === undefined) throw new Error(`the guide has no topic ${slug}`);
  return `${part.trimEnd()}\n`;
}

const fixtures = (kase: string) => join(root, 'evals', kase, 'mocks/vantage/fixtures');

/** Each case's guide topics, by slug, as `guide#<slug>` answers them. */
const TOPICS: Record<string, string[]> = {
  'brief-first': ['gestures-the-shape-of-the-sentence', 'the-arc-of-a-diagram-set'],
  'decide-asks-who': ['decision-records-in-a-hub', 'standards'],
  'decide-files-work': ['decision-records-in-a-hub', 'working-with-items'],
  'roadmap-plans-before-writing': ['roadmaps', 'working-with-items'],
  'author-renders': ['nodes', 'relations', 'relation-view', 'paths-numbered-journeys', 'sequence-view', 'working-in-a-hub', 'quality-loop'],
  'author-pages': ['nodes', 'relations', 'doc-a-page-of-prose', 'where-a-page-or-deck-lives', 'working-in-a-hub', 'quality-loop'],
  'review-finds-gaps': ['quality-loop', 'finding-the-story'],
  'goals-job-own-part': ['the-goals-job', 'goals'],
  'recheck-job-judges-change': ['the-recheck-job', 'working-with-items'],
  'triage-job-triages': ['the-triage-job', 'risks-and-requests', 'alignment'],
  'align-weighs-the-problem': ['alignment'],
  'showcase-job-makes-page': ['the-showcase-job', 'showcases'],
  'work-writes-item': ['writing-an-item', 'working-with-items'],
  'work-writes-request': ['writing-an-item', 'working-with-items'],
};

/** Each case's lint fixtures: the file it writes, and the document it lints. */
const LINTS: Record<string, Record<string, string>> = {
  'review-finds-gaps': { 'lint.txt': 'examples/shop/shop.vantage.yaml' },
  'author-renders': { 'lint-sample.txt': 'evals/worlds/authoring/sample/portal.vantage.yaml' },
  'author-pages': { 'lint-sample.txt': 'evals/worlds/authoring/sample/payments.vantage.yaml', 'lint-sample-guide.txt': 'evals/worlds/authoring/sample/payments-guide.vantage.yaml' },
};

/** The cases that hear the connect instructions, as a hub sends them on connect. */
const CONNECTED = ['names-keys-with-titles'];

/** A case's prompt with its `append_system_prompt` set to the connect instructions, the rest as written. */
function connected(kase: string): string {
  const path = join(root, 'evals', kase, 'prompt.md');
  const block = `append_system_prompt: |\n${agentInstructions().split('\n').map((l) => `  ${l}`).join('\n')}\n`;
  return readFileSync(path, 'utf8').replace(/append_system_prompt: \|\n(?: {2}.*\n)*/, block);
}

export const EVAL_FIXTURES: EvalFixture[] = [
  ...CONNECTED.map((kase) => ({ path: join(root, 'evals', kase, 'prompt.md'), make: () => connected(kase) })),
  ...Object.entries(LINTS).flatMap(([kase, files]) =>
    Object.entries(files).map(([file, doc]) => ({ path: join(fixtures(kase), file), make: () => lint(doc) })),
  ),
  ...Object.entries(TOPICS).flatMap(([kase, slugs]) =>
    slugs.map((slug) => ({ path: join(fixtures(kase), `guide-${slug}.md`), make: () => topic(slug) })),
  ),
];
