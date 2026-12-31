/**
 * The journal contract's page paths (JNL-3001, VAN-3110), as rules on text
 * alone: which document and which page file a path names, and which path a
 * document's page answers to. `pages.ts` reads and writes by them, and
 * `documents/page-links.ts` follows a link on a page by them.
 */
import { slug as slugOf } from '@vantage/model';
import type { FolderRow } from '../documents/folders.ts';
import { OPS } from './ops.ts';

/** The folder of `ops` that keeps its own name inside it. */
const SYSTEM = '_system';
/** Where a pages document keeps its pages. */
export const PAGES = 'pages/';
/** A folder that names a pages document: a document's slug. */
export const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** Where a contract path lives: the document and the page inside it. */
export interface PageHome {
  readonly document: string;
  readonly page: string;
}

/** The document and page a path from the top names, whatever it names there. */
export function homeOf(clean: string): PageHome {
  const parts = clean.split('/');
  if (parts.length === 1 || parts[0]!.toLowerCase() === SYSTEM) return { document: OPS, page: PAGES + clean };
  return { document: parts[0]!.toLowerCase(), page: PAGES + parts.slice(1).join('/') };
}

/** The contract path a document's page is listed at; undefined for a page no path reaches. */
export function pathOf(document: string, page: string): string | undefined {
  if (!page.startsWith(PAGES) || !/\.md$/i.test(page)) return undefined;
  const rest = page.slice(PAGES.length);
  if (document !== OPS) return `${document}/${rest}`;
  const parts = rest.split('/');
  return parts.length === 1 || parts[0]!.toLowerCase() === SYSTEM ? rest : undefined;
}

/** The first folder of a path that a top folder answers to: its slug, or the slug of its name. */
export const segmentOf = (f: Pick<FolderRow, 'slug' | 'name'>): string => f.slug ?? slugOf(f.name);

/** The top folder a path's first folder names: one that holds it as its slug, before one named so. */
export function topNamed(folders: readonly FolderRow[], segment: string): FolderRow | undefined {
  return folders.filter((f) => f.parent_id === null && segmentOf(f) === segment).sort((a, b) => Number(b.slug !== null) - Number(a.slug !== null))[0];
}
