/**
 * Every look value has one home. A color, a radius, a shadow, or a motion
 * value lives in `packages/render/src/tokens.ts` (the chrome and the hub
 * pages) or `packages/render/src/theme.ts` (the picture); a size the layout
 * keeps lives in `packages/layout/src/style.ts`. Everywhere else names it.
 * Comments are skipped: a doc comment may quote a value it explains.
 */
import { describe, expect, test } from 'bun:test';
import { Glob } from 'bun';
import { join } from 'node:path';
import { tokenCss } from '../packages/render/src/tokens.ts';
import { sourceTexts } from './source-texts.ts';

const ROOT = join(import.meta.dir, '..');

const HOMES = new Set(['packages/render/src/tokens.ts', 'packages/render/src/theme.ts', 'packages/layout/src/style.ts']);

/** Files that hold a foreign format's own colors, never the look's. */
const FOREIGN = new Map([
  // CSS's named colors, as hex, for reading another tool's files.
  ['packages/import/src/css-colors.ts', 'the CSS named color table an import reads'],
  ['packages/import/src/pptx.ts', "PowerPoint's own colors for a theme slot a template leaves out"],
  ['packages/app/src/chat/markdown/clipboard-tables.ts', 'the colors a copied table carries into another app, which has no tokens'],
  ['packages/app/src/chat/markdown/table-png.ts', 'the white paper under a table copied as a picture, and the test that reads a color as see-through'],
  ['packages/app/src/chat/markdown/table-png-paint.ts', 'the black or white a tick is drawn in over a fill of any color, in a table copied as a picture'],
]);

/** Top-level numbers in the layout and the renderer that are not sizes: counts, ratios, times, and budgets. */
const NOT_SIZES = new Map([
  ['packages/render/src/site-index.ts:SITE_TEXT_LIMIT', "how many characters of a page a site's search index carries"],
  ['packages/render/src/style/preview.ts:PREVIEW_SLIDES', 'how many slides of each deck the builder draws'],
  ['packages/render/src/doc-prompt.ts:PROMPT_MAX_CHARS', 'the most characters a prompt in a page holds'],
  ['packages/render/src/prompt-blanks.ts:BLANK_MAX_CHARS', 'the most characters a blank in a prompt takes'],
  ['packages/render/src/deck/blocks.ts:TABLE_LIMIT', 'the most rows a table block reads, as an Orrery table'],
  ['packages/layout/src/scope.ts:DEPTH_CAP', 'how many levels deep a scope opens'],
  ['packages/layout/src/loop.ts:LOOP_MIN', 'how many boxes a path goes round'],
  ['packages/layout/src/legibility.ts:DETOUR', 'a ratio of route length to distance'],
  ['packages/layout/src/timeline.ts:DAY', 'milliseconds in a day'],
  ['packages/layout/src/timeline.ts:DAILY_TICKS_MAX_DAYS', 'a span in days'],
  ['packages/layout/src/timeline.ts:WEEKLY_TICKS_MAX_DAYS', 'a span in days'],
  ['packages/layout/src/timeline.ts:ORDER_SEARCH_MAX_ITEMS', 'a count of items'],
  ['packages/layout/src/roadmap/common.ts:MS_PER_DAY', 'milliseconds in a day'],
  ['packages/layout/src/roadmap/lanes.ts:SHELF_NAMES', 'a count of titles'],
  ['packages/layout/src/roadmap/common.ts:WEEK', 'days in a week'],
  ['packages/layout/src/roadmap/run-lane.ts:MINUTE', 'milliseconds in a minute'],
  ['packages/layout/src/roadmap/folded-lane.ts:MINUTE', 'milliseconds in a minute'],
  ['packages/layout/src/roadmap/schedule.ts:STUCK_QUIET', 'minutes a builder is quiet before it looks stuck'],
  ['packages/layout/src/roadmap/schedule.ts:QUIET_SHOWN', 'minutes a builder is quiet before a card says so'],
  ['packages/layout/src/roadmap/run-lane.ts:HOUR', 'minutes in an hour'],
  ['packages/layout/src/roadmap/schedule.ts:SCHEDULE_HOURS', 'the least hours a schedule shows'],
  ['packages/layout/src/roadmap/schedule.ts:SPAN_ROOM', 'minutes a schedule runs past its latest end'],
  ['packages/layout/src/roadmap/timeline.ts:WEEKLY_MAX_DAYS', 'a span in days'],
  ['packages/layout/src/text/measure.ts:FALLBACK', 'a width ratio for a glyph the tables lack'],
  ['packages/render/src/doc-coverage.ts:PROSE_WORDS', 'a count of words'],
  ['packages/render/src/doc-coverage.ts:LISTED', 'a count of rows'],
  ['packages/render/src/doc-pages.ts:LISTED', 'a count of rows'],
  ['packages/render/src/deck/parse.ts:STATEMENT_WORDS', 'a count of words'],
  ['packages/render/src/png.ts:PNG_PIXEL_BUDGET', 'a memory budget in pixels'],
  ['packages/render/src/png.ts:PNG_MIN_SCALE', 'a ratio'],
]);

