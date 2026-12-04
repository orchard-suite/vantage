import { describe, expect, test } from 'bun:test';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DRAWING_SOURCES, drawingDigest, RENDERER } from './renderer.ts';

function tree(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'drawing-'));
  for (const s of DRAWING_SOURCES) if (!s.includes('.')) mkdirSync(join(root, s), { recursive: true });
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

const base = {
  'bun.lock': 'lock',
  'packages/hub/src/documents/model.ts': 'm',
  'packages/hub/src/sanitize.ts': 's',
  'packages/hub/src/web/look.ts': 'l',
  'packages/layout/src/engine.ts': 'layout',
};

describe('the drawing digest', () => {
  test('names this checkout', () => {
    expect(RENDERER).toMatch(/^drawing-[0-9a-f]{16}$/);
    expect(drawingDigest()).toBe(RENDERER);
  });

  test('stays the same when only code outside the drawing changes, a test included', () => {
    const before = drawingDigest(tree(base));
    expect(drawingDigest(tree({ ...base, 'packages/hub/src/web/sidebar.ts': 'new', 'packages/layout/src/engine.test.ts': 'a test', 'package.json': '{"version":"9.9.9"}' }))).toBe(before);
  });

  test('changes when the layout engine, a hub render task, or a locked dependency changes', () => {
    const before = drawingDigest(tree(base));
    expect(drawingDigest(tree({ ...base, 'packages/layout/src/engine.ts': 'layout 2' }))).not.toBe(before);
    expect(drawingDigest(tree({ ...base, 'packages/hub/src/render/document-task.ts': 'task' }))).not.toBe(before);
    expect(drawingDigest(tree({ ...base, 'bun.lock': 'lock 2' }))).not.toBe(before);
  });
});
