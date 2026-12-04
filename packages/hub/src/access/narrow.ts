/**
 * A document as one reader may read it (VAN-2012). A page restricted away
 * from them is gone, with the views that show it; a section restricted
 * away from them is cut from its page, heading and all. Nothing says what
 * was cut. A bundle uses the same cut for what is sensitive, and says so
 * where a section was withheld (VAN-3049).
 *
 * Every way a page's text leaves the hub reads through here: the text
 * verbs, the page routes, the viewer, search, and every export.
 */
import { parse } from 'yaml';
import { cutSections, type DocHeading } from '@vantage/render';
import { applyEdits } from '../documents/edit.ts';
import type { Hidden } from './narrowing.ts';

/** What a reader may not see of one document's pages. */
export interface Narrowing {
  /** Pages kept away, by path (`pages/x.md`). */
  readonly pages: ReadonlySet<string>;
  /** Sections kept away, by page path and heading anchor. */
  readonly sections: ReadonlyMap<string, ReadonlySet<string>>;
  /** What stands where a section was cut; none for a restriction, which leaves no trace. */
  readonly mark?: ((heading: DocHeading) => string) | undefined;
}

/** The narrowing of one document, or undefined when the reader may see all of it. */
export function narrowingOf(hidden: Hidden, documentId: string, mark?: Narrowing['mark']): Narrowing | undefined {
  const pages = hidden.pages.get(documentId);
  const sections = hidden.sections.get(documentId);
  if (!pages?.size && !sections?.size) return undefined;
  return { pages: pages ?? new Set(), sections: sections ?? new Map(), mark };
}

/** A page's text as the reader may read it; undefined when the page is kept from them. */
export function narrowPage(n: Narrowing | undefined, path: string, text: string): string | undefined {
  if (!n) return text;
  if (n.pages.has(path)) return undefined;
  const cut = n.sections.get(path);
  return cut?.size ? cutSections(text, cut, n.mark) : text;
}

const PAGE = /\.md$/i;

/** A version's files as the reader may read them: pages kept away are gone, and the rest are cut. */
export function narrowFiles(n: Narrowing | undefined, files: Readonly<Record<string, Uint8Array>>): Record<string, Uint8Array> {
  if (!n) return { ...files };
  const out: Record<string, Uint8Array> = {};
  for (const [path, bytes] of Object.entries(files)) {
    if (!PAGE.test(path)) {
      out[path] = bytes;
      continue;
    }
    const text = narrowPage(n, path, new TextDecoder().decode(bytes));
    if (text !== undefined) out[path] = new TextEncoder().encode(text);
  }
  return out;
}

/** The paths of the pages a reader may read, of those a version holds. */
export function shownPages(n: Narrowing | undefined, paths: readonly string[]): string[] {
  return n ? paths.filter((p) => !n.pages.has(p)) : [...paths];
}

/** The document's text without the views that show a page kept from the reader. */
export function narrowYaml(n: Narrowing | undefined, yaml: string): string {
  if (!n?.pages.size) return yaml;
  const views = (parse(yaml) as { views?: unknown } | null)?.views;
  if (!Array.isArray(views)) return yaml;
  const gone = views
    .filter((v): v is { id: string; file: string } => typeof v === 'object' && v !== null && typeof (v as { id?: unknown }).id === 'string' && typeof (v as { file?: unknown }).file === 'string')
    .filter((v) => n.pages.has(v.file))
    .map((v) => v.id);
  return gone.length ? applyEdits(yaml, gone.map((id) => ({ op: 'remove' as const, path: `views.${id}` }))) : yaml;
}

/** Whether anything of this document is cut for the reader: the key a narrowed draw is kept under. */
export function narrowingKey(n: Narrowing | undefined): string {
  if (!n) return '';
  const sections = [...n.sections].map(([page, anchors]) => `${page}#${[...anchors].sort().join(',')}`).sort();
  return [[...n.pages].sort().join(','), ...sections, n.mark ? 'marked' : ''].join('|');
}
