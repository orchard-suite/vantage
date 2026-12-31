/**
 * Tells the hub a person finished a search on its pages, and whether it
 * found anything (VAN-3127). The page says it, not the read of the page:
 * the app reads a page again on a live change, and the reader's own files
 * answer apart. The same words twice in a row are one search.
 */
import { send } from './api.ts';

let last = '';

export function searched(words: string, found: boolean): void {
  const said = words.trim().slice(0, 2000);
  if (!said || said === last) return;
  last = said;
  send('POST', '/api/v1/searches', { words: said, found }).catch(() => undefined);
}
