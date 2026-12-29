/**
 * One word for each idea (VAN-0013). The guide's glossary lists the words
 * that retire; none of them is left in the text the app shows, the text
 * the hub and its tools answer with, or the prose of the guide and the
 * skills. A name typed in a file or a call stays, in code font.
 */
import { describe, expect, test } from 'bun:test';
import { Glob } from 'bun';
import { join } from 'node:path';
import { shownNodes } from './plain-words.ts';
import { glossary, proseLines, retired } from './words.ts';

const ROOT = join(import.meta.dir, '..');
const GUIDE = 'docs/agent-guide.md';

/** Where words a person or an agent reads are written in code. */
const CODE = ['packages/app/src/**/*.tsx', 'packages/app/src/**/*.ts', 'packages/hub/src/**/*.ts', 'packages/mcp/src/**/*.ts', 'packages/viewer/src/**/*.ts', 'packages/render/src/**/*.ts', 'packages/cli/src/**/*.ts'];

/** Where they are written as Markdown. */
const PROSE = [GUIDE, 'skills/**/*.md', 'hooks/**/*.md'];

/** Files no person or agent reads: tests, fixtures, demo data, and migrations. */
const NOT_READ = [/\.test\.tsx?$/, /\/testing\//, /fixture/, /\/migrations\//, /\/evals\//];

async function files(globs: readonly string[]): Promise<string[]> {
  return globs.flatMap((p) => [...new Glob(p).scanSync(ROOT)]).filter((f) => !NOT_READ.some((r) => r.test(f))).sort();
}

/** A noun handed to the helper that counts it into a sentence. */
const PLURAL = /\bplural\([^,()]+,\s*['"]([^'"]+)['"]/g;

/**
 * A string as a reader takes its words: code font is a name typed, and an
 * outline row's first column (`routines  what it holds`) is an address.
 */
const said = (text: string): string => text.replace(/^['"`]|['"`]$/g, '').replace(/`[^`]*`/g, '').replace(/^[\w#./:-]+ {2}/, '');

/** A retired word a page uses in its everyday sense, each with why. Keyed by the file and the exact text. */
const EVERYDAY = new Map<string, string>([
  ['packages/hub/src/cards/fields.ts: My work', "the person's own work, the title of their card about it (VAN-5096), never the page that was named so"],
  ['packages/hub/src/badges/catalog.ts: Clear Desk', "a badge's name: a desk with nothing left on it (VAN-5102)"],
]);

const guide = await Bun.file(join(ROOT, GUIDE)).text();
const words = retired(guide);

describe("Vantage's words", () => {
  test('the glossary retires the words VAN-0013 names', () => {
    expect(words.map((w) => w.word)).toEqual(expect.arrayContaining(['initiative', 'outcome', 'stream', 'workstream', 'Desk', 'routine', 'hand-out', 'at rest', 'resting', 'workspace']));
    expect(glossary(guide)).toContain('#### Epic {#word-epic}');
  });

  test('no retired word is shown or answered in code', async () => {
    const found: string[] = [];
    for (const f of await files(CODE)) {
      const src = await Bun.file(join(ROOT, f)).text();
      for (const s of shownNodes(f, src, true)) {
        const raw = s.spans.map(([from, to]) => said(src.slice(from, to))).join(' … ');
        const hit = words.find((w) => w.pattern.test(raw));
        if (hit && !EVERYDAY.has(`${f}: ${s.text}`)) found.push(`${f}:${s.line} "${s.text}": "${hit.word}" retired (guide#vantages-words)`);
      }
      // A lone noun counted into a sentence is shown too: plural(n, 'outcome').
      for (const [i, line] of (await Bun.file(join(ROOT, f)).text()).split('\n').entries()) {
        for (const m of line.matchAll(PLURAL)) {
          const hit = words.find((w) => w.pattern.test(m[1]!));
          if (hit) found.push(`${f}:${i + 1} plural "${m[1]}": "${hit.word}" retired (guide#vantages-words)`);
        }
      }
    }
    expect(found).toEqual([]);
    // It parses every code file: the file's processor limit holds its cost, not bun's timeout on a busy machine.
  }, 120_000);

  test('no retired word is left in the prose of the guide or a skill', async () => {
    const found: string[] = [];
    for (const f of await files(PROSE)) {
      for (const l of proseLines(await Bun.file(join(ROOT, f)).text())) {
        const hit = words.find((w) => w.pattern.test(l.text));
        if (hit) found.push(`${f}:${l.line}: "${hit.word}" retired (guide#vantages-words)`);
      }
    }
    expect(found).toEqual([]);
  });

  test('prose skips code, links, and the glossary itself', () => {
    const md = "## Vantage's words {#vantages-words}\n\n- **Replaces:** outcome\n\n## Next\n\nThe `outcome` field, [a](x/outcome).\n\n```\noutcome\n```\nAn outcome.";
    expect(proseLines(md).map((l) => l.line)).toEqual([5, 7, 12]);
    expect(retired(md).map((w) => w.word)).toEqual(['outcome']);
  });
});
