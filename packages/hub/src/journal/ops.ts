/**
 * The journal's companion pages (VAN-3083): follow-ups, decisions,
 * projects, people. They are pages of the workspace's `ops` document, at
 * the paths the journal's pages contract uses (`projects/alpha.md`), so
 * the page tools reach them. The first page written makes the document,
 * and each page gets the doc view a page needs, named after its path.
 */
import { parseDocument, isSeq, type YAMLMap } from 'yaml';
import { badRequest } from '../http.ts';

/** The document that holds a workspace's ops pages. */
export const OPS = 'ops';

/** The ops document a first page write makes: pages only, no picture. */
const OPS_YAML = "title: Ops\ndescription: The journal's companion pages, at the journal contract's paths.\nviews: []\n";

/** The ops document's YAML with a doc view for each page that has none; the YAML as it stood when every page has one. */
export function opsYaml(yaml: string | undefined, pages: Iterable<string>): string {
  const doc = parseDocument(yaml ?? OPS_YAML);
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
    const base = path.replace(/\.md$/i, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'page';
    let id = base;
    for (let i = 2; ids.has(id); i++) id = `${base}-${i}`;
    ids.add(id);
    named.add(path);
    seq.add(doc.createNode({ id, kind: 'doc', title: path.replace(/\.md$/i, ''), file: path }));
    added = true;
  }
  return added || yaml === undefined ? doc.toString() : yaml;
}

/** Refuses an ops page inside the journal folder: a day is written at <workspace>/journal/<date>. */
export function refuseOpsJournal(workspace: string, page: string): void {
  if (/^journal(\/|$)/i.test(page)) throw badRequest(`${page} is inside the journal folder; a journal day is written at ${workspace}/journal/YYYY-MM-DD`);
}
