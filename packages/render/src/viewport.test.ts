/** Every page sets the one viewport in viewport.ts, so no page zooms in on its own when a field takes focus. */
import { describe, expect, test } from 'bun:test';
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

describe('viewport', () => {
  test('stops the zoom a small field sets off on a phone', () => {
    expect(VIEWPORT).toContain('width=device-width');
    expect(VIEWPORT).toContain('maximum-scale=1');
  });

  test('no page writes its own viewport tag', () => {
    const own = sources(join(ROOT, 'packages'))
      .filter((f) => relative(ROOT, f) !== HOME && readFileSync(f, 'utf8').includes('name="viewport"'))
      .map((f) => relative(ROOT, f));
    expect(own).toEqual([]);
  });
});
