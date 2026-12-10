/**
 * Every page loads the one sheet `look.ts` joins, so a class one file styles
 * on its own (a bare `.name` rule) belongs to that file. A second file that
 * styles the same bare class reshapes the first file's markup wherever it
 * loads later. A file that needs another's class scopes it under its own.
 * A bare class is a part's own name: a state or a variant of another part
 * (`.tl-tag.agent`) never reuses one, or the part's whole look lands on it
 * (VAN-5045).
 */
import { describe, expect, test } from 'bun:test';
import { Glob } from 'bun';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { kitCss } from '@vantage/render';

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

/** States that mean the same thing on every part that wears them. */
const SAME_STATE = new Set(['dragging']);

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

/** Every sheet of the page, the kit's among them, by where it comes from. */
function allSheets(): [string, string][] {
  const out: [string, string][] = [['kit', kitCss('system').replace(/\/\*[\s\S]*?\*\//g, '')]];
  for (const f of new Glob('**/*.ts').scanSync(DIR)) if (!f.endsWith('.test.ts')) for (const css of sheets(readFileSync(join(DIR, f), 'utf8'))) out.push([f, css]);
  return out;
}

/** The classes a selector adds to another class on one element: `.tl-tag.agent` adds `agent`. */
function added(sel: string): string[] {
  const out: string[] = [];
  for (const compound of sel.replace(/\([^)]*\)/g, '').replace(/\[[^\]]*\]/g, '').split(/[\s>+~]+/)) {
    const names = [...compound.matchAll(/\.([a-z][\w-]*)/g)].map((m) => m[1]!);
    out.push(...names.slice(1));
  }
  return out;
}

describe('the hub sheet', () => {
  test('never adds another file\'s part name to a part', () => {
    const bare = new Map<string, string>();
    const adds: [string, string, string][] = [];
    for (const [f, css] of allSheets())
      for (const sel of selectors(css))
        for (const one of split(sel)) {
          const name = BARE.exec(one)?.[1];
          if (name) bare.set(name, f);
          for (const a of added(one)) adds.push([a, one, f]);
        }
    // A file may join two parts it owns; a part another file owns is never a state here.
    const clash = adds.filter(([a, , f]) => bare.has(a) && bare.get(a) !== f && !SAME_STATE.has(a)).map(([a, sel, f]) => `.${a} in ${sel} (${f})`);
    expect(clash).toEqual([]);
  });

  test('reads the rules it guards', () => {
    expect(owners().get('item-links')).toEqual(new Set(['look-item.ts']));
  });

  test('styles each bare class from one file', () => {
    const shared = [...owners()].filter(([, files]) => files.size > 1).map(([name, files]) => `.${name}: ${[...files].sort().join(', ')}`);
    expect(shared).toEqual([]);
  });
});
