/**
 * Which links in a page's words are a file in a person's store (VAN-5028
 * point 14): one that shares a file, one that opens it in its app, and one
 * that walks to it by its path. A folder, a list, and a site's own page
 * are none. Pure: the app asks it of each link the pointer rests on.
 */
import { isFileId, linkId } from './address.ts';
import { servedBy } from './preview.ts';

/** A link the store made to share one thing, by the letter of its kind; `f` is a folder and `o` a notebook. */
const SHARED = /^\/:([a-z]):\//;
/** The store's own page around an open file. */
const OPENED = /\/_layouts\/15\/(?:doc2?|wopiframe2?)\.aspx$/i;
const NAMED = /\.([a-z0-9]{1,5})$/i;

/** The id a file's link is asked by, when `href` is a file in one of `stores`. */
export function fileLinkId(href: string, stores: readonly string[]): string | undefined {
  if (!servedBy(stores, href)) return undefined;
  const { pathname, searchParams } = new URL(href);
  const shared = SHARED.exec(pathname)?.[1];
  const ext = NAMED.exec(pathname)?.[1]?.toLowerCase();
  const file = shared ? shared !== 'f' && shared !== 'o' : OPENED.test(pathname) ? searchParams.has('sourcedoc') : ext !== undefined && ext !== 'aspx';
  const id = file ? linkId(href) : undefined;
  return id !== undefined && isFileId(id) ? id : undefined;
}
