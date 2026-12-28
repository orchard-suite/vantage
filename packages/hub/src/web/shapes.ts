/**
 * The shapes this release's pages are drawn from, as the app's build printed
 * them (packages/app/page-shapes.ts). Each page and the frame answer theirs,
 * so a page left open across a release goes on updating for as long as the
 * code it holds still knows the data. A hub run with no build has none.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DIST } from './release-files.ts';

/** What the build writes beside the app, and holds inside it. */
export interface Shapes {
  /** Each page's, by its view's kind. */
  readonly pages: Readonly<Record<string, string>>;
  readonly frame: string;
}

let read: Shapes | null | undefined;

function shapes(): Shapes | null {
  if (read !== undefined) return read;
  const file = join(DIST, '.vite', 'shapes.json');
  return (read = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Shapes) : null);
}

export const pageShape = (kind: string): string | undefined => shapes()?.pages[kind];
export const frameShape = (): string | undefined => shapes()?.frame;
