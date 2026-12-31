/**
 * A link written as a file path, the way a folder of Markdown files links
 * its own pages: `projects/plan.md`, `../plan.md#next-steps`. A page keeps
 * the words it was written with, and who draws it says which page each
 * path leads to. A web address is never one, and neither is a path that
 * climbs out of the folder.
 */

/** A link to a page file, as written: its path with no escapes, and the heading it opens at. */
export interface PagePath {
  readonly path: string;
  readonly heading?: string;
}

const plain = (s: string): string => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/** The page file a link's address names, or undefined for any other address. */
export function pagePathOf(href: string): PagePath | undefined {
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//') || href.startsWith('#')) return undefined;
  const hash = href.indexOf('#');
  const path = plain((hash < 0 ? href : href.slice(0, hash)).replace(/\?.*$/, ''));
  if (!/[^/]\.md$/i.test(path)) return undefined;
  const heading = hash < 0 ? '' : plain(href.slice(hash + 1));
  return heading ? { path, heading } : { path };
}

/** A path from the top of the folder with its `.` and `..` steps taken; undefined when it climbs out. */
function stepped(path: string): string | undefined {
  const out: string[] = [];
  for (const part of path.split('/')) {
    if (part === '' || part === '.') continue;
    if (part !== '..') out.push(part);
    else if (out.pop() === undefined) return undefined;
  }
  return out.join('/');
}

/** Where a link on a page may lead, from the top of the folder, first choice first: beside the page that holds it, then from the top. */
export function pagePathsFrom(page: string, path: string): string[] {
  const beside = path.startsWith('/') ? undefined : stepped(`${page.split('/').slice(0, -1).join('/')}/${path}`);
  return [...new Set([beside, stepped(path)])].filter((p) => p !== undefined);
}
