// upstream: t3code packages/shared/src/markdownMath.test.ts@7c6d78336c9655ac43953bbe0d82c0fa165269a2
// The cases of upstream's math parser test, and the math cases of its tree
// test, read from the tree this chat draws. Two are left out: where a formula
// sits in the source, which upstream keeps for its editor and this parser does
// not record, and a formula as a picture, which is the renderer's and is
// tested with it.
import { describe, expect, it } from 'bun:test';
import type { Element, ElementContent, Root } from 'hast';
import { markdownTree } from './markdown-hast.ts';
import { mathElement } from './math.logic.ts';
import { markdownPlainText } from '../announce/markdown-plain-text.ts';

const isMath = (node: ElementContent): node is Element => node.type === 'element' && node.properties['dataMarkdownMath'] !== undefined;

function walk(node: Root | Element, visit: (node: ElementContent) => boolean): void {
  for (const child of node.children) {
    if (child.type === 'doctype' || child.type === 'comment') continue;
    if (visit(child) && child.type === 'element') walk(child, visit);
  }
}

/** Formulas as `[kind, tex]`, in the order they are written. */
function formulas(markdown: string): [string, string][] {
  const found: [string, string][] = [];
  walk(markdownTree(markdown, { math: true }), (node) => {
    if (!isMath(node)) return true;
    const tex = node.children[0];
    found.push([String(node.properties['dataMarkdownMath']), tex?.type === 'text' ? tex.value : '']);
    return false;
  });
  return found;
}

/** The words of the answer: no code, and no formula. */
function text(markdown: string): string {
  let words = '';
  walk(markdownTree(markdown, { math: true }), (node) => {
    if (node.type === 'text') words += node.value;
    return node.type === 'element' && node.tagName !== 'code' && !isMath(node);
  });
  return words;
}

const tags = (markdown: string): string[] => markdownTree(markdown, { math: true }).children.flatMap((node) => (node.type === 'element' ? [node.tagName] : []));

