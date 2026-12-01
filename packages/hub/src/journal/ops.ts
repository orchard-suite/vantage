/**
 * Pages documents (VAN-3083, JNL-3001): documents of doc views only, each
 * view a page. A personal workspace keeps its journal's companion pages in
 * them: the `ops` document holds the pages with no folder and `_system/`,
 * and every other top-level folder is a pages document of its own (pages.ts
 * maps a path to its place). The first page written makes the document,
 * and each page gets the doc view a page needs, named after its path.
 */
import { parseDocument, isMap, isSeq, type YAMLMap } from 'yaml';
import { badRequest } from '../http.ts';

/** The document that holds a workspace's pages with no folder, and `_system/`. */
export const OPS = 'ops';

/** A new pages document's YAML: its title from its slug, pages only, no picture. */
function freshYaml(slug: string): string {
  const title = slug === OPS ? 'Ops' : slug.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());
  const about = slug === OPS ? "The journal's companion pages with no folder, and _system." : `The ${slug} pages.`;
  return `title: ${JSON.stringify(title)}\ndescription: ${JSON.stringify(about)}\nviews: []\n`;
}

/** Whether a document's YAML is a pages document: every view a doc view, or none yet. */
export function isPagesDocument(yaml: string): boolean {
  const views = parseDocument(yaml).get('views');
  if (views === undefined || views === null) return true;
  if (!isSeq(views)) return false;
  return views.items.every((v) => isMap(v) && v.get('kind') === 'doc');
}

/** A pages document's YAML with a doc view for each page that has none; the YAML as it stood when every page has one. */
export function pagesYaml(slug: string, yaml: string | undefined, pages: Iterable<string>): string {
  const doc = parseDocument(yaml ?? freshYaml(slug));
  let views = doc.get('views');
  if (!isSeq(views)) {
    doc.set('views', doc.createNode([]));
    views = doc.get('views');
  }
  const seq = views as { items: unknown[]; add(v: unknown): void };
  const named = new Set(seq.items.map((v) => String((v as YAMLMap).get?.('file') ?? '')));
  const ids = new Set(seq.items.map((v) => String((v as YAMLMap).get?.('id') ?? '')));
  let added = false;
  for (const path of pages) {
    if (named.has(path)) continue;
    const title = path.replace(/^pages\//, '').replace(/\.md$/i, '');
    const base = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'page';
    let id = base;
    for (let i = 2; ids.has(id); i++) id = `${base}-${i}`;
    ids.add(id);
    named.add(path);
    seq.add(doc.createNode({ id, kind: 'doc', title, file: path }));
    added = true;
  }
  return added || yaml === undefined ? doc.toString() : yaml;
}

/** Refuses an ops page inside the journal folder: a day is written at <workspace>/journal/<date>. */
export function refuseOpsJournal(workspace: string, page: string): void {
  if (/^(pages\/)?journal(\/|$)/i.test(page)) throw badRequest(`${page} is inside the journal folder; a journal day is written at ${workspace}/journal/YYYY-MM-DD`);
}
