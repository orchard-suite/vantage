/**
 * Every hub page draws its notices with the one alert and its title with
 * the one page header (VAN-5067 points 2 and 3). A view that draws its own
 * banner, warning, or error line, or its own title heading, fails here, so
 * no page drifts from them again. The chat and the Office pane are other
 * surfaces with their own look; a field's own message under it is the
 * field's, not a notice.
 */
import { describe, expect, test } from 'bun:test';
import { Glob } from 'bun';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const PACKAGES = join(import.meta.dir, '..', '..', '..');

/** The hub's page sources, past tests and the surfaces with a look of their own. */
function sources(pattern: string, own: readonly string[]): string[] {
  return [...new Glob(pattern).scanSync(PACKAGES)].filter((f) => !/\.test\.tsx?$/.test(f) && !/\/(testing|chat|office)\//.test(f) && !own.includes(f)).sort();
}

/** The files that are the alert: the app's, and the viewer's drawn without React. */
const ALERTS = ['app/src/kit/alert.tsx', 'viewer/src/editor/alert.ts'];

/** A class that names a notice: a banner, a warning, an alert, or an error line. */
const NOTICE = /^(?:banner|warning|alert)$|^(?:banner|alert)-|-(?:banner|warning|alert|warn|err|error)$/;
/** The field's own message under a field, from the kit's field grammar. */
const FIELD = new Set(['f-error']);

/** Every class a line names: in className, in the viewer's `h(tag, class)`, in classList, and in className assignments. */
function classesOn(line: string): string[] {
  const lists: string[] = [];
  for (const m of line.matchAll(/className=(?:"([^"]*)"|\{([^}]*)\})/g)) {
    if (m[1] !== undefined) lists.push(m[1]);
    else for (const s of m[2]!.matchAll(/['"`]([^'"`]*)['"`]/g)) lists.push(s[1]!);
  }
  for (const m of line.matchAll(/\bh\(\s*'[\w-]+',\s*'([^']*)'/g)) lists.push(m[1]!);
  for (const m of line.matchAll(/classList\.add\(([^)]*)\)/g)) for (const s of m[1]!.matchAll(/'([^']*)'/g)) lists.push(s[1]!);
  for (const m of line.matchAll(/\.className\s*=\s*['`]([^'`]*)['`]/g)) lists.push(m[1]!);
  return lists.flatMap((l) => l.replace(/\$\{[^}]*\}/g, ' ').split(/\s+/)).filter(Boolean);
}

/** Each place a file draws a notice of its own, as file:line and what it drew. */
function ownNotices(files: readonly string[]): string[] {
  const out: string[] = [];
  for (const f of files)
    readFileSync(join(PACKAGES, f), 'utf8')
      .split('\n')
      .forEach((line, i) => {
        const roles = [...line.matchAll(/role(?:=|:\s*|',\s*)["']?(alert|note)\b/g)].map((m) => `role ${m[1]}`);
        const named = classesOn(line).filter((c) => NOTICE.test(c) && !FIELD.has(c));
        for (const what of [...roles, ...named]) out.push(`${f}:${i + 1} ${what}`);
      });
  return out;
}

describe('one look', () => {
  const pages = [...sources('app/src/**/*.tsx', ALERTS), ...sources('viewer/src/**/*.ts', ALERTS)];

  test('reads the pages it guards', () => {
    expect(pages).toContain('app/src/views/item.tsx');
    expect(pages).toContain('viewer/src/diag.ts');
    // It would catch a notice drawn by hand.
    expect(classesOn(`<p className="ws-warn" role="alert">`)).toEqual(['ws-warn']);
    expect(classesOn(`const d = h('div', 'v-banner');`)).toEqual(['v-banner']);
  });

  test('no page draws its own banner, warning, or error line', () => {
    expect(ownNotices(pages)).toEqual([]);
  });

  test('no page draws its own title heading', () => {
    const own = sources('app/src/**/*.tsx', ['app/src/kit/marks.tsx']).flatMap((f) =>
      readFileSync(join(PACKAGES, f), 'utf8')
        .split('\n')
        .flatMap((line, i) => (/<h1\b/.test(line) ? [`${f}:${i + 1}`] : [])),
    );
    expect(own).toEqual([]);
  });
});

describe('secret boxes', () => {
  /** A box of type password, in markup, in a prop, or set on an element. */
  const PASSWORD = /\btype\s*[:=]\s*\{?\s*(?:[^\n}>]*\?[^\n}>]*)?\\?["'`]password["'`\\]|setAttribute\(\s*['"]type['"]\s*,\s*['"]password['"]/;

  test('no page has a password box, which a browser offers to save: a secret goes in `secretBox`', () => {
    const files = [...new Glob('{app/src,viewer/src,render/src,hub/src/web}/**/*.{ts,tsx}').scanSync(PACKAGES)].filter((f) => !/\.test\.tsx?$/.test(f));
    expect(files.filter((f) => PASSWORD.test(readFileSync(join(PACKAGES, f), 'utf8')))).toEqual([]);
  });
});
