/**
 * The documents of one write, as they will stand (VANW-911): a set of new
 * documents that link each other saves in one call, each checked against
 * the rest by the name it would be linked by from there.
 */
import type { AwayData } from '../documents/away.ts';
import { pageFiles } from '../documents/pages.ts';
import { pagesYaml } from '../journal/ops.ts';
import type { DocumentWork } from './change.ts';

/** For each document of a write, the others of it, by the name it links them by. */
export function standingTogether(docs: Iterable<DocumentWork>): (w: DocumentWork) => Record<string, AwayData> {
  const standing = [...docs].flatMap((w) => {
    if (!w.slug) return [];
    const yaml = w.yaml ?? (w.pages.size ? pagesYaml(w.slug, undefined, w.pages.keys(), w.pages) : undefined);
    if (yaml === undefined) return [];
    const data: AwayData = { version: 'together', yaml, imports: {}, files: pageFiles(Object.fromEntries(w.pages)), attachments: [], key: '' };
    return [{ w, slug: w.slug, data }];
  });
  return (w) => Object.fromEntries(standing.filter((s) => s.w !== w).map((s) => [s.w.workspace === w.workspace ? s.slug : `${s.w.workspace}/${s.slug}`, s.data]));
}
