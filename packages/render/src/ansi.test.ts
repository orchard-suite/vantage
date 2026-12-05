import { describe, expect, test } from 'bun:test';
import { ansiHtml, stripAnsi } from './ansi.ts';
import { renderDoc } from './doc.ts';

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

describe('terminal color codes', () => {
  test('a color run draws in the theme color, and a reset ends it', () => {
    expect(ansiHtml('\x1b[32m+\x1b[0m create', esc)).toBe('<span style="color:var(--path-emerald)">+</span> create');
  });

  test('bold and color stack, and bright colors map to the same hue', () => {
    expect(ansiHtml('\x1b[1;91mgone\x1b[22m x\x1b[0m', esc)).toBe('<span style="color:var(--path-red);font-weight:var(--w-strong)">gone</span><span style="color:var(--path-red)"> x</span>');
  });

  test('a code with no look and a stray escape leave nothing behind', () => {
    expect(stripAnsi('a\x1b[2Kb\x1b]8;;https://x\x07c\x1bd')).toBe('abcd');
    expect(ansiHtml('\x1b[38;5;208m<x>\x1b[0m', esc)).toBe('&lt;x>');
  });

  test('a fenced plan draws its colors, and prose drops the codes', () => {
    const html = renderDoc('p', 'Plan \x1b[1mhere\x1b[0m:\n\n```\n\x1b[33m~\x1b[0m update\n```\n').html;
    expect(html).toContain('<p>Plan here:</p>');
    expect(html).toContain('<code class="v-ansi"><span style="color:var(--path-amber)">~</span> update');
    expect(html).not.toContain('\x1b');
  });
});