function sources(pattern: string): string[] {
  return [...new Glob(pattern).scanSync(ROOT)].filter((f) => !/\.test\.tsx?$/.test(f) && !HOMES.has(f)).sort();
}

/** The file's lines with comments blanked, so a line number still points at the source. */
function code(text: string): string[] {
  const blanked = text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
  return blanked.split('\n').map((l) => l.replace(/(^|[^:'"`\\])\/\/.*$/, '$1'));
}

const COLOR = /(?<![&\w])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![\w-])|\b(?:rgba?|hsla?)\(/;
const RADIUS = /border-radius:\s*(?!0[\s;}'"`]|var\(|inherit|50%)[0-9.]+(?:px|r?em)/;
/** A shadow with a blur: a layer whose third length is not zero. A ring (`0 0 0 2px`) draws an edge and is not a shadow. */
function blurred(line: string): boolean {
  for (const m of line.matchAll(/box-shadow:([^;}'"`]*)/g)) {
    for (const layer of m[1]!.split(/,(?![^(]*\))/)) {
      const n = layer.trim().replace(/^inset\s+/, '').split(/\s+/);
      if (n.length >= 3 && n.slice(0, 3).every((x) => /^-?[0-9.]+(?:px)?$/.test(x)) && parseFloat(n[2]!) !== 0) return true;
    }
  }
  return false;
}
const SHADOW = { test: blurred };
const MOTION = /(?:transition|animation)(?:-duration|-delay)?:[^;}'"`]*?(?<![\w.-])(?!0m?s\b)[0-9]*\.?[0-9]+m?s\b|cubic-bezier\(/;

async function hits(pattern: string, re: { test(line: string): boolean }, skip: ReadonlyMap<string, string> = new Map()): Promise<string[]> {
  const out: string[] = [];
  for (const [f, text] of await sourceTexts(ROOT, sources(pattern))) {
    if (skip.has(f)) continue;
    code(text).forEach((l, i) => {
      if (re.test(l)) out.push(`${f}:${i + 1}`);
    });
  }
  return out;
}

const CHROME = 'packages/*/src/**/*.{ts,tsx,css}';

/** The code of a file with comments and string text blanked (template expressions kept), so a column still points at the source. */
function codeOnly(text: string): string[] {
  let out = '';
  const stack: ('code' | 'tpl')[] = ['code'];
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!, next = text[i + 1];
    const top = stack[stack.length - 1];
    if (top === 'tpl') {
      if (c === '\\') { out += '  '; i++; continue; }
      if (c === '`') { stack.pop(); out += c; continue; }
      if (c === '$' && next === '{') { stack.push('code'); out += '${'; i++; continue; }
      out += c === '\n' ? '\n' : ' ';
      continue;
    }
    if (c === '/' && next === '/') { while (i < text.length && text[i] !== '\n') { out += ' '; i++; } out += '\n'; continue; }
    if (c === '/' && next === '*') { const end = text.indexOf('*/', i + 2); const chunk = text.slice(i, end + 2); out += chunk.replace(/[^\n]/g, ' '); i = end + 1; continue; }
    if (c === "'" || c === '"') { let j = i + 1; while (j < text.length && text[j] !== c) j += text[j] === '\\' ? 2 : 1; out += c + ' '.repeat(j - i - 1) + c; i = j; continue; }
    if (c === '`') { stack.push('tpl'); out += c; continue; }
    if (c === '{' && stack.length > 1) depth++;
    if (c === '}' && stack.length > 1) { if (depth === 0) { stack.pop(); out += c; continue; } depth--; }
    out += c;
  }
  return out.split('\n');
}

/**
 * Numbers in the layout engine that are not sizes, by what surrounds them.
 * Each pattern sees the line with the number under test written as `#`.
 * A non-integer is never checked: a size is whole pixels, a ratio or a
 * fraction along a line is not. 0, 1, and 2 are arithmetic.
 */
const NOT_A_SIZE: readonly { readonly file?: string; readonly re: RegExp; readonly why: string }[] = [
  { re: /for \(let \w+ = 0; \w+ <=? #/, why: 'how many times a loop runs' },
  { re: /\+\+ [<>]=? #/, why: 'a guard on how many times a loop runs' },
  { re: /\.(?:length|size)\s*(?:[<>]=?|===?|!==?|[-+*])\s*#/, why: 'a count' },
  { re: /\* #\) \/ \d+|\* \d+\) \/ #/, why: 'rounding to hundredths' },
  { re: /\b[sS]core\s*(?:[-+]?=)\s*[^;]*#|[sS]core\s*[<>]=?\s*#/, why: 'a placement or quality score' },
  { re: /\.slice\(0, #\)/, why: 'how many characters or items to keep' },
  { re: /wrapText\(.*, #(?:, \d+\.\d+)?\)/, why: 'how many lines text may wrap to' },
  { re: /% #/, why: 'a cycle length' },
  { re: /\(n \* # \+ /, why: 'the multiplier of a string hash' },
  { re: /\/ #/, why: 'a fraction' },
  { file: 'arrange/flow.ts', re: /ROLE_RANK|rank >= #/, why: 'the rank of a role' },
  { file: 'explore.ts', re: /limit = #|internal >= #/, why: 'how many candidates, and how many inside' },
  { file: 'slide-chart.ts', re: /Math\.abs\(v\) < # \?/, why: 'a number under ten keeps one place' },
  { file: 'labels.ts', re: /far = k >= 2 \? #/, why: 'the penalty for a far spot' },
  { file: 'relation.ts', re: /n \+= #/, why: 'how many conflicts a touch counts as' },
  { file: 'route.ts', re: /\b\w+(?:Cost|Factor|Weight): #/, why: "the router's costs and factors" },
  { file: 'route.ts', re: /cells \* #|& #|>> #|> 90000 \? #/, why: 'four directions packed into a cell index, and the search window on a huge grid' },
  { file: 'ports.ts', re: /^(?=.*(?:atan2|mod\(|v % )).*#/, why: 'angles in degrees' },
  { file: 'timeline.ts', re: /crossings \* #|tangles \* #/, why: "the row order's costs" },
  { file: 'timeline.ts', re: /^(?=.*\b(?:step|setUTCDate|getUTCDay)\b).*#/, why: 'days in a week and a month' },
  { file: 'text/measure.ts', re: /maxLines = #/, why: 'how many lines text may wrap to' },
  { file: 'roadmap/lanes.ts', re: /\bat\(#\)/, why: "a line's place on a card, counted from its top" },
  { file: 'roadmap/fixture.ts', re: /#/, why: 'a fixture roadmap: its counts of parts and its days' },
  { file: 'goals/fixture.ts', re: /#/, why: 'a fixture goal tree: its counts of goals and its made-up numbers' },
  { file: 'roadmap/schedule-fixture.ts', re: /#/, why: 'a fixture schedule: its minutes, ranks, and counts' },
  { file: 'goals/tree.ts', re: /Math\.round\(\w+(?:\.\w+)? \* #\)/, why: 'a share or a progress said as a percent' },
  { file: 'golden.ts', re: /goalForest\(#\)/, why: 'how many goals a kept tree holds' },
  { file: 'golden.ts', re: /Math\.round\(m\.w \* #\)/, why: 'a branch width kept to a tenth' },
];

describe('one home for every look value', () => {
  test('colors live in tokens.ts or theme.ts', async () => {
    expect(await hits(CHROME, COLOR, FOREIGN)).toEqual([]);
  });

  test('radii live in tokens.ts', async () => {
    expect(await hits(CHROME, RADIUS)).toEqual([]);
  });

  test('shadows live in tokens.ts', async () => {
    expect(await hits(CHROME, SHADOW)).toEqual([]);
  });

  test('motion lives in tokens.ts', async () => {
    expect(await hits(CHROME, MOTION)).toEqual([]);
  });

  // A style that names a token nobody sets draws nothing and says nothing: a link looks like plain text.
  test('a name no token has is never drawn from', async () => {
    const files = [...sources('packages/hub/src/web/look*.ts'), ...sources('packages/render/src/*.ts')];
    const setters = sources('packages/{hub,app,render}/src/**/*.{ts,tsx}');
    const text = new Map((await sourceTexts(ROOT, [...new Set([...files, ...setters])])).map(([f, body]) => [f, code(body).join('\n')] as const));
    const known = new Set(tokenCss('system').match(/--[a-z0-9-]+(?=:)/g));
    for (const body of text.values()) for (const m of body.matchAll(/(?<!var\()--[a-z0-9-]+/g)) known.add(m[0]);
    // `kit.ts` sets each family's five from the theme.
    const family = /^--(?:slate|blue|violet|emerald|lime|amber|red|teal|pink|orange)-(?:fill|stroke|text|soft|soft-stroke)$/;
    const out = files.flatMap((f) => [...text.get(f)!.matchAll(/var\((--[a-z0-9-]+)\)/g)].filter((m) => !known.has(m[1]!) && !family.test(m[1]!)).map((m) => `${f} ${m[1]}`));
    expect(out).toEqual([]);
  });

  test('layout and render sizes live in style.ts', async () => {
    const out: string[] = [];
    for (const pattern of ['packages/layout/src/**/*.ts', 'packages/render/src/**/*.ts']) {
      for (const [f, text] of await sourceTexts(ROOT, sources(pattern))) {
        code(text).forEach((l, i) => {
          const m = /^(?:export )?const ([A-Za-z_][\w]*)\s*(?::\s*number)?\s*=\s*-?[0-9][0-9_.]*\s*;/.exec(l);
          if (m && !NOT_SIZES.has(`${f}:${m[1]}`)) out.push(`${f}:${i + 1} ${m[1]}`);
        });
      }
    }
    expect(out).toEqual([]);
  });

  test('the layout engine writes no size inline', async () => {
    const out: string[] = [];
    for (const [f, text] of await sourceTexts(ROOT, sources('packages/layout/src/**/*.ts'))) {
      const rel = f.replace('packages/layout/src/', '');
      codeOnly(text).forEach((l, i) => {
        const declared = /^(?:export )?const ([A-Za-z_]\w*)\s*(?::\s*number)?\s*=\s*-?[0-9][0-9_.]*\s*;/.exec(l);
        if (declared && NOT_SIZES.has(`${f}:${declared[1]}`)) return;
        for (const m of l.matchAll(/(?<![\w.$])\d+(?![\w.])/g)) {
          if (['0', '1', '2'].includes(m[0])) continue;
          const marked = `${l.slice(0, m.index)}#${l.slice(m.index! + m[0].length)}`;
          if (NOT_A_SIZE.some((a) => (!a.file || a.file === rel) && a.re.test(marked))) continue;
          out.push(`${f}:${i + 1} ${m[0]}`);
        }
      });
    }
    expect(out).toEqual([]);
  });
});
