/**
 * The app's Tailwind theme has no values of its own: every color, face,
 * size, radius, shadow, and easing it names reads a variable the tokens
 * write (packages/render/src/tokens.ts), so no value has a second home.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { shellCss } from '../../hub/src/web/look.ts';

const css = readFileSync(resolve(import.meta.dir, 'app.css'), 'utf8');
const theme = css.slice(css.indexOf('@theme inline {'), css.indexOf('}', css.indexOf('@theme inline {')));

describe("the app's theme", () => {
  test('every entry reads a variable the tokens define, or is a reset or a keyword', () => {
    const defined = new Set([...shellCss().matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
    const entries = [...theme.matchAll(/^\s*(--[\w-]+(?:-\*)?):\s*([^;]+);/gm)].map((m) => [m[1]!, m[2]!.trim()] as const);
    expect(entries.length).toBeGreaterThan(30);
    const own = entries.filter(([name, value]) => !name.endsWith('-*') && !['transparent', 'currentColor'].includes(value) && !/^var\(--[\w-]+\)$/.test(value));
    expect(own).toEqual([]);
    const missing = entries.flatMap(([, value]) => [...value.matchAll(/var\((--[\w-]+)\)/g)].map((m) => m[1]!)).filter((v) => !defined.has(v));
    expect(missing).toEqual([]);
  });
});
