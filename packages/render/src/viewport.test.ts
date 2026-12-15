/** Every page sets the one viewport in viewport.ts, so no page zooms in on its own when a field takes focus. */
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { VIEWPORT } from './viewport.ts';

const ROOT = join(import.meta.dir, '..', '..', '..');
const HOME = join('packages', 'render', 'src', 'viewport.ts');

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return e.name === 'node_modules' || e.name === 'dist' ? [] : sources(path);
    return /\.(ts|tsx|html)$/.test(e.name) && !e.name.endsWith('.test.ts') ? [path] : [];
  });
}

test('no page writes its own viewport, and the one viewport stops a phone zooming in on a small field', () => {
  expect(VIEWPORT).toContain('maximum-scale=1');
  const own = sources(join(ROOT, 'packages')).filter((f) => relative(ROOT, f) !== HOME && readFileSync(f, 'utf8').includes('name="viewport"')).map((f) => relative(ROOT, f));
  expect(own).toEqual([]);
});