describe('chat math parsing', () => {
  it('reads the four delimiters models emit', () => {
    expect(formulas('Inline $x^2$ and \\(y_1\\), display $$a+b$$ and \\[c\\].')).toEqual([
      ['inline', 'x^2'],
      ['inline', 'y_1'],
      ['display', 'a+b'],
      ['display', 'c'],
    ]);
  });

  it('reads display blocks on their own lines', () => {
    expect(formulas('$$\n\\frac{a}{b}\n$$')).toEqual([['display', '\\frac{a}{b}']]);
    expect(formulas('Where\n\\[\n\\begin{aligned} a &= b \\\\ c &= d \\end{aligned}\n\\]\nholds.')).toEqual([['display', '\\begin{aligned} a &= b \\\\ c &= d \\end{aligned}']]);
    expect(tags('Where\n\\[\nx\n\\]\nholds.')).toEqual(['p', 'span', 'p']);
  });

  it('keeps block syntax inside display blocks as TeX', () => {
    expect(formulas('\\[\nx\n- y\n# z\n\\]\nafter')).toEqual([['display', 'x\n- y\n# z']]);
    expect(formulas('> $$\n> x\n> $$')).toEqual([['display', 'x']]);
    expect(formulas('- first\n\n  $$\n  x\n  $$\n- second')).toEqual([['display', 'x']]);
    // Content on the opening line is no fence; it stays one formula.
    expect(formulas('$$x^2\n+y^2$$')).toEqual([['display', 'x^2\n+y^2']]);
    expect(formulas('$$\na = 1 \\\\\n\nb = 2\n$$')).toEqual([['display', 'a = 1 \\\\\n\nb = 2']]);
    expect(text('$$E=mc^2')).toBe('$$E=mc^2');
  });

  it('keeps prices, shell variables, and skill tokens as prose', () => {
    for (const prose of [
      'It costs $5 and $10.',
      'Budget $5-$10 per seat, or $20,000-$30,000 a year.',
      'Plans are $5/$10 monthly.',
      'Pay $5,$10 now.',
      'Run $browser then $deploy on it.',
      'Set $HOME before running.',
      'Set $HOME,$PATH before running.',
      'Set $HOME, $PATH before running.',
      'Set $HOME,$_PATH before running.',
      'Set $home,$path before running.',
      'Set $HOME,${PATH} before running.',
      'Set $HOME,$? before running.',
      'Set $HOME,$@ before running.',
      'Set $HOME,$(pwd) before running.',
      'Pay $1,000,$2,000 now.',
      'Costs $34.58 and $15.00 in all.',
    ]) {
      expect(formulas(prose)).toEqual([]);
      expect(text(prose)).toBe(prose);
    }
  });

  it('leaves code, escapes, links, and citations alone', () => {
    for (const [markdown, rendered] of [
      ['Use `$x$` in code.', 'Use  in code.'],
      ['It costs $5 and $10, and `$HOME` stays code.', 'It costs $5 and $10, and  stays code.'],
      ['Export $PATH, then `$HOME`.', 'Export $PATH, then .'],
      ['\\(a `\\)` b', '(a  b'],
      ['Set $TOKEN, then open [users](https://quay.example/v1.0/users?$select=id).', 'Set $TOKEN, then open users.'],
      ['Set $TOKEN, then open <https://quay.example/v1.0/users?$select=id>.', 'Set $TOKEN, then open https://quay.example/v1.0/users?$select=id.'],
      ['Set $TOKEN, then open https://quay.example/v1.0/users?$select=id now.', 'Set $TOKEN, then open https://quay.example/v1.0/users?$select=id now.'],
      ['```\n$x$ \\(y\\)\n```', ''],
      ['Escaped \\$x\\$ stays.', 'Escaped $x$ stays.'],
      ['Escaped \\\\(x\\\\) stays.', 'Escaped \\(x\\) stays.'],
      ['See [docs](https://example.com/\\(a\\)) here.', 'See docs here.'],
      ['As shown in \\[1\\] and \\[2, 3\\].', 'As shown in [1] and [2, 3].'],
    ] as const) {
      expect(formulas(markdown)).toEqual([]);
      expect(text(markdown)).toBe(rendered);
    }
  });

  it('keeps TeX escapes inside formulas', () => {
    expect(formulas('Cost $a\\$b$ and \\(\\left(x\\right)\\).')).toEqual([
      ['inline', 'a\\$b'],
      ['inline', '\\left(x\\right)'],
    ]);
  });

  it('reads math beside money, and keeps the money', () => {
    const markdown = 'Costs $34.58 and $15.00, and $x^2 \\text{ for } n$ is math.\n\n$$\na\n$$';
    expect(formulas(markdown)).toEqual([
      ['inline', 'x^2 \\text{ for } n'],
      ['display', 'a'],
    ]);
    expect(text(markdown)).toBe('Costs $34.58 and $15.00, and  is math.');
    expect(formulas('Pasted: $a\u001bb + c$')).toEqual([['inline', 'a\u001bb + c']]);
  });

  it('shows unfinished formulas as text while a response initiatives', () => {
    const message = 'Energy \\(E = mc^2\\) and $$\\sum_i x_i$$ done.';
    for (let end = 0; end <= message.length; end++) {
      expect(() => markdownTree(message.slice(0, end), { math: true })).not.toThrow();
    }
    expect(text('Energy \\(E = mc')).toBe('Energy (E = mc');
    expect(formulas('$$\nx^2')).toEqual([]);
    expect(text('$$\n\\frac{a}{b}')).toBe('$$\n\\frac{a}{b}');
    expect(formulas('\\[\nx^2\n- y')).toEqual([]);
    expect(formulas(message)).toEqual([
      ['inline', 'E = mc^2'],
      ['display', '\\sum_i x_i'],
    ]);
  });

  it('keeps a paragraph whole when a line of it only looks like a block of math', () => {
    expect(tags('The total is\n$$5 and climbing')).toEqual(['p']);
    expect(tags('As in\n\\[\nthe first note')).toEqual(['p']);
  });

  it('reads a closed fence of math as a formula, and one still open as code', () => {
    expect(formulas('```math\nx^2\n```')).toEqual([['display', 'x^2']]);
    expect(formulas('~~~math\nx^2\n~~~~')).toEqual([['display', 'x^2']]);
    expect(formulas('```math\nx^2')).toEqual([]);
    expect(tags('```math\nx^2')).toEqual(['pre']);
    expect(formulas('```mathematica\nx^2\n```')).toEqual([]);
  });

  it('does not slow on a long answer of openers that never close', () => {
    const started = performance.now();
    expect(formulas(`${'\\[\n'.repeat(4000)}`)).toEqual([]);
    expect(formulas('\\(a '.repeat(4000))).toEqual([]);
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

describe('math in tables', () => {
  const cells = (markdown: string): number[] => {
    const rows: number[] = [];
    walk(markdownTree(markdown, { math: true }), (node) => {
      if (node.type === 'element' && node.tagName === 'tr') rows.push(node.children.length);
      return true;
    });
    return rows;
  };

  it.each(['\\(\\frac{1}{|x|}\\)', '$|x| + |y|$'])('keeps pipes inside %s in one cell', (formula) => {
    const source = `| Name | Value |\n| --- | --- |\n| x | ${formula} |\n\n- [ ] next`;
    expect(tags(source)).toEqual(['table', 'ul']);
    expect(cells(source)).toEqual([2, 2]);
    expect(formulas(source)).toEqual([['inline', formula.replace(/^\\\(|\\\)$|^\$|\$$/g, '')]]);
  });

  it('cuts a row at a pipe that only code, a link, or money stands beside', () => {
    const source = '| [a](https://example.com/$x) | `$x` | y$ |\n| --- | --- | --- |';
    expect(cells(source)).toEqual([3]);
    expect(formulas(source)).toEqual([]);
    expect(formulas('| $5 | $10 |\n| --- | --- |\n| `$a|b$` | c |')).toEqual([]);
  });
});

describe('the element a formula draws in', () => {
  it('carries the source a copy puts on the clipboard', () => {
    expect(mathElement('x^2', false).properties).toMatchObject({ dataMarkdownMath: 'inline', dataMarkdownCopy: '\\(x^2\\)', dir: 'ltr' });
    expect(mathElement('x^2', true).properties).toMatchObject({ dataMarkdownMath: 'display', dataMarkdownCopy: '\\[\nx^2\n\\]\n\n' });
  });
});

describe('math switched off', () => {
  it('reads every formula as the text it was written as', () => {
    const markdown = 'Inline $x^2$ and \\(y\\).\n\n$$\nz\n$$\n\n```math\nw\n```';
    let found = 0;
    walk(markdownTree(markdown), (node) => {
      if (isMath(node)) found += 1;
      return true;
    });
    expect(found).toBe(0);
    expect(markdownTree(markdown).children.flatMap((node) => (node.type === 'element' ? [node.tagName] : []))).toEqual(['p', 'p', 'pre']);
    expect(formulas(markdown)).toHaveLength(4);
  });
});

describe('a formula read aloud', () => {
  it('is said as its source, without its marks', () => {
    expect(markdownPlainText('The area is $A = \\pi r^2$ and it costs $5.', 'https://hub.example')).toBe('The area is A = \\pi r^2 and it costs $5.');
  });
});
