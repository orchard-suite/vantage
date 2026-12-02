/**
 * Every page loads the one sheet `look.ts` joins, so a class one file styles
 * on its own (a bare `.name` rule) belongs to that file. A second file that
 * styles the same bare class reshapes the first file's markup wherever it
 * loads later. A file that needs another's class scopes it under its own.
 */
import { describe, expect, test } from 'bun:test';
import { Glob } from 'bun';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const DIR = import.meta.dir;

/** Each `*_CSS` template literal in a file, with comments and interpolations blanked. */
function sheets(text: string): string[] {
  return [...text.matchAll(/_CSS\s*=\s*`([\s\S]*?)`;/g)].map((m) => m[1]!.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\$\{[^}]*\}/g, ''));
}

/** The selector of every style rule, at any depth of at-rules. */
function selectors(css: string): string[] {
  const out: string[] = [];
  const open: boolean[] = [];
  let prelude = '';
  for (const ch of css) {
    if (ch === '{') {
      const p = prelude.trim();
      const style = !p.startsWith('@');
      if (style && !open.includes(true)) out.push(p);
      open.push(style);
      prelude = '';
    } else if (ch === '}' || ch === ';') {
      if (ch === '}') open.pop();
      prelude = '';
    } else prelude += ch;
  }
  return out;
}

/** A selector list split on its own commas, never on those inside `:is(...)`. */
function split(list: string): string[] {
  const parts: string[] = [];
  let level = 0;
  let cur = '';
  for (const ch of list) {
    if (ch === '(') level++;
    if (ch === ')') level--;
    if (ch === ',' && level === 0) {
      parts.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  parts.push(cur.trim());
  return parts;
}

const BARE = /^\.([a-z][\w-]*)(?::[\w-]+)*(?:::[\w-]+)?$/;

/** Each bare class, with the files that style it. */
function owners(): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  for (const f of new Glob('*.ts').scanSync(DIR)) {
    if (f.endsWith('.test.ts')) continue;
    for (const css of sheets(readFileSync(join(DIR, f), 'utf8')))
      for (const sel of selectors(css))
        for (const one of split(sel)) {
          const name = BARE.exec(one)?.[1];
          if (name) (map.get(name) ?? map.set(name, new Set()).get(name)!).add(f);
        }
  }
  return map;
}

describe('the hub sheet', () => {
  test('reads the rules it guards', () => {
    expect(owners().get('item-links')).toEqual(new Set(['look-item.ts']));
  });

  test('styles each bare class from one file', () => {
    const shared = [...owners()].filter(([, files]) => files.size > 1).map(([name, files]) => `.${name}: ${[...files].sort().join(', ')}`);
    expect(shared).toEqual([]);
  });
});
