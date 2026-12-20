/**
 * How a key reads once it resolved (VAN-0005): the pure half of the one
 * resolver in links.ts, with nothing of the server, so the chat draws a
 * key in an answer exactly as the hub's own answers write it.
 */
// The keys file itself, not the package's root: the chat imports this, and the root reads files from disk.
import { asideOf, splitKeys, type KeyLink, type KeyLinks } from '../../../model/src/keys.ts';

/**
 * A thing named for a person as one ready link, `[KEY (Title)](url)`
 * (VAN-0005): an agent copies it whole at every mention, never builds it
 * from the key, title, and URL apart. Brackets in a title become
 * parentheses, so the link stays one link.
 */
export function titledLink(key: string, title: string, url: string): string {
  const t = title.trim().replace(/\[/g, '(').replace(/\]/g, ')');
  return `[${key}${t ? ` (${t})` : ''}](${url})`;
}

/**
 * What an answer writes after a key it links: the discarded item's pointer,
 * or the thing's title, so a person reads what a key names without opening
 * it (VAN-0005). A title the rest of the line already says is not repeated.
 * Brackets in a title become parentheses, so the link stays one link.
 */
export function noteOf(link: KeyLink, after = ''): string {
  if (link.aside) return asideOf(link, after);
  const title = link.title?.trim().replace(/\[/g, '(').replace(/\]/g, ')');
  if (!title || after.split('\n')[0]!.includes(title)) return '';
  return ` (${title})`;
}

/**
 * Plain answer text with the first mention of each key that resolved as
 * `[KEY (Title)](url)`, so an agent hands a person the link and its name as
 * it reads (VAN-0005). Code spans and existing links are left as they are;
 * `seen` carries the keys already linked earlier in the same answer, so no
 * URL repeats; `null` links every mention.
 */
export function linkKeys(text: string, links: KeyLinks, seen: Set<string> | null = new Set()): string {
  // Backtick spans, Markdown links, and bare addresses stay whole; the words between them are linked.
  return text
    .split(/(`[^`\n]*`|\[[^\]\n]*\]\([^)\s]*\)|https?:\/\/\S+)/)
    .map((part, i) => {
      if (i % 2 === 1) return part;
      const pieces = splitKeys(part);
      return pieces
        .map((p, n) => {
          if ('text' in p) return p.text;
          const hit = links.get(p.key);
          if (!hit || seen?.has(p.key)) return p.key;
          seen?.add(p.key);
          const next = pieces[n + 1];
          return `[${p.key}${noteOf(hit, next && 'text' in next ? next.text : '')}](${hit.url})`;
        })
        .join('');
    })
    .join('');
}

/**
 * Plain words with the first mention of each key that resolved followed by
 * its title, `KEY (Title)`, for a line drawn as text where a link cannot go
 * (a question's why, a choice), so a person reads what a key names
 * (VAN-0005). A title the line already says is not repeated.
 */
export function titleKeys(text: string, links: KeyLinks): string {
  const seen = new Set<string>();
  const pieces = splitKeys(text);
  return pieces
    .map((p, n) => {
      if ('text' in p) return p.text;
      const hit = links.get(p.key);
      if (!hit || seen.has(p.key)) return p.key;
      seen.add(p.key);
      const next = pieces[n + 1];
      return `${p.key}${noteOf(hit, next && 'text' in next ? next.text : '')}`;
    })
    .join('');
}

/** A Markdown link back to the key it names, its title or aside dropped, so a text the hub linked compares with the text it holds. */
export function unlinkKeys(text: string): string {
  return text.replace(/\[([A-Z][A-Z0-9]{1,11}-\d{1,9})(?: \((?:[^()\]\n]|\([^()\]\n]*\))*\))?\]\(https?:\/\/[^)\s]+\)/g, '$1');
}

/** A key in brackets with no address after it, `[SHOP-1]`, as an agent writes one it did not link. */
const BRACKETED = /\[([A-Z][A-Z0-9]{1,11}-\d{1,9})\](?!\()/g;

/**
 * An answer as the chat draws it: every mention of a key that resolved
 * becomes `[KEY (Title)](url)`, a bare key, a key in brackets, and a link
 * to the hub that lost its title alike, so a person always reads what a
 * key names (VAN-0005, VAN-5042 point 11). Code spans and other links stay
 * as they are.
 */
export function linkEveryKey(text: string, links: KeyLinks): string {
  return linkKeys(unlinkKeys(text.replace(BRACKETED, '$1')), links, null);
}
