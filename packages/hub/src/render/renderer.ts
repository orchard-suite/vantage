/**
 * What draws pictures, named by a digest of the code and files that shape a
 * drawing: the model, the layout engine, the renderer and its assets, the
 * hub's render tasks and the few hub files they call, and the locked
 * dependencies. A release that changes none of them keeps the same name, so
 * its pictures stay as they were drawn; one that changes any of them redraws
 * what an older one drew. A release number would redraw every document on
 * every release, whatever it changed.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(import.meta.dir, '..', '..', '..', '..');

/** The folders and files a drawing is made from, from the repository root. */
export const DRAWING_SOURCES: readonly string[] = [
  'bun.lock',
  'packages/model/src',
  'packages/model/profiles',
  'packages/layout/src',
  'packages/render/src',
  'packages/render/assets',
  'packages/render/icons',
  'packages/hub/src/render',
  'packages/hub/src/documents/model.ts',
  'packages/hub/src/sanitize.ts',
  'packages/hub/src/web/look.ts',
];

const isTest = (name: string): boolean => /\.test\.tsx?$/.test(name);

function filesUnder(path: string): string[] {
  let entries: import('node:fs').Dirent[];
  try {
    entries = readdirSync(path, { withFileTypes: true });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOTDIR') return [path];
    throw err;
  }
  return entries.flatMap((e) => (e.isDirectory() ? filesUnder(join(path, e.name)) : isTest(e.name) ? [] : [join(path, e.name)]));
}

/** A digest of every drawing source under root, each file named by its path so a move counts as a change. */
export function drawingDigest(root: string = ROOT): string {
  const hash = createHash('sha256');
  for (const file of DRAWING_SOURCES.flatMap((s) => filesUnder(join(root, s))).sort()) {
    hash.update(relative(root, file)).update('\0').update(readFileSync(file)).update('\0');
  }
  return `drawing-${hash.digest('hex').slice(0, 16)}`;
}

/** The drawing this process makes; a picture drawn by another is drawn again. */
export const RENDERER = drawingDigest();
